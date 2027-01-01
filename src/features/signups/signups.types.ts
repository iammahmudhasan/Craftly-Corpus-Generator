export type SignupStatus = 'pending' | 'approved' | 'rejected';
/** How many wait; the marker changes with every request and decision. */
export interface SignupWaiting {
  count: number;
  marker: string;
}

/** Why an account can or cannot sign in, as signup_state says it. */
export type SignupState = 'waiting' | 'open' | 'rejected' | 'closed' | 'reapply' | 'none';

export type SignupDecision = 'approve' | 'reject';

/** One self-service sign-up, as list_signup_requests returns it (admins only). */
export interface SignupRequest {
  user_id: string;
  email: string | null;
  full_name: string | null;
  requested_at: string;
  status: SignupStatus;
  decided_at: string | null;
  /** The member typed a code sent to this address. Not needed for approval. */
  email_verified: boolean;
  /** When an earlier account of the same mailbox was removed (docs/decisions/0033). */
  removed_before?: string | null;
}
