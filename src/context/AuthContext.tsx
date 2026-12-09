import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  buildContributorSignupPayload,
  isRecoveryCallbackUrl,
  resolveAuthRedirectOrigin,
} from '../lib/authHelpers';
import {
  AVATAR_BUCKET_NAME,
  buildAvatarStoragePath,
  extractAvatarStoragePath,
  normalizeDisplayName,
  prepareAvatarUploadBlob,
} from '../lib/profileHelpers';
import { primeAvatarCacheFromBlob, warmAvatarCache } from '../lib/avatarCache';
import { clearUploadsSnapshots } from '../lib/uploadsCache';
import { normalizeDepartmentId } from '../lib/workspaceDepartments';
import type { DepartmentId, UserProfile, UserRole } from '../types/database';

interface UpdateProfileParams {
  fullName: string;
  avatarFile?: File | null;
  removeAvatar?: boolean;
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  session: Session | null;
  loading: boolean;
  isProfileLoading: boolean;
  isPasswordRecovery: boolean;
  role: UserRole;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null; user?: User | null }>;
  requestPasswordReset: (email: string) => Promise<{ error: Error | null }>;
  completePasswordReset: (newPassword: string) => Promise<{ error: Error | null }>;
  cancelPasswordReset: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfile: (params: UpdateProfileParams) => Promise<{ error: Error | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const PROFILE_CACHE_PREFIX = 'craftly_profile_';

interface CachedProfilePayload {
  full_name: string | null;
  avatar_url?: string | null;
  role: UserRole;
  department?: DepartmentId;
  position_title?: string | null;
  is_ceo?: boolean;
  reports_to?: string | null;
  phone?: string | null;
  updatedAt: string;
}

export function normalizeRole(rawRole: unknown): UserRole {
  return String(rawRole || '').trim().toLowerCase() === 'admin' ? 'admin' : 'contributor';
}

function isUndefinedColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code || '').trim();
  const msg = String((err as { message?: unknown }).message || '').toLowerCase();
  return code === '42703' || (msg.includes('column') && msg.includes('does not exist'));
}

function withTimeout<T>(promise: PromiseLike<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    Promise.resolve(promise),
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(label)), ms);
    }),
  ]);
}

function readCachedProfile(u: User): UserProfile | null {
  try {
    const raw = window.localStorage.getItem(`${PROFILE_CACHE_PREFIX}${u.id}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedProfilePayload>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      id: u.id,
      email: u.email || null,
      full_name:
        parsed.full_name ||
        u.user_metadata?.full_name ||
        u.email?.split('@')[0] ||
        'Contributor',
      avatar_url:
        parsed.avatar_url ??
        (typeof u.user_metadata?.avatar_url === 'string' ? u.user_metadata.avatar_url : null),
      role: normalizeRole(parsed.role),
      department: normalizeDepartmentId(parsed.department),
      position_title:
        typeof parsed.position_title === 'string' && parsed.position_title.trim()
          ? parsed.position_title.trim()
          : null,
      is_ceo: Boolean(parsed.is_ceo),
      reports_to: typeof parsed.reports_to === 'string' ? parsed.reports_to : null,
      phone:
        typeof parsed.phone === 'string' && parsed.phone.trim()
          ? parsed.phone.trim()
          : typeof u.user_metadata?.phone === 'string' && u.user_metadata.phone.trim()
          ? u.user_metadata.phone.trim()
          : u.phone || null,
      created_at: u.created_at,
    };
  } catch {
    return null;
  }
}

function writeCachedProfile(
  userId: string,
  fullName: string | null,
  role: UserRole,
  avatarUrl: string | null = null,
  deptMeta?: {
    department?: DepartmentId;
    position_title?: string | null;
    is_ceo?: boolean;
    reports_to?: string | null;
    phone?: string | null;
  }
) {
  try {
    const payload: CachedProfilePayload = {
      full_name: fullName,
      avatar_url: avatarUrl,
      role,
      department: deptMeta?.department ?? 'operations',
      position_title: deptMeta?.position_title ?? null,
      is_ceo: Boolean(deptMeta?.is_ceo),
      reports_to: deptMeta?.reports_to ?? null,
      phone: deptMeta?.phone ?? null,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(`${PROFILE_CACHE_PREFIX}${userId}`, JSON.stringify(payload));
  } catch {
    // Ignore localStorage quota/privacy restrictions
  }
}

function clearCachedProfile(userId: string | null | undefined) {
  if (!userId) return;
  try {
    window.localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${userId}`);
  } catch {
    // Ignore localStorage restrictions
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isProfileLoading, setIsProfileLoading] = useState<boolean>(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isRecoveryCallbackUrl(window.location.href) : false
  );

  const clearRecoveryUrlParams = () => {
    if (typeof window === 'undefined') return;
    if (isRecoveryCallbackUrl(window.location.href) || window.location.hash || window.location.search.includes('code=')) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  };

  const isMounted = useRef(true);
  const isSigningInRef = useRef(false);
  const isExplicitSignOutRef = useRef(false);
  const activeUserIdRef = useRef<string | null>(null);
  const profileRef = useRef<UserProfile | null>(null);
  const inFlightProfileFetchRef = useRef<{ userId: string; promise: Promise<void> } | null>(null);

  const updateProfileState = (nextProfile: UserProfile | null) => {
    profileRef.current = nextProfile;
    setProfile(nextProfile);
  };

  // Fallback profile ONLY used after database query completes with no row / error
  const createFallbackProfile = (u: User): UserProfile => ({
    id: u.id,
    email: u.email || null,
    full_name: u.user_metadata?.full_name || u.email?.split('@')[0] || 'Contributor',
    avatar_url: typeof u.user_metadata?.avatar_url === 'string' ? u.user_metadata.avatar_url : null,
    role: 'contributor',
    department: 'operations',
    position_title: 'Contributor',
    is_ceo: false,
    reports_to: null,
    created_at: u.created_at,
  });

  const hydrateSessionUser = (sessionUser: User, nextSession: Session | null): boolean => {
    activeUserIdRef.current = sessionUser.id;
    setSession(nextSession);
    setUser(sessionUser);

    const metaAvatarUrl =
      typeof sessionUser.user_metadata?.avatar_url === 'string' &&
      sessionUser.user_metadata.avatar_url.trim()
        ? sessionUser.user_metadata.avatar_url.trim()
        : null;

    if (profileRef.current && profileRef.current.id === sessionUser.id) {
      if (profileRef.current.avatar_url || metaAvatarUrl) {
        void warmAvatarCache(profileRef.current.avatar_url || metaAvatarUrl);
      }
      setIsProfileLoading(false);
      return true;
    }

    const cached = readCachedProfile(sessionUser);
    if (cached) {
      if (cached.avatar_url || metaAvatarUrl) {
        void warmAvatarCache(cached.avatar_url || metaAvatarUrl);
      }
      updateProfileState(cached);
      setIsProfileLoading(false);
      return true;
    } else {
      if (metaAvatarUrl) {
        void warmAvatarCache(metaAvatarUrl);
      }
      updateProfileState(null);
      setIsProfileLoading(true);
      return false;
    }
  };

  // Always fetch public.profiles (id, full_name, avatar_url, role) as the single source of truth
  const fetchProfileSafely = async (currentUser: User) => {
    if (inFlightProfileFetchRef.current?.userId === currentUser.id) {
      return inFlightProfileFetchRef.current.promise;
    }

    const run = (async () => {
      try {
        let data: unknown = null;
        let lastError: unknown = null;

        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            let res = await withTimeout(
              supabase
                .from('profiles')
                .select('id, full_name, avatar_url, role, department, position_title, is_ceo, reports_to, phone')
                .eq('id', currentUser.id)
                .single(),
              6000,
              'Profile sync timed out'
            );
            if (res.error && isUndefinedColumnError(res.error)) {
              res = await withTimeout(
                supabase
                  .from('profiles')
                  .select('id, full_name, avatar_url, role')
                  .eq('id', currentUser.id)
                  .single(),
                6000,
                'Profile sync timed out'
              );
            }
            if (!res.error && res.data) {
              data = res.data;
              lastError = null;
              break;
            }
            lastError = res.error;
          } catch (attemptErr) {
            lastError = attemptErr;
          }
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 350));
          }
        }

        if (lastError) {
          console.error('Profile fetch error:', lastError);
          if (isMounted.current && (!profileRef.current || profileRef.current.id !== currentUser.id)) {
            updateProfileState(createFallbackProfile(currentUser));
          }
          return;
        }

        if (data && isMounted.current) {
          const row = data as {
            id: string;
            full_name?: string | null;
            avatar_url?: string | null;
            role?: string | null;
            department?: string | null;
            position_title?: string | null;
            is_ceo?: boolean | null;
            reports_to?: string | null;
            phone?: string | null;
          };
          const normalizedRole = normalizeRole(row.role);
          const resolvedDepartment = normalizeDepartmentId(row.department);
          const resolvedPositionTitle =
            typeof row.position_title === 'string' && row.position_title.trim()
              ? row.position_title.trim()
              : null;
          const resolvedIsCeo = Boolean(row.is_ceo);
          const resolvedReportsTo =
            typeof row.reports_to === 'string' && row.reports_to.trim()
              ? row.reports_to.trim()
              : null;
          const resolvedPhone =
            typeof row.phone === 'string' && row.phone.trim()
              ? row.phone.trim()
              : typeof currentUser.user_metadata?.phone === 'string' && currentUser.user_metadata.phone.trim()
              ? currentUser.user_metadata.phone.trim()
              : currentUser.phone || null;
          const resolvedName =
            row.full_name ||
            currentUser.user_metadata?.full_name ||
            currentUser.email?.split('@')[0] ||
            'Contributor';
          const dbAvatarUrl =
            typeof row.avatar_url === 'string' && row.avatar_url.trim()
              ? row.avatar_url.trim()
              : null;
          const metaAvatarUrl =
            typeof currentUser.user_metadata?.avatar_url === 'string' &&
            currentUser.user_metadata.avatar_url.trim()
              ? currentUser.user_metadata.avatar_url.trim()
              : null;
          const resolvedAvatarUrl = dbAvatarUrl ?? metaAvatarUrl;

          if (resolvedAvatarUrl) {
            void warmAvatarCache(resolvedAvatarUrl);
          }

          writeCachedProfile(currentUser.id, resolvedName, normalizedRole, resolvedAvatarUrl, {
            department: resolvedDepartment,
            position_title: resolvedPositionTitle,
            is_ceo: resolvedIsCeo,
            reports_to: resolvedReportsTo,
            phone: resolvedPhone,
          });
          updateProfileState({
            id: row.id || currentUser.id,
            email: currentUser.email || null,
            full_name: resolvedName,
            avatar_url: resolvedAvatarUrl,
            role: normalizedRole,
            department: resolvedDepartment,
            position_title: resolvedPositionTitle,
            is_ceo: resolvedIsCeo,
            reports_to: resolvedReportsTo,
            phone: resolvedPhone,
            created_at: currentUser.created_at,
          });
        } else if (isMounted.current && (!profileRef.current || profileRef.current.id !== currentUser.id)) {
          updateProfileState(createFallbackProfile(currentUser));
        }
      } catch (err) {
        console.error('Profile fetch error:', err);
        if (isMounted.current && (!profileRef.current || profileRef.current.id !== currentUser.id)) {
          updateProfileState(createFallbackProfile(currentUser));
        }
      } finally {
        if (inFlightProfileFetchRef.current?.userId === currentUser.id) {
          inFlightProfileFetchRef.current = null;
        }
        if (isMounted.current) {
          setIsProfileLoading(false);
        }
      }
    })();

    inFlightProfileFetchRef.current = { userId: currentUser.id, promise: run };
    return run;
  };

  useEffect(() => {
    isMounted.current = true;

    // Hard fallback timeout: loading ALWAYS resolves to false even on network stalls
    const safetyTimer = setTimeout(() => {
      if (isMounted.current) {
        setLoading(false);
      }
    }, 2000);

    const initAuth = async () => {
      try {
        if (!isSupabaseConfigured) {
          if (isMounted.current) setLoading(false);
          return;
        }

        const { data } = await supabase.auth.getSession().catch(() => ({
          data: { session: null },
        }));

        const initialSession = data?.session ?? null;

        if (isMounted.current && initialSession?.user) {
          const hasCachedProfile = hydrateSessionUser(initialSession.user, initialSession);
          if (hasCachedProfile) {
            // Render immediately from cached profile while revalidating role/name in the background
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

    initAuth();

    // Listen to live auth state changes synchronously to avoid Supabase Web Lock deadlocks
    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const { data } = supabase.auth.onAuthStateChange((event, newSession) => {
        if (!isMounted.current) return;

        if (event === 'PASSWORD_RECOVERY') {
          setIsPasswordRecovery(true);
        }

        if (event === 'SIGNED_OUT') {
          if (isSigningInRef.current) {
            return;
          }

          if (isExplicitSignOutRef.current) {
            isExplicitSignOutRef.current = false;
            clearCachedProfile(activeUserIdRef.current);
            clearUploadsSnapshots(activeUserIdRef.current);
            activeUserIdRef.current = null;
            setUser(null);
            setSession(null);
            updateProfileState(null);
            setIsProfileLoading(false);
            setLoading(false);
            return;
          }

          // Defer getSession outside onAuthStateChange so GoTrue releases its lock first
          setTimeout(async () => {
            if (!isMounted.current) return;
            try {
              const { data: checkData } = await supabase.auth.getSession();
              if (checkData?.session?.user && isMounted.current) {
                hydrateSessionUser(checkData.session.user, checkData.session);
                void fetchProfileSafely(checkData.session.user);
                return;
              }
            } catch {
              // Fall through if session check fails
            }

            if (!isMounted.current) return;
            clearCachedProfile(activeUserIdRef.current);
            clearUploadsSnapshots(activeUserIdRef.current);
            activeUserIdRef.current = null;
            setUser(null);
            setSession(null);
            updateProfileState(null);
            setIsProfileLoading(false);
            setLoading(false);
          }, 0);
          return;
        }

        if (
          event === 'TOKEN_REFRESHED' &&
          newSession?.user &&
          activeUserIdRef.current === newSession.user.id
        ) {
          setSession(newSession);
          setLoading(false);
          return;
        }

        if (newSession?.user) {
          const sessionUser = newSession.user;
          const isSameUser = activeUserIdRef.current === sessionUser.id;
          hydrateSessionUser(sessionUser, newSession);
          setLoading(false);
          if (!isSameUser || !profileRef.current || profileRef.current.id !== sessionUser.id) {
            // Schedule profile query in next macrotask so Supabase auth lock is never deadlocked
            setTimeout(() => {
              if (isMounted.current) {
                void fetchProfileSafely(sessionUser);
              }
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

  const signIn = async (email: string, password: string) => {
    isSigningInRef.current = true;
    isExplicitSignOutRef.current = false;
    try {
      const { data, error } = await withTimeout(
        supabase.auth.signInWithPassword({
          email,
          password,
        }),
        15000,
        'Authentication request timed out (Supabase Auth service unreachable).'
      );

      if (error) {
        return { error };
      }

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

  const signUp = async (
    email: string,
    password: string,
    fullName: string
  ) => {
    isSigningInRef.current = true;
    isExplicitSignOutRef.current = false;
    try {
      const payload = buildContributorSignupPayload(email, fullName);
      const emailRedirectTo = resolveAuthRedirectOrigin({
        configuredSiteUrl: import.meta.env.VITE_PUBLIC_SITE_URL,
        windowOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
      });
      const { data, error } = await supabase.auth.signUp({
        email: payload.email,
        password,
        options: {
          data: payload.metadata,
          ...(emailRedirectTo ? { emailRedirectTo } : {}),
        },
      });

      if (error) {
        return { error };
      }

      if (data.user && data.session) {
        activeUserIdRef.current = data.user.id;
        setUser(data.user);
        setSession(data.session);
        setIsProfileLoading(true);
        updateProfileState(null);

        try {
          await supabase
            .from('profiles')
            .upsert(
              {
                id: data.user.id,
                full_name: payload.fullName,
                role: 'contributor',
              },
              { onConflict: 'id', ignoreDuplicates: true }
            );
        } catch (profileErr) {
          console.error('Profile sync error:', profileErr);
        }

        await fetchProfileSafely(data.user);
      }

      return { error: null, user: data.user };
    } catch (err) {
      return { error: err as Error };
    } finally {
      setTimeout(() => {
        isSigningInRef.current = false;
      }, 500);
    }
  };

  const requestPasswordReset = async (email: string) => {
    try {
      const redirectTo = resolveAuthRedirectOrigin({
        configuredSiteUrl: import.meta.env.VITE_PUBLIC_SITE_URL,
        windowOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
      });
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo,
      });
      if (error) {
        return { error };
      }
      return { error: null };
    } catch (err) {
      return { error: err as Error };
    }
  };

  const completePasswordReset = async (newPassword: string) => {
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) {
        return { error };
      }
      clearRecoveryUrlParams();
      await signOut();
      return { error: null };
    } catch (err) {
      return { error: err as Error };
    }
  };

  const cancelPasswordReset = async () => {
    clearRecoveryUrlParams();
    if (session || user) {
      await signOut();
    } else {
      setIsPasswordRecovery(false);
    }
  };

  const signOut = async () => {
    isExplicitSignOutRef.current = true;
    const prevUserId = activeUserIdRef.current;
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Sign out warning:', err);
    } finally {
      clearCachedProfile(prevUserId);
      clearUploadsSnapshots(prevUserId);
      activeUserIdRef.current = null;
      setUser(null);
      updateProfileState(null);
      setSession(null);
      setIsProfileLoading(false);
      setIsPasswordRecovery(false);
    }
  };

  const refreshProfile = async () => {
    if (user) {
      setIsProfileLoading(true);
      await fetchProfileSafely(user);
    }
  };

  const updateProfile = async ({
    fullName,
    avatarFile,
    removeAvatar = false,
  }: UpdateProfileParams): Promise<{ error: Error | null }> => {
    if (!user) {
      return { error: new Error('You must be signed in to update your profile.') };
    }

    const nameCheck = normalizeDisplayName(fullName);
    if (nameCheck.error) {
      return { error: new Error(nameCheck.error) };
    }

    const previousAvatarUrl = profileRef.current?.avatar_url ?? null;
    const previousAvatarPath = extractAvatarStoragePath(previousAvatarUrl);
    let nextAvatarUrl: string | null = removeAvatar ? null : previousAvatarUrl;
    let uploadedNewPath: string | null = null;

    try {
      if (avatarFile) {
        const prepared = await prepareAvatarUploadBlob(avatarFile);
        const storagePath = buildAvatarStoragePath(user.id, prepared.mimeType);
        const { error: uploadErr } = await supabase.storage
          .from(AVATAR_BUCKET_NAME)
          .upload(storagePath, prepared.blob, {
            contentType: prepared.mimeType,
            cacheControl: '31536000',
            upsert: false,
          });
        if (uploadErr) {
          throw new Error(uploadErr.message || 'Failed to upload profile picture.');
        }
        uploadedNewPath = storagePath;
        const { data: pub } = supabase.storage
          .from(AVATAR_BUCKET_NAME)
          .getPublicUrl(storagePath);
        nextAvatarUrl = pub.publicUrl;
        await primeAvatarCacheFromBlob(nextAvatarUrl, prepared.blob);
      }

      const nowIso = new Date().toISOString();
      // Only mutate avatar_url in DB when the user explicitly uploads or removes a photo
      // so name-only or future profile updates can never accidentally clear an existing avatar.
      const updatePayload: {
        full_name: string;
        updated_at: string;
        avatar_url?: string | null;
      } = {
        full_name: nameCheck.value,
        updated_at: nowIso,
      };
      if (avatarFile || removeAvatar) {
        updatePayload.avatar_url = nextAvatarUrl;
      }

      const { data: updatedRow, error: updateErr } = await supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', user.id)
        .select('id, full_name, avatar_url, role')
        .single();

      if (updateErr || !updatedRow) {
        // Roll back newly uploaded avatar if DB profile update fails
        if (uploadedNewPath) {
          await supabase.storage.from(AVATAR_BUCKET_NAME).remove([uploadedNewPath]).catch(() => {});
        }
        throw new Error(updateErr?.message || 'Failed to save profile changes.');
      }

      const typedRow = updatedRow as {
        id: string;
        full_name?: string | null;
        avatar_url?: string | null;
        role?: string | null;
      };
      const normalizedRole = normalizeRole(typedRow.role ?? profileRef.current?.role);
      const savedName = typedRow.full_name || nameCheck.value;
      const savedAvatar = typedRow.avatar_url ?? null;

      if (isMounted.current) {
        const preservedDepartment = profileRef.current?.department ?? 'operations';
        const preservedPosition = profileRef.current?.position_title ?? null;
        const preservedIsCeo = Boolean(profileRef.current?.is_ceo);
        const preservedReportsTo = profileRef.current?.reports_to ?? null;
        const preservedPhone = profileRef.current?.phone ?? null;

        writeCachedProfile(user.id, savedName, normalizedRole, savedAvatar, {
          department: preservedDepartment,
          position_title: preservedPosition,
          is_ceo: preservedIsCeo,
          reports_to: preservedReportsTo,
          phone: preservedPhone,
        });
        updateProfileState({
          id: user.id,
          email: user.email || null,
          full_name: savedName,
          avatar_url: savedAvatar,
          role: normalizedRole,
          department: preservedDepartment,
          position_title: preservedPosition,
          is_ceo: preservedIsCeo,
          reports_to: preservedReportsTo,
          phone: preservedPhone,
          created_at: user.created_at,
          updated_at: nowIso,
        });
      }

      // Clean up replaced or removed avatar file belonging strictly to this user
      const ownedPrefix = `${user.id.toLowerCase()}/`;
      if (
        previousAvatarPath &&
        previousAvatarPath !== uploadedNewPath &&
        previousAvatarPath.toLowerCase().startsWith(ownedPrefix) &&
        (uploadedNewPath !== null || removeAvatar)
      ) {
        void supabase.storage.from(AVATAR_BUCKET_NAME).remove([previousAvatarPath]).catch(() => {});
      }

      // Sync Auth metadata reliably so fallback names/avatars persist across logins & schema updates
      await withTimeout(
        supabase.auth.updateUser({
          data: {
            full_name: savedName,
            avatar_url: savedAvatar,
          },
        }),
        4000,
        'Auth metadata sync timed out'
      ).catch(() => {});

      return { error: null };
    } catch (err) {
      return { error: err instanceof Error ? err : new Error('Failed to update profile.') };
    }
  };

  const role: UserRole = normalizeRole(profile?.role);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        session,
        loading,
        isProfileLoading,
        isPasswordRecovery,
        role,
        isConfigured: isSupabaseConfigured,
        signIn,
        signUp,
        requestPasswordReset,
        completePasswordReset,
        cancelPasswordReset,
        signOut,
        refreshProfile,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
