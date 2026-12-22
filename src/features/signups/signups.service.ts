import { supabase } from '../../lib/supabase';
import type { SignupDecision, SignupRequest } from './signups.types';

/** Pending sign-ups first, then the last 30 days of decisions (admins only). */
export async function fetchSignupRequests(): Promise<SignupRequest[]> {
  const { data, error } = await supabase.rpc('list_signup_requests');
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as SignupRequest[]) : [];
}

/** Approve (lifts the hold, creates the profile) or reject (keeps the hold). */
export async function decideSignupRequest(userId: string, decision: SignupDecision): Promise<void> {
  const { error } = await supabase.rpc('decide_signup_request', { p_user_id: userId, p_decision: decision });
  if (error) throw new Error(error.message);
}

/** Decides several waiting sign-ups at once; returns how many. The server takes at most 200 per call. */
export async function decideSignupRequests(userIds: string[], decision: SignupDecision): Promise<number> {
  let done = 0;
  for (let i = 0; i < userIds.length; i += 200) {
    const { data, error } = await supabase.rpc('decide_signup_requests', { p_user_ids: userIds.slice(i, i + 200), p_decision: decision });
    if (error) throw new Error(error.message);
    done += Number(data) || 0;
  }
  return done;
}
