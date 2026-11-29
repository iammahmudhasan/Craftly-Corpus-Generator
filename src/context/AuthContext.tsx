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

  // Non-blocking profile loader with instant fallback
  const fetchProfile = async (currentUser: User) => {
    // 1. Immediately create a safe fallback so the user is never blocked
    const fallbackProfile: UserProfile = {
      id: currentUser.id,
      email: currentUser.email || null,
      full_name: currentUser.user_metadata?.full_name || currentUser.email?.split('@')[0] || 'Team Contributor',
      role: (currentUser.user_metadata?.role as UserRole) || 'contributor',
      created_at: currentUser.created_at,
    };

    if (!isMounted.current) return;
    setProfile(fallbackProfile);

    // 2. Asynchronously query the profiles table with a short timeout
    try {
      const queryPromise = supabase
        .from('profiles')
        .select('*')
        .eq('id', currentUser.id)
        .maybeSingle();

      const timeoutPromise = new Promise<{ data: null; error: null }>((resolve) =>
        setTimeout(() => resolve({ data: null, error: null }), 1800)
      );

      const { data } = await Promise.race([queryPromise, timeoutPromise]);

      if (data && isMounted.current) {
        setProfile(data as UserProfile);
      }
    } catch (err) {
      console.warn('Background profile fetch warning (using fallback):', err);
    }
  };

  useEffect(() => {
    isMounted.current = true;

    // Hard fallback timeout: loading MUST resolve to false within 2 seconds MAX
    const safetyTimer = setTimeout(() => {
      if (isMounted.current) {
        setLoading(false);
      }
    }, 1800);

    const initAuth = async () => {
      try {
        if (!isSupabaseConfigured) {
          setLoading(false);
          return;
        }

        // Get initial session with a 1.5s timeout race
        const sessionPromise = supabase.auth.getSession();
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Session timeout')), 1500)
        );

        const { data } = await Promise.race([sessionPromise, timeoutPromise]).catch(() => ({
          data: { session: null },
        }));

        const initialSession = data?.session ?? null;

        if (isMounted.current) {
          setSession(initialSession);
          setUser(initialSession?.user ?? null);
          if (initialSession?.user) {
            // Immediate fallback + background enrich
            fetchProfile(initialSession.user);
          }
        }
      } catch (err) {
        console.warn('Initial session resolution completed with fallback:', err);
      } finally {
        if (isMounted.current) {
          setLoading(false);
          clearTimeout(safetyTimer);
        }
      }
    };

    initAuth();

    // Listen to live auth changes
    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const { data } = supabase.auth.onAuthStateChange(async (_event, newSession) => {
        if (!isMounted.current) return;
        setSession(newSession);
        setUser(newSession?.user ?? null);
        if (newSession?.user) {
          fetchProfile(newSession.user);
        } else {
          setProfile(null);
        }
        setLoading(false);
      });
      subscription = data.subscription;
    } catch (err) {
      console.warn('Auth listener setup error:', err);
      setLoading(false);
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
        await fetchProfile(data.user);
      }

      return { error: null };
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
      await fetchProfile(user);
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
