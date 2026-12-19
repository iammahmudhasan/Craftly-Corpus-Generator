import { supabase } from '../../lib/supabase';
import type { SignupDecision, SignupRequest } from './signups.types';

/** Pending sign-ups first, then the last 30 days of decisions (admins only). */
export async function fetchSignupRequests(): Promise<SignupRequest[]> {
  const { data, error } = await supabase.rpc('list_signup_requests');
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as SignupRequest[]) : [];
}

/** Approve (lifts the hold, confirms the email, creates the profile) or reject (keeps the hold). */
export async function decideSignupRequest(userId: string, decision: SignupDecision): Promise<void> {
  const { error } = await supabase.rpc('decide_signup_request', { p_user_id: userId, p_decision: decision });
  if (error) throw new Error(error.message);
}
