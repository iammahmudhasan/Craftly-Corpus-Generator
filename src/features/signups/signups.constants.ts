/** Shown on the sign-in screen when Supabase Auth refuses a held account. */
export const SIGNUP_PENDING_MESSAGE =
  'Your account is waiting for an admin to approve it. You can sign in as soon as it is approved.';

/** Shown after a successful sign-up. */
export const SIGNUP_CREATED_MESSAGE =
  'Account created. Confirm your email from your inbox; an admin then approves the account before you can sign in.';

export const SIGNUP_STATUS_LABEL = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected' } as const;
