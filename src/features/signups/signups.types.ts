export type SignupStatus = 'pending' | 'approved' | 'rejected';
export type SignupDecision = 'approve' | 'reject';

/** One self-service sign-up, as list_signup_requests returns it (admins only). */
export interface SignupRequest {
  user_id: string;
  email: string | null;
  full_name: string | null;
  requested_at: string;
  status: SignupStatus;
  decided_at: string | null;
  email_confirmed: boolean;
}
