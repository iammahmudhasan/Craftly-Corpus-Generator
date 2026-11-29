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
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null; user?: User | null }>;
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

  // Generate a resilient fallback profile from user metadata or email
  const createFallbackProfile = (u: User): UserProfile => ({
    id: u.id,
    email: u.email || null,
    full_name: u.user_metadata?.full_name || u.email?.split('@')[0] || 'Member',
    role: (u.user_metadata?.role as UserRole) || 'contributor',
    created_at: u.created_at,
  });

  // Safely attempt to fetch public.profiles without ever blocking or signing out
  const fetchProfileSafely = async (currentUser: User) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', currentUser.id)
        .maybeSingle();

      if (error) {
        console.warn('Profile fetch warning (fallback remains active):', error.message);
        return;
      }

      if (data && isMounted.current) {
        setProfile(data as UserProfile);
      }
    } catch (err) {
      console.warn('Profile fetch caught error (fallback remains active):', err);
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

        if (isMounted.current) {
          if (initialSession?.user) {
            setSession(initialSession);
            setUser(initialSession.user);
            setProfile(createFallbackProfile(initialSession.user));
            // Enrich profile in background
            fetchProfileSafely(initialSession.user);
          }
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

        // ONLY wipe state on explicit user signout event
        if (event === 'SIGNED_OUT') {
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
        // Enrich profile in background without awaiting or blocking
        fetchProfileSafely(data.user);
      }

      return { error: null };
    } catch (err) {
      return { error: err as Error };
    }
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    try {
      const trimmedName = fullName.trim() || email.split('@')[0] || 'Member';
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: trimmedName,
            role: 'contributor',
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
        fetchProfileSafely(data.user);
      }

      return { error: null, user: data.user };
    } catch (err) {
      return { error: err as Error };
    }
  };

  const signOut = async () => {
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
