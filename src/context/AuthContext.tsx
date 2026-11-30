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

export function normalizeRole(rawRole: unknown): UserRole {
  return String(rawRole || '').trim().toLowerCase() === 'admin' ? 'admin' : 'contributor';
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const isMounted = useRef(true);
  const isSigningInRef = useRef(false);
  const isExplicitSignOutRef = useRef(false);

  // Fallback profile before/if database row resolves (never reads user_metadata.role)
  const createFallbackProfile = (u: User): UserProfile => ({
    id: u.id,
    email: u.email || null,
    full_name: u.user_metadata?.full_name || u.email?.split('@')[0] || 'Contributor',
    role: 'contributor',
    created_at: u.created_at,
  });

  // Always fetch public.profiles (id, full_name, role) as the single source of truth
  const fetchProfileSafely = async (currentUser: User) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, role')
        .eq('id', currentUser.id)
        .single();

      if (error) {
        console.error('Profile fetch error:', error);
        return;
      }

      if (data && isMounted.current) {
        const row = data as { id: string; full_name?: string | null; role?: string | null };
        setProfile({
          id: row.id || currentUser.id,
          email: currentUser.email || null,
          full_name:
            row.full_name ||
            currentUser.user_metadata?.full_name ||
            currentUser.email?.split('@')[0] ||
            'Contributor',
          role: normalizeRole(row.role),
          created_at: currentUser.created_at,
        });
      }
    } catch (err) {
      console.error('Profile fetch error:', err);
    }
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
          setSession(initialSession);
          setUser(initialSession.user);
          setProfile((prev) =>
            prev && prev.id === initialSession.user.id
              ? prev
              : createFallbackProfile(initialSession.user)
          );
          await fetchProfileSafely(initialSession.user);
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

    // Listen to live auth state changes and await public.profiles sync
    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const { data } = supabase.auth.onAuthStateChange(async (event, newSession) => {
        if (!isMounted.current) return;

        if (event === 'SIGNED_OUT') {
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

          try {
            const { data: checkData } = await supabase.auth.getSession();
            if (checkData?.session?.user) {
              setSession(checkData.session);
              setUser(checkData.session.user);
              await fetchProfileSafely(checkData.session.user);
              return;
            }
          } catch {
            // Fall through if session check fails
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
          await fetchProfileSafely(newSession.user);
        }
        if (isMounted.current) {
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
        await fetchProfileSafely(data.user);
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
        setProfile(createFallbackProfile(data.user));

        try {
          await supabase.from('profiles').upsert({
            id: data.user.id,
            full_name: trimmedName,
            role: selectedRole,
          });
        } catch (profileErr) {
          console.error('Profile upsert error:', profileErr);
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

  const role: UserRole = normalizeRole(profile?.role);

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
