/** Shown on the sign-in screen when Supabase Auth refuses a held account. */
export const SIGNUP_PENDING_MESSAGE =
  'Your account is waiting to be approved. You can sign in as soon as it is approved.';

/** Shown after a successful sign-up. */
export const SIGNUP_CREATED_MESSAGE =
  'Your request is in. New accounts are approved by hand; then you can sign in with this email and password. If you already have an account, just sign in.';

export const SIGNUP_STATUS_LABEL = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected' } as const;
