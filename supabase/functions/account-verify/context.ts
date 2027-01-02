import type { createClient, User } from 'npm:@supabase/supabase-js@2.121.0';
import type { Side } from './auth_calls.ts';

export type Admin = ReturnType<typeof createClient<any>>;

export interface Caller {
  admin: Admin;
  user: User;
  /** The caller's access token; Supabase Auth calls are made as the caller. */
  token: string;
  /** From where the request came, for Supabase Auth. */
  side: Side;
  /** The session was verified with a second step. */
  verified: boolean;
}

export interface SessionTokens {
  access_token: string;
  refresh_token: string;
}

/** A refusal the member can act on; anything else is a 500. */
export class VerifyError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

/** Throws on a database error, so no step goes on with half a result. */
export function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}
