import type { Session, User } from '@supabase/supabase-js';
import type { DepartmentId, UserProfile, UserRole } from '../../types/database';

export interface UpdateProfileParams {
  fullName: string;
  avatarFile?: File | null;
  removeAvatar?: boolean;
}

export interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  session: Session | null;
  loading: boolean;
  isProfileLoading: boolean;
  isPasswordRecovery: boolean;
  /** The second sign-in step is done: only then the database answers. */
  verified: boolean;
  /** This device was signed out by the server, not by a tap on "Sign out": what to say on the sign-in page. */
  signedOutNotice: string | null;
  role: UserRole;
  isConfigured: boolean;
  signIn: (email: string, password: string, captchaToken?: string) => Promise<{ error: Error | null }>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    captchaToken?: string
  ) => Promise<{ error: Error | null; user?: User | null }>;
  requestPasswordReset: (email: string, captchaToken?: string) => Promise<{ error: Error | null }>;
  completePasswordReset: (newPassword: string) => Promise<{ error: Error | null }>;
  cancelPasswordReset: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfile: (params: UpdateProfileParams) => Promise<{ error: Error | null }>;
}

export interface CachedProfilePayload {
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

export interface ProfileRowRecord {
  id: string;
  full_name?: string | null;
  avatar_url?: string | null;
  role?: string | null;
  department?: string | null;
  position_title?: string | null;
  is_ceo?: boolean | null;
  reports_to?: string | null;
  phone?: string | null;
}
