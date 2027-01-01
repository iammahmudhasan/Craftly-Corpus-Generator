import type { SignupState } from './signups.types';

/** First words when Supabase Auth refuses an account. It gives one answer for waiting and for closed, so this says both. */
export const SIGNUP_PENDING_MESSAGE =
  'This account cannot sign in right now. It is waiting for approval, or it was closed. If you have another Craftly account, sign in with its email.';

/** What the server then says about that account (docs/decisions/0064). */
export const SIGNUP_STATE_MESSAGE: Record<SignupState, string> = {
  waiting: 'Your account is waiting to be approved. This page tells you as soon as it is approved.',
  open: 'Your account is approved. You can sign in now.',
  rejected: 'Your request was not approved. If you think this is a mistake, talk to the person who invited you.',
  closed: 'This account is closed. It is not waiting for approval. If you have another Craftly account, sign in with that email. If not, talk to the person who invited you.',
  reapply: 'This account was closed. You can apply again with the same email: choose Create an account.',
  none: 'There is no account with this email. Check the spelling.',
};

/** Shown after a successful sign-up, while the page waits for the answer. */
export const SIGNUP_CREATED_MESSAGE =
  'Your request is in. An admin looks at every new account, and this page tells you as soon as yours is open. If you already have an account, just sign in.';

export const SIGNUP_STATUS_LABEL = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected' } as const;
