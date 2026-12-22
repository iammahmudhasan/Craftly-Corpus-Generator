// For a member who has lost the phone, every passkey and every recovery code (docs/decisions/0021).
// Whoever controls the email can also reset the password, so an emailed code alone is not enough:
// the waiting time gives the real owner a chance to stop a recovery they did not start.
import { sessionClaims } from '../_shared/session_aal.ts';
import { type Caller, must, VerifyError } from './context.ts';
import { notify } from './notify.ts';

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

/** "rahim@gmail.com" -> "r•••@gmail.com" */
export function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  return domain ? `${name.slice(0, 1)}•••@${domain}` : '';
}

export async function recoveryState(c: Caller) {
  const row = must(await c.admin.from('member_account_recoveries').select('ready_at, expires_at')
    .eq('user_id', c.user.id).eq('status', 'waiting').gt('expires_at', new Date().toISOString()).maybeSingle());
  return { recovery: row && { ready_at: row.ready_at, expires_at: row.expires_at, ready: Date.parse(row.ready_at) <= Date.now() }, email: maskEmail(c.user.email ?? '') };
}

export async function sendRecoveryMail(c: Caller): Promise<void> {
  if (!must(await c.admin.rpc('claim_recovery_mail', { p_user_id: c.user.id }))) {
    throw new VerifyError(429, 'rate_limited', 'A code was sent already. Wait a minute; you can ask for five codes a day.');
  }
  const { status, data } = await auth('/otp', { email: c.user.email, create_user: false });
  if (status < 300) return;
  must(await c.admin.rpc('release_recovery_mail', { p_user_id: c.user.id }));
  console.error('[account-verify] recovery mail:', status, data?.error_code ?? data?.msg ?? '');
  throw new VerifyError(503, 'mail_failed', 'The email could not be sent. Try again in a few minutes.');
}

async function checkMailCode(c: Caller, input: unknown): Promise<void> {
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
}

export async function startRecovery(c: Caller, code: unknown) {
  await checkMailCode(c, code);
  const out = must(await c.admin.rpc('start_account_recovery', { p_user_id: c.user.id }));
  if (out?.is_new) {
    await notify(c.admin, [c.user.id], 'Account recovery started', 'Someone asked to reset the sign-in verification of your account. If this was not you, open Craftly, stop it and change your password.');
    // Empty unless this is an admin account.
    await notify(c.admin, out.other_admins ?? [], 'An admin account is being recovered', `${maskEmail(c.user.email ?? '')} asked to reset their sign-in verification. Ask them whether it was them.`);
  }
  return await recoveryState(c);
}

export async function finishRecovery(c: Caller, code: unknown) {
  const { recovery } = await recoveryState(c);
  if (!recovery) throw new VerifyError(409, 'no_recovery', 'There is no recovery to finish. Start a new one.');
  if (!recovery.ready) throw new VerifyError(409, 'not_ready', 'The waiting time is not over yet.');
  await checkMailCode(c, code);
  const result = must(await c.admin.rpc('finish_account_recovery', { p_user_id: c.user.id, p_session_id: sessionClaims(c.token)?.session_id }));
  if (result === 'signed_in') {
    throw new VerifyError(409, 'signed_in', 'This recovery was stopped because someone has since signed in to your account with a verification code or passkey.');
  }
  if (result !== 'done') throw new VerifyError(409, 'no_recovery', 'There is no recovery to finish. Start a new one.');
  await notify(c.admin, [c.user.id], 'Your sign-in verification was reset', 'Account recovery is finished and every other device was signed out.');
  return { ok: true };
}

export async function stopRecovery(c: Caller) {
  const rows = must(await c.admin.from('member_account_recoveries').update({ status: 'stopped', closed_at: new Date().toISOString() })
    .eq('user_id', c.user.id).eq('status', 'waiting').select('id'));
  if (rows?.length) await notify(c.admin, [c.user.id], 'Account recovery stopped', 'If you did not start it, change your password now.');
  return await recoveryState(c);
}
