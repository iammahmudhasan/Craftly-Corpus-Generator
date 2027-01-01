import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  buildContributorSignupPayload,
  isRecoveryCallbackUrl,
  resolveAuthRedirectOrigin,
} from '../lib/authHelpers';
import { warmAvatarCache } from '../lib/avatarCache';
import { isOfOtherTab } from '../lib/sharedComputer';
import { clearUploadsSnapshots } from '../lib/uploadsCache';
import type { UserProfile, UserRole } from '../types/database';
import {
  AUTH_SAFETY_TIMEOUT_MS,
  SIGN_IN_TIMEOUT_MS,
  checkRecoveredAuthSession,
  clearCachedProfile,
  clearRecoveryUrlParams,
  extractMetaAvatarUrl,
  fetchUserProfileFromDb,
  normalizeRole,
  persistProfileChanges,
  readCachedProfile,
  secondStepDone,
  signedOutNotice as noticeFor,
  withTimeout,
  type AuthContextType,
  type UpdateProfileParams,
} from '../features/auth';
import { clearUserScopedLocalCaches } from '../lib/userScopedCaches';

export { normalizeRole };

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isProfileLoading, setIsProfileLoading] = useState<boolean>(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isRecoveryCallbackUrl(window.location.href) : false
  );

  const [verified, setVerified] = useState<boolean>(false);
  const [signedOutNotice, setSignedOutNotice] = useState<string | null>(null);

  const isMounted = useRef(true);
  const verifiedRef = useRef(false);
  const isSigningInRef = useRef(false);
  const isExplicitSignOutRef = useRef(false);
  const activeUserIdRef = useRef<string | null>(null);
  const profileRef = useRef<UserProfile | null>(null);
  const inFlightProfileFetchRef = useRef<{ userId: string; promise: Promise<void> } | null>(null);

  const keepSession = (next: Session | null) => {
    verifiedRef.current = secondStepDone(next);
    setVerified(verifiedRef.current);
    setSession(next);
  };

  const updateProfileState = (nextProfile: UserProfile | null) => {
    profileRef.current = nextProfile;
    setProfile(nextProfile);
  };

  const resetAuthState = (userIdForCleanup?: string | null) => {
    const targetId = userIdForCleanup ?? activeUserIdRef.current;
    clearCachedProfile(targetId);
    clearUploadsSnapshots(targetId);
    clearUserScopedLocalCaches();
    inFlightProfileFetchRef.current = null;
    activeUserIdRef.current = null;
    setUser(null);
    keepSession(null);
    updateProfileState(null);
    setIsProfileLoading(false);
  };

  const hydrateSessionUser = (sessionUser: User, nextSession: Session | null): boolean => {
    activeUserIdRef.current = sessionUser.id;
    keepSession(nextSession);
    setUser(sessionUser);
    setSignedOutNotice(null);

    const metaAvatarUrl = extractMetaAvatarUrl(sessionUser);
    const activeProfile =
      profileRef.current?.id === sessionUser.id ? profileRef.current : readCachedProfile(sessionUser);

    if (activeProfile) {
      if (activeProfile.avatar_url || metaAvatarUrl) {
        void warmAvatarCache(activeProfile.avatar_url || metaAvatarUrl);
      }
      if (profileRef.current?.id !== sessionUser.id) updateProfileState(activeProfile);
      setIsProfileLoading(false);
      return true;
    }

    if (metaAvatarUrl) void warmAvatarCache(metaAvatarUrl);
    updateProfileState(null);
    // Before the second step there is nothing to wait for.
    setIsProfileLoading(verifiedRef.current);
    return false;
  };

  // Always fetch public.profiles (id, full_name, avatar_url, role) as the single source of truth
  const fetchProfileSafely = async (currentUser: User) => {
    if (!verifiedRef.current) return;
    if (inFlightProfileFetchRef.current?.userId === currentUser.id) {
      return inFlightProfileFetchRef.current.promise;
    }
    const run = (async () => {
      try {
        const hasExisting = profileRef.current?.id === currentUser.id;
        const resolved = await fetchUserProfileFromDb(currentUser, hasExisting);
        // Drop the result if another user signed in (or this one signed out) meanwhile.
        if (resolved && isMounted.current && activeUserIdRef.current === currentUser.id) {
          updateProfileState(resolved);
        }
      } catch (err) {
        console.error('Profile fetch error:', err);
      } finally {
        if (inFlightProfileFetchRef.current?.userId === currentUser.id) {
          inFlightProfileFetchRef.current = null;
        }
        if (isMounted.current && activeUserIdRef.current === currentUser.id) setIsProfileLoading(false);
      }
    })();
    inFlightProfileFetchRef.current = { userId: currentUser.id, promise: run };
    return run;
  };

  useEffect(() => {
    isMounted.current = true;
    // Hard fallback timeout: loading ALWAYS resolves to false even on network stalls
    const safetyTimer = setTimeout(() => {
      if (isMounted.current) setLoading(false);
    }, AUTH_SAFETY_TIMEOUT_MS);

    const initAuth = async () => {
      try {
        if (!isSupabaseConfigured) {
          if (isMounted.current) setLoading(false);
          return;
        }
        const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
        const initialSession = data?.session ?? null;
        if (isMounted.current && initialSession?.user) {
          const hasCachedProfile = hydrateSessionUser(initialSession.user, initialSession);
          if (hasCachedProfile) {
            setLoading(false);
            clearTimeout(safetyTimer);
            void fetchProfileSafely(initialSession.user);
          } else {
            await fetchProfileSafely(initialSession.user);
          }
        }
      } catch (err) {
        console.error('Initial session resolution error:', err);
      } finally {
        if (isMounted.current) {
          setLoading(false);
          clearTimeout(safetyTimer);
        }
      }
    };
    void initAuth();

    // Listen to live auth state changes synchronously to avoid Supabase Web Lock deadlocks
    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const { data } = supabase.auth.onAuthStateChange((event, newSession) => {
        if (!isMounted.current) return;
        if (event === 'PASSWORD_RECOVERY') setIsPasswordRecovery(true);

        if (event === 'SIGNED_OUT') {
          if (isSigningInRef.current) return;
          if (isExplicitSignOutRef.current) {
            isExplicitSignOutRef.current = false;
            resetAuthState();
            setLoading(false);
            return;
          }
          setTimeout(async () => {
            if (!isMounted.current) return;
            const recovered = await checkRecoveredAuthSession();
            if (recovered && isMounted.current) {
              hydrateSessionUser(recovered.user, recovered.session);
              void fetchProfileSafely(recovered.user);
              return;
            }
            if (!isMounted.current) return;
            setSignedOutNotice(noticeFor(profileRef.current));
            resetAuthState();
            setLoading(false);
          }, 0);
          return;
        }

        if (newSession?.user && isOfOtherTab(newSession.user.id)) return;
        const verifiedBefore = verifiedRef.current;
        if (event === 'TOKEN_REFRESHED' && verifiedBefore && newSession?.user && activeUserIdRef.current === newSession.user.id) {
          keepSession(newSession);
          setLoading(false);
          return;
        }

        if (newSession?.user) {
          const sessionUser = newSession.user;
          const isSameUser = activeUserIdRef.current === sessionUser.id;
          hydrateSessionUser(sessionUser, newSession);
          setLoading(false);
          if (!isSameUser || !verifiedBefore || !profileRef.current || profileRef.current.id !== sessionUser.id) {
            setTimeout(() => {
              if (isMounted.current) void fetchProfileSafely(sessionUser);
            }, 0);
          }
        } else {
          setLoading(false);
        }
      });
      subscription = data.subscription;
    } catch (err) {
      console.error('Auth listener setup error:', err);
      if (isMounted.current) setLoading(false);
    }

    return () => {
      isMounted.current = false;
      clearTimeout(safetyTimer);
      subscription?.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string, captchaToken?: string) => {
    isSigningInRef.current = true;
    isExplicitSignOutRef.current = false;
    try {
      const { data, error } = await withTimeout(
        supabase.auth.signInWithPassword({ email, password, ...(captchaToken ? { options: { captchaToken } } : {}) }),
        SIGN_IN_TIMEOUT_MS,
        'Authentication request timed out (Supabase Auth service unreachable).'
      );
      if (error) return { error };
      if (data.user) {
        hydrateSessionUser(data.user, data.session);
        void fetchProfileSafely(data.user);
      }
      return { error: null };
    } catch (err) {
      return { error: err as Error };
    } finally {
      setTimeout(() => {
        isSigningInRef.current = false;
      }, 500);
    }
  };

  const signUp = async (email: string, password: string, fullName: string, captchaToken?: string) => {
    isSigningInRef.current = true;
    isExplicitSignOutRef.current = false;
    try {
      const payload = buildContributorSignupPayload(email, fullName);
      const { error } = await supabase.functions.invoke('account-signup', {
        body: { email: payload.email, password, full_name: payload.fullName, captcha_token: captchaToken },
      });
      if (error) {
        const context = (error as { context?: unknown }).context;
        const detail = context instanceof Response ? await context.json().catch(() => null) : null;
        return { error: new Error(typeof detail?.error === 'string' ? detail.error : 'No connection to the server. Please try again.') };
      }
      return { error: null };
    } catch (err) {
      return { error: err as Error };
    } finally {
      setTimeout(() => {
        isSigningInRef.current = false;
      }, 500);
    }
  };

  const requestPasswordReset = async (email: string, captchaToken?: string) => {
    try {
      const redirectTo = resolveAuthRedirectOrigin({
        configuredSiteUrl: import.meta.env.VITE_PUBLIC_SITE_URL,
        windowOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
      });
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo, ...(captchaToken ? { captchaToken } : {}) });
      return error ? { error } : { error: null };
    } catch (err) {
      return { error: err as Error };
    }
  };

  const completePasswordReset = async (newPassword: string) => {
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) return { error };
      clearRecoveryUrlParams();
      // Whoever had the old password must not stay in.
      await leave('global');
      return { error: null };
    } catch (err) {
      return { error: err as Error };
    }
  };

  const cancelPasswordReset = async () => {
    clearRecoveryUrlParams();
    if (session || user) await signOut();
    else setIsPasswordRecovery(false);
  };

  const leave = async (scope: 'local' | 'global') => {
    isExplicitSignOutRef.current = true;
    const prevUserId = activeUserIdRef.current;
    try {
      await supabase.auth.signOut({ scope });
    } catch (err) {
      console.warn('Sign out warning:', err);
    } finally {
      resetAuthState(prevUserId);
      setIsPasswordRecovery(false);
    }
  };

  /** This device only; the others are under Account Profile, My Devices. */
  const signOut = () => leave('local');

  const refreshProfile = async () => {
    if (user) {
      setIsProfileLoading(true);
      await fetchProfileSafely(user);
    }
  };

  const updateProfile = async (params: UpdateProfileParams): Promise<{ error: Error | null }> => {
    if (!user) return { error: new Error('You must be signed in to update your profile.') };
    const { fullName, avatarFile, removeAvatar = false } = params;
    const mutation: UpdateProfileParams = { fullName };
    if (avatarFile || removeAvatar) {
      mutation.avatarFile = avatarFile;
      mutation.removeAvatar = removeAvatar;
    }
    const result = await persistProfileChanges({ user, currentProfile: profileRef.current, update: mutation });
    if (result.profile && isMounted.current) updateProfileState(result.profile);
    return { error: result.error };
  };

  const role: UserRole = normalizeRole(profile?.role);

  return (
    <AuthContext.Provider
      value={{
        user, profile, session, loading, isProfileLoading, isPasswordRecovery, verified, signedOutNotice, role,
        isConfigured: isSupabaseConfigured,
        signIn, signUp, requestPasswordReset, completePasswordReset, cancelPasswordReset,
        signOut, refreshProfile, updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
