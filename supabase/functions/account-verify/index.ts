import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { withEdgeErrorLog } from '../_shared/edge_errors.ts';
import { freshCodeRefusal } from '../_shared/fresh_code.ts';
import { nearDatabase } from '../_shared/near_database.ts';
import { sessionAssuranceLevel } from '../_shared/session_aal.ts';
import { finishRecovery, recoveryState, startRecovery, stopRecovery } from './account_recovery.ts';
import { type Side, sideOf } from './auth_calls.ts';
import { type Caller, must, VerifyError } from './context.ts';
import { checkMailCode, emailVerified, sendMailCode } from './mail_code.ts';
import { notify } from './notify.ts';
import { passkeySignin, signinOptions } from './passkey_signin.ts';
import { listPasskeys, loginOptions, loginVerify, registerOptions, registerVerify, siteOf } from './passkeys.ts';
import { hashRecoveryCode, newRecoveryCodes, normalizeRecoveryCode } from './recovery_codes.ts';
import { ensureServerFactor, verifySession } from './server_factor.ts';

/**
 * account-verify: passkeys and recovery codes as a second sign-in step (docs/decisions/0020).
 * Every call is a POST, with the member's own session but for the first two.
 *   Nobody signed in yet:      ?action=passkey_signin_options | passkey_signin (docs/decisions/0076)
 *   After the password only:    ?action=passkey_login_options | passkey_login | recovery_login
 *                              | account_recovery | account_recovery_mail | account_recovery_start | account_recovery_finish | account_recovery_stop
 *   With a verified session:    ?action=status | passkey_add_options | passkey_add | passkey_remove | recovery_create | email_mail | email_verify
 */
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const serviceClient = () =>
  createClient<any>(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

async function resolveCaller(req: Request, side: Side): Promise<Caller> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new VerifyError(401, 'sign_in', 'Sign in first.');
  const admin = serviceClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) throw new VerifyError(401, 'sign_in', 'Your session has ended. Sign in again.');
  return { admin, user: data.user, token, side, verified: sessionAssuranceLevel(token) === 'aal2' };
}

/**
 * Another way into the account is a big action (docs/decisions/0074). It also sets up the server's authenticator, which
 * renews the code of this session: without this, an open screen could confirm itself.
 */
async function requireFreshCode(c: Caller): Promise<void> {
  const refusal = await freshCodeRefusal(c.admin, c.user.id, c.token);
  if (refusal) throw new VerifyError(refusal.status, refusal.code, refusal.error);
}

const tell = (c: Caller, title: string, body: string) => notify(c.admin, [c.user.id], title, body);

const codesLeft = async (c: Caller) => (must(await c.admin.from('member_recovery_codes').select('code_hash').eq('user_id', c.user.id).is('used_at', null)) ?? []).length;

async function recoveryCreate(c: Caller) {
  const session = await ensureServerFactor(c);
  const codes = newRecoveryCodes();
  const rows = await Promise.all(codes.map(async (code) => ({ user_id: c.user.id, code_hash: await hashRecoveryCode(code) })));
  must(await c.admin.from('member_recovery_codes').delete().eq('user_id', c.user.id));
  must(await c.admin.from('member_recovery_codes').insert(rows));
  return { codes, session };
}

async function recoveryLogin(c: Caller, input: unknown) {
  const refused = new VerifyError(400, 'code_refused', 'That recovery code did not work. Each code works once.');
  const code = normalizeRecoveryCode(input);
  if (!code) throw refused;
  const mine = () => c.admin.from('member_recovery_codes');
  const code_hash = await hashRecoveryCode(code);
  // One statement marks it used, so the same code cannot pass twice.
  const used = must(await mine().update({ used_at: new Date().toISOString() }).eq('user_id', c.user.id).eq('code_hash', code_hash).is('used_at', null).select('code_hash'));
  if (!used?.length) throw refused;
  let session;
  try {
    session = await verifySession(c);
  } catch (err) {
    await mine().update({ used_at: null }).eq('user_id', c.user.id).eq('code_hash', code_hash);
    throw err;
  }
  const codes_left = await codesLeft(c);
  await tell(c, 'A recovery code was used to sign in', `${codes_left} codes are left. If this was not you, change your password and tell an admin.`);
  return { session, codes_left };
}

async function handle(req: Request): Promise<Response> {
  const action = new URL(req.url).searchParams.get('action') ?? '';
  const body = await req.json().catch(() => ({}));
  const site = () => siteOf(req.headers.get('origin'));
  if (action === 'passkey_signin_options') return json({ options: await signinOptions(site()) });
  if (action === 'passkey_signin') return json({ session: await passkeySignin(serviceClient(), await sideOf(req), site(), body?.response, req.headers.get('user-agent')) });

  const c = await resolveCaller(req, await sideOf(req));
  if (action === 'passkey_login_options') return json({ options: await loginOptions(c, site()) });
  if (action === 'passkey_login') {
    await loginVerify(c, site(), body?.response);
    return json({ session: await verifySession(c) });
  }
  if (action === 'recovery_login') return json(await recoveryLogin(c, body?.code));
  if (action === 'account_recovery') return json(await recoveryState(c));
  if (action === 'account_recovery_mail') {
    await sendMailCode(c);
    return json({ ok: true });
  }
  if (action === 'account_recovery_start') return json(await startRecovery(c, body?.code));
  if (action === 'account_recovery_finish') return json(await finishRecovery(c, body?.code));
  if (action === 'account_recovery_stop') return json(await stopRecovery(c));

  // Otherwise a stolen password alone could add a passkey and pass the second step with it.
  if (!c.verified) throw new VerifyError(403, 'mfa_required', 'Enter the code from your authenticator app first.');
  if (action === 'status') return json({ passkeys: await listPasskeys(c), codes_left: await codesLeft(c), email_verified: await emailVerified(c) });
  if (action === 'email_mail') {
    await sendMailCode(c);
    return json({ ok: true });
  }
  if (action === 'email_verify') {
    await checkMailCode(c, body?.code);
    return json({ email_verified: true });
  }
  if (['recovery_create', 'passkey_add_options', 'passkey_remove'].includes(action)) await requireFreshCode(c);
  if (action === 'recovery_create') return json(await recoveryCreate(c));
  // Only passkey_add_options gives out the challenge that passkey_add needs, so the code is asked for once.
  if (action === 'passkey_add_options') {
    const options = await registerOptions(c, site());
    // Done first: it renews the session, which must reach the browser even if the passkey is then refused.
    return json({ options, session: await ensureServerFactor(c) });
  }
  if (action === 'passkey_add') {
    await registerVerify(c, site(), body?.response, body?.name);
    await tell(c, 'A passkey was added to your account', 'If this was not you, remove it under Account Profile and change your password.');
    return json({ passkeys: await listPasskeys(c) });
  }
  if (action === 'passkey_remove') {
    must(await c.admin.from('member_passkeys').delete().eq('user_id', c.user.id).eq('id', String(body?.id ?? '')));
    return json({ passkeys: await listPasskeys(c) });
  }
  return json({ code: 'unknown_action', error: 'Unknown action' }, 404);
}

Deno.serve(nearDatabase('account-verify', withEdgeErrorLog('account-verify', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    return await handle(req);
  } catch (err) {
    if (err instanceof VerifyError) return json({ code: err.code, error: err.message }, err.status);
    console.error('[account-verify]', err instanceof Error ? err.message : String(err));
    return json({ code: 'server_error', error: 'Something went wrong. Please try again.' }, 500);
  }
})));
