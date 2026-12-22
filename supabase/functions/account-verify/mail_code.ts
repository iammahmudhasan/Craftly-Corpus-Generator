// Codes sent to the member's email, for account recovery and for verifying the address.
import { type Caller, must, VerifyError } from './context.ts';

/** Mail and code checks go through Supabase Auth, which owns the mail server and the codes. */
async function auth(path: string, body: unknown, bearer = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''): Promise<{ status: number; data: any }> {
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1${path}`, {
    method: 'POST',
    headers: { apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

export async function sendMailCode(c: Caller): Promise<void> {
  if (!must(await c.admin.rpc('claim_recovery_mail', { p_user_id: c.user.id }))) {
    throw new VerifyError(429, 'rate_limited', 'A code was sent already. Wait a minute; you can ask for five codes a day.');
  }
  const { status, data } = await auth('/otp', { email: c.user.email, create_user: false });
  if (status < 300) return;
  must(await c.admin.rpc('release_recovery_mail', { p_user_id: c.user.id }));
  console.error('[account-verify] recovery mail:', status, data?.error_code ?? data?.msg ?? '');
  throw new VerifyError(503, 'mail_failed', 'The email could not be sent. Try again in a few minutes.');
}

/** Returns only for the right code. It also proves that the address is the member's. */
export async function checkMailCode(c: Caller, input: unknown): Promise<void> {
  const token = String(input ?? '').replace(/\s/g, '');
  const refused = new VerifyError(400, 'code_refused', 'That code did not work. Enter the newest code from your email.');
  if (!/^\d{6,10}$/.test(token)) throw refused;
  if (!must(await c.admin.rpc('claim_recovery_try', { p_user_id: c.user.id }))) {
    throw new VerifyError(429, 'too_many', 'This code has expired or was tried too often. Ask for a new one.');
  }
  const { status, data } = await auth('/verify', { type: 'email', email: c.user.email, token });
  if (status >= 500) throw new Error(`auth verify ${status}`);
  if (status >= 300 || data?.user?.id !== c.user.id) throw refused;
  // Checking a code also opens a session; it is not needed.
  await auth('/logout?scope=local', {}, data.access_token);
  must(await c.admin.from('member_verified_emails').upsert({ user_id: c.user.id, email: String(c.user.email).toLowerCase(), verified_at: new Date().toISOString() }));
}

export async function emailVerified(c: Caller): Promise<boolean> {
  const row = must(await c.admin.from('member_verified_emails').select('email').eq('user_id', c.user.id).maybeSingle());
  return row?.email === String(c.user.email ?? '').toLowerCase();
}
