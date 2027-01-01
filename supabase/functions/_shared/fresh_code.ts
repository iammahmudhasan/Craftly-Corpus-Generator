import { sessionClaims } from './session_aal.ts';

/** What a person is told when a big action needs a code first (docs/decisions/0074). The website asks for it and repeats the call. */
const ANSWERS: Record<string, { status: number; error: string }> = {
  confirm_needed: { status: 428, error: 'Confirm that it is you first.' },
  sign_in_again: { status: 403, error: 'Your authenticator app was set up today. Sign out, sign in again, and then try once more.' },
};

/** null: the second step was entered in this session in the last 15 minutes. Call it with a token auth.getUser has verified. */
// deno-lint-ignore no-explicit-any
export async function freshCodeRefusal(admin: any, userId: string, token: string): Promise<{ status: number; code: string; error: string } | null> {
  const { data, error } = await admin.rpc('fresh_code_refusal', { p_user: userId, p_session: sessionClaims(token)?.session_id ?? null });
  if (error) throw new Error(`fresh_code_refusal: ${error.message}`);
  if (data === null) return null;
  const code = ANSWERS[data] ? String(data) : 'confirm_needed';
  return { code, ...ANSWERS[code] };
}
