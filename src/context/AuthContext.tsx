import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { UserProfile, UserRole } from '../types/database';

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  session: Session | null;
  loading: boolean;
  role: UserRole;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string, role?: UserRole) => Promise<{ error: Error | null; user?: User | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const isMounted = useRef(true);
  const isSigningInRef = useRef(false);
  const isExplicitSignOutRef = useRef(false);

  // Resilient fallback profile from user metadata or email
  const createFallbackProfile = (u: User): UserProfile => ({
    id: u.id,
    email: u.email || null,
    full_name: u.user_metadata?.full_name || u.email?.split('@')[0] || 'Contributor',
    role: u.user_metadata?.role === 'admin' ? 'admin' : 'contributor',
    created_at: u.created_at,
  });

  // Safely fetch public.profiles (full_name, role) without ever blocking or clearing session
  const fetchProfileSafely = async (currentUser: User) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name, role, avatar_url, created_at, updated_at')
        .eq('id', currentUser.id)
        .maybeSingle();

      if (error) {
        console.warn('Profile fetch warning (keeping active session & fallback profile):', error.message);
        return;
      }

      if (data && isMounted.current) {
        const row = data as Partial<UserProfile>;
        setProfile({
          id: currentUser.id,
          email: row.email || currentUser.email || null,
          full_name: row.full_name || currentUser.user_metadata?.full_name || currentUser.email?.split('@')[0] || 'Contributor',
          role: row.role === 'admin' ? 'admin' : 'contributor',
          avatar_url: row.avatar_url || null,
          created_at: row.created_at || currentUser.created_at,
          updated_at: row.updated_at,
        });
      }
    } catch (err) {
      console.warn('Profile fetch caught error (keeping active session & fallback profile):', err);
    }
  };

  useEffect(() => {
    isMounted.current = true;

    // Hard fallback timeout: loading ALWAYS resolves to false within 1.5 seconds max
    const safetyTimer = setTimeout(() => {
      if (isMounted.current) {
        setLoading(false);
      }
    }, 1500);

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
          setSession(initialSession);
          setUser(initialSession.user);
          setProfile((prev) =>
            prev && prev.id === initialSession.user.id
              ? prev
              : createFallbackProfile(initialSession.user)
          );
          fetchProfileSafely(initialSession.user);
        }
      } catch (err) {
        console.warn('Initial session resolution fallback:', err);
      } finally {
        if (isMounted.current) {
          setLoading(false);
          clearTimeout(safetyTimer);
        }
      }
    };

    initAuth();

    // Listen to live auth state changes
    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const { data } = supabase.auth.onAuthStateChange(async (event, newSession) => {
        if (!isMounted.current) return;

        if (event === 'SIGNED_OUT') {
          // Ignore spurious SIGNED_OUT events while actively signing in
          if (isSigningInRef.current) {
            return;
          }

          if (isExplicitSignOutRef.current) {
            isExplicitSignOutRef.current = false;
            setUser(null);
            setSession(null);
            setProfile(null);
            setLoading(false);
            return;
          }

          // Verify whether a valid session truly does not exist before clearing state
          try {
            const { data: checkData } = await supabase.auth.getSession();
            if (checkData?.session?.user) {
              setSession(checkData.session);
              setUser(checkData.session.user);
              return;
            }
          } catch {
            // Fall through if check fails
          }

          setUser(null);
          setSession(null);
          setProfile(null);
          setLoading(false);
          return;
        }

        if (newSession?.user) {
          setSession(newSession);
          setUser(newSession.user);
          setProfile((prev) =>
            prev && prev.id === newSession.user.id
              ? prev
              : createFallbackProfile(newSession.user)
          );
          fetchProfileSafely(newSession.user);
        }
        setLoading(false);
      });
      subscription = data.subscription;
    } catch (err) {
      console.warn('Auth listener setup error:', err);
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
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        return { error };
      }

      if (data.user) {
        setUser(data.user);
        setSession(data.session);
        setProfile(createFallbackProfile(data.user));
        // Enrich profile in background without ever blocking login
        fetchProfileSafely(data.user);
      }

      return { error: null };
    } catch (err) {
      return { error: err as Error };
    } finally {
      // Short grace period so any stale SIGNED_OUT race cannot wipe the fresh sign-in
      setTimeout(() => {
        isSigningInRef.current = false;
      }, 500);
    }
  };

  const signUp = async (
    email: string,
    password: string,
    fullName: string,
    selectedRole: UserRole = 'contributor'
  ) => {
    isSigningInRef.current = true;
    isExplicitSignOutRef.current = false;
    try {
      const trimmedName = fullName.trim() || email.split('@')[0] || 'Contributor';
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: trimmedName,
            role: selectedRole,
          },
        },
      });

      if (error) {
        return { error };
      }

      if (data.user && data.session) {
        setUser(data.user);
        setSession(data.session);
        setProfile({
          id: data.user.id,
          email: data.user.email || email,
          full_name: trimmedName,
          role: selectedRole,
          created_at: data.user.created_at,
        });

        // Safely upsert profile into public.profiles without blocking or signing out
        try {
          await supabase.from('profiles').upsert({
            id: data.user.id,
            full_name: trimmedName,
            role: selectedRole,
          });
        } catch (profileErr) {
          console.warn('Profile upsert warning during signup (session preserved):', profileErr);
        }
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

  const signOut = async () => {
    isExplicitSignOutRef.current = true;
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Sign out warning:', err);
    } finally {
      setUser(null);
      setProfile(null);
      setSession(null);
    }
  };

  const refreshProfile = async () => {
    if (user) {
      await fetchProfileSafely(user);
    }
  };

  const role: UserRole = profile?.role || 'contributor';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        session,
        loading,
        role,
        isConfigured: isSupabaseConfigured,
        signIn,
        signUp,
        signOut,
        refreshProfile,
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
