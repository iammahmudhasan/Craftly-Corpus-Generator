// For a member who has lost the phone, every passkey and every recovery code (docs/decisions/0021).
// Whoever controls the email can also reset the password, so an emailed code alone is not enough:
// the waiting time gives the real owner a chance to stop a recovery they did not start.
import { sessionClaims } from '../_shared/session_aal.ts';
import { type Caller, must, VerifyError } from './context.ts';
import { checkMailCode } from './mail_code.ts';
import { notify } from './notify.ts';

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
