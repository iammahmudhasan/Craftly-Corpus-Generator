import { supabase } from '../../lib/supabase';
import type { MemberQuality } from './quality.types';

/** The database answers a CEO with two-step sign-in and nobody else. */
export async function fetchMemberQuality(): Promise<MemberQuality[]> {
  const { data, error } = await supabase.rpc('member_quality_board');
  if (error) throw new Error(error.message);
  return (data ?? []) as MemberQuality[];
}
