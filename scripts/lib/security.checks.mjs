/**
 * Checks for the security hardening: no corpus function is callable signed-out,
 * every CLI/API key expires (admin 90 days, upload-only 365 days) and expired
 * keys are refused and not counted, and every download link issued to a caller
 * is logged so the watchdog can alert on bulk downloads, and admin powers need
 * two-step sign-in (aal2) in the database, the upload function and the website. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
const schema = () => read('supabase/schema.sql');

function migration(name) {
  const sql = read(`supabase/migrations/${name}`);
  assert.equal(schema().includes(sql.trim()), true, `schema.sql must contain ${name} verbatim`);
  return sql.replace(/^\s*--.*$/gm, '');
}

export async function runSecurityChecks(tempRoot) {
  const anon = migration('20261218015000_revoke_anon_corpus_functions.sql');
  for (const fn of [
    'canonical_corpus_storage_path', 'format_corpus_serial_filename', 'get_corpus_oversight_summary',
    'list_corpus_upload_ids', 'list_corpus_uploads_page', 'matches_corpus_status_filter',
  ]) {
    assert.match(anon, new RegExp(`REVOKE EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon;`), `${fn} is closed to anon`);
    assert.match(anon, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated, service_role;`), `${fn} stays open after sign-in`);
  }

  const expiry = migration('20261218016000_cli_key_expiry.sql');
  assert.match(expiry, /WHEN NEW\.scope = 'upload' THEN INTERVAL '365 days' ELSE INTERVAL '90 days'/);
  assert.match(expiry, /IF NEW\.expires_at IS NULL OR NEW\.expires_at > v_cap THEN/);
  assert.match(expiry, /BEFORE INSERT OR UPDATE OF expires_at, scope, created_at ON public\.cli_api_keys/);
  assert.ok(expiry.indexOf('UPDATE public.cli_api_keys') < expiry.indexOf('CREATE TRIGGER'), 'backfill runs before the cap trigger');
  for (const f of ['supabase/functions/corpus-upload/caller_auth.ts', 'supabase/functions/corpus-api/index.ts', 'supabase/functions/corpus-cli/index.ts']) {
    assert.match(read(f), /expires_at && new Date\(\w+\.expires_at\)\.getTime\(\) < Date\.now\(\)/, `${f} refuses expired keys`);
  }
  assert.match(read('supabase/functions/corpus-upload/cli_keys_handler.ts'), /!\(k\.expires_at && new Date\(k\.expires_at\)\.getTime\(\) <= now\)/, 'expired keys do not count toward the contributor cap');

  const bulk = migration('20261218017000_bulk_download_alert.sql');
  assert.match(bulk, /CREATE TABLE IF NOT EXISTS public\.archive_access_log/);
  assert.match(bulk, /REVOKE ALL ON TABLE public\.archive_access_log FROM PUBLIC, anon, authenticated;/);
  assert.match(bulk, /'id', 'bulk_downloads'/);
  assert.match(bulk, /WHEN v_n >= 1000 THEN 'fail' WHEN v_n >= 200 THEN 'warn'/);
  for (const id of ['cron_failed', 'cron_silent', 'job_http_errors', 'archives_missing', 'index_status', 'db_size', 'upload_system_errors', 'staged_needs_attention', 'storage_size', 'edge_errors']) {
    assert.match(bulk, new RegExp(`'id', '${id}'`), `the redefined report keeps ${id}`);
  }
  assert.match(bulk, /GRANT EXECUTE ON FUNCTION public\.get_ops_health_report\(\) TO service_role;/);
  const storage = read('supabase/functions/_shared/archive_storage.ts');
  assert.match(storage, /export function archiveStorage\(supabaseAdmin: any, audit\?: ArchiveAudit\)/);
  assert.equal((storage.match(/await recordArchiveAccess\(supabaseAdmin, audit,/g) || []).length, 3, 'both signing paths log the links they issue');
  const audited = {
    'supabase/functions/corpus-upload/archive_links_handler.ts': /archiveStorage\(supabaseAdmin, \{ actor: caller\.userId, source: 'archive_links' \}\)\.createSignedUrls/,
    'supabase/functions/corpus-cli/training.ts': /archiveStorage\(admin, audit\)\.createSignedUrls/,
    'supabase/functions/corpus-upload/coding_task_review_routes.ts': /recordArchiveAccess\(supabaseAdmin, \{ actor: userId, source: 'task_package' \}, 1\)/,
  };
  for (const [f, re] of Object.entries(audited)) assert.match(read(f), re, `${f} logs who downloads`);
  for (const [f, n] of [['supabase/functions/corpus-api/index.ts', 2], ['supabase/functions/corpus-cli/index.ts', 1]]) {
    const src = read(f);
    assert.match(src, /const archiveAudit = \{ actor: keyRecord\.created_by as string, source: 'corpus-(api|cli)' \};/);
    const signing = [...src.matchAll(/archiveStorage\(supabaseAdmin(, archiveAudit)?\)\s*\.createSignedUrls?\(/g)];
    assert.equal(signing.length, n, `${f} signing sites`);
    assert.equal(signing.every((m) => m[1]), true, `${f}: every link it signs for a caller is logged`);
  }

  const mfaSql = migration('20261218018000_admin_requires_mfa.sql');
  assert.match(mfaSql, /CREATE OR REPLACE FUNCTION private\.is_current_user_admin\(\)/);
  assert.match(mfaSql, /SELECT COALESCE\(\(SELECT auth\.jwt\(\) ->> 'aal'\), 'aal1'\) = 'aal2'\s+AND EXISTS/);
  const callerAuth = read('supabase/functions/corpus-upload/caller_auth.ts');
  assert.match(callerAuth, /if \(sessionAssuranceLevel\(token\) !== 'aal2'\) \{\s+return jsonResponse\(\{ code: 'mfa_required'/, 'nobody, and no admin, gets in with the password alone');
  assert.ok(callerAuth.indexOf("!== 'aal2'") < callerAuth.indexOf("authMethod: 'jwt'"));
  const aalOut = path.join(tempRoot, 'sessionAal.mjs');
  await esbuild({ entryPoints: [path.resolve('supabase/functions/_shared/session_aal.ts')], outfile: aalOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const { sessionAssuranceLevel } = await import(pathToFileURL(aalOut).href);
  const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
  assert.equal(sessionAssuranceLevel(jwt({ sub: 'u', aal: 'aal2' })), 'aal2');
  assert.equal(sessionAssuranceLevel(jwt({ sub: 'u', aal: 'aal1', name: 'é?>' })), 'aal1');
  assert.equal(sessionAssuranceLevel(jwt({ sub: 'u' })), 'aal1', 'a token without aal is not two-step');
  assert.equal(sessionAssuranceLevel('garbage'), 'aal1');

  const mfaOut = path.join(tempRoot, 'mfaModel.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/mfa/mfa.model.ts')], outfile: mfaOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const mfa = await import(pathToFileURL(mfaOut).href);
  const st = (currentLevel, nextLevel, factorId = null) => ({ currentLevel, nextLevel, factorId });
  assert.equal(mfa.decideMfaGate(st('aal1', 'aal2', 'f')), 'challenge', 'anyone with an authenticator enters a code');
  assert.equal(mfa.decideMfaGate(st('aal1', 'aal2', 'f'), true), 'challenge', 'a password reset needs the code too: Supabase refuses a new password without it');
  assert.equal(mfa.decideMfaGate(st('aal2', 'aal2', 'f')), 'none', 'a verified session is not asked again');
  assert.equal(mfa.decideMfaGate(st('aal1', 'aal1')), 'setup', 'every member without an authenticator sets one up');
  assert.equal(mfa.decideMfaGate(st('aal1', 'aal1'), true), 'none', 'setup waits until the password reset is done');
  assert.equal(mfa.normalizeTotpCode(' 123 456 7'), '123456');
  assert.equal(mfa.groupSecret('JBSWY3DPEHPK3PXP'), 'JBSW Y3DP EHPK 3PXP');
  assert.equal(mfa.manualKey('zqph xkqd BH6O '), 'ZQPHXKQDBH6O', 'the copied key has no spaces');
  assert.equal(mfa.describeMfaError(new TypeError('Failed to fetch')), 'No connection to the server.');
  assert.match(read('src/features/mfa/mfa.constants.ts'), /Time based/);
  const app = read('src/App.tsx');
  assert.match(app, /useMfaGate\(user\?\.id \?\? null, isPasswordRecovery, !isResolvingProfile\)/);
  assert.match(app, /if \(mfa\.failed\) \{\s+return <MfaRetry/, 'an unread state keeps the workspace closed');
  assert.match(app, /if \(mfa\.gate !== 'none'\) \{\s+return <Page\.MfaGateScreen/);

  // Passkeys and recovery codes (docs/decisions/0020).
  assert.equal(mfa.formatRecoveryCode(' A1B2C3D4 e5f6A7B8zz'), 'a1b2c3d4-e5f6a7b8');
  assert.equal(mfa.isCompleteRecoveryCode('a1b2c3d4-e5f6a7b'), false);
  assert.match(mfa.recoveryCodesFile(['a1b2c3d4-e5f6a7b8'], null), /^a1b2c3d4-e5f6a7b8$/m);
  assert.equal(mfa.deviceName('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36'), 'Chrome on Android');
  const bundleEdge = async (name) => {
    const out = path.join(tempRoot, `${name}.mjs`);
    await esbuild({ entryPoints: [path.resolve(`supabase/functions/account-verify/${name}.ts`)], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return import(pathToFileURL(out).href);
  };
  const { totpCode } = await bundleEdge('totp');
  assert.equal(await totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000), '287082', 'RFC 6238 test vector');
  assert.equal(await totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1_111_111_109_000), '081804', 'RFC 6238 test vector');
  const rc = await bundleEdge('recovery_codes');
  const fresh = rc.newRecoveryCodes();
  assert.equal(new Set(fresh).size, 10);
  assert.ok(fresh.every((c) => rc.normalizeRecoveryCode(c.toUpperCase().replace('-', ' ')) === c));
  assert.equal(rc.normalizeRecoveryCode("a1b2c3d4-e5f6a7b8' or 1=1"), null);
  const verifyFn = read('supabase/functions/account-verify/index.ts');
  const guard = verifyFn.indexOf('if (!c.verified) throw');
  assert.ok(guard > 0);
  const open = [...verifyFn.matchAll(/if \(action === '(\w+)'\)/g)].filter((m) => m.index < guard).map((m) => m[1]);
  assert.deepEqual(open, ['passkey_login_options', 'passkey_login', 'recovery_login', 'account_recovery', 'account_recovery_mail', 'account_recovery_start', 'account_recovery_finish', 'account_recovery_stop'], 'a password alone reaches only the sign-in actions');
  assert.equal((read('supabase/functions/account-verify/passkeys.ts').match(/requireUserVerification: true/g) || []).length, 2);
  const serverName = /SERVER_FACTOR_NAME = '([^']+)'/;
  assert.equal(read('supabase/functions/account-verify/server_factor.ts').match(serverName)[1], read('src/features/mfa/mfa.constants.ts').match(serverName)[1]);
  assert.match(migration('20261222080000_member_verification.sql'), /REVOKE ALL ON TABLE public\.%I FROM PUBLIC, anon, authenticated/);

  // Account recovery (docs/decisions/0021): mail code, wait, mail code.
  const recSql = migration('20261222090000_account_recovery.sql');
  assert.match(recSql, /IF v_row\.ready_at > now\(\) THEN RETURN 'not_ready'/);
  assert.match(recSql, /interval '24 hours'[\s\S]+interval '72 hours'/);
  assert.match(recSql, /REVOKE ALL ON FUNCTION public\.' \|\| f \|\| ' FROM PUBLIC, anon, authenticated'/);
  const recTs = read('supabase/functions/account-verify/account_recovery.ts');
  for (const [fn, rpc] of [['startRecovery', 'start_account_recovery'], ['finishRecovery', 'finish_account_recovery']]) {
    const body = recTs.slice(recTs.indexOf(`function ${fn}`));
    assert.ok(body.indexOf('await checkMailCode(c, code)') > 0 && body.indexOf('await checkMailCode(c, code)') < body.indexOf(rpc), `${fn} checks the emailed code first`);
  }
  const mailTs = read('supabase/functions/account-verify/mail_code.ts');
  assert.ok(mailTs.indexOf("'claim_recovery_try'") > 0 && mailTs.indexOf("'claim_recovery_try'") < mailTs.indexOf("auth('/verify'"), 'a try is counted before the code is checked');

  // The site's public name; "Corpus Generator" is only the tool inside Training.
  for (const f of ['index.html', 'public/manifest.webmanifest', 'public/prompt-sw.js', 'src/components/AuthScreen.tsx', 'scripts/lib/auth-email-templates.mjs']) {
    assert.doesNotMatch(read(f), /corpus (generator|workspace)/i, `${f} says Craftly Workspace`);
  }

  // Captcha (Cloudflare Turnstile): every sign-in, sign-up and reset request carries a token.
  const ctx = read('src/context/AuthContext.tsx');
  assert.match(ctx, /signInWithPassword\(\{ email, password, \.\.\.\(captchaToken \? \{ options: \{ captchaToken \} \} : \{\}\) \}\)/);
  assert.match(ctx, /invoke\('account-signup', \{\s+body: \{[^}]+captcha_token: captchaToken/);
  assert.match(ctx, /resetPasswordForEmail\(email\.trim\(\), \{ redirectTo, \.\.\.\(captchaToken \? \{ captchaToken \} : \{\}\) \}\)/);
  const authCtl = read('src/features/auth/auth.controller.ts');
  assert.match(authCtl, /if \(!captchaToken\) \{\s+setErrorMessage\(CAPTCHA_REQUIRED_MESSAGE\);/);
  assert.equal((authCtl.match(/renewCaptcha\(\);/g) || []).length, 2, 'a used token is replaced after every attempt');
  assert.match(read('src/features/auth/captcha.constants.ts'), /'0x4AAAAAAG1pNbu6br5HwqYn'/);
  assert.match(read('src/components/AuthScreen.tsx'), /\{!isUpdatePassword && <TurnstileWidget onToken=\{setCaptchaToken\} resetSignal=\{captchaResetSignal\} \/>\}/);

  const out = path.join(tempRoot, 'cliModel.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/cli/cli.model.ts')], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const m = await import(pathToFileURL(out).href);
  const now = Date.parse('2026-12-18T00:00:00Z');
  const day = 86_400_000;
  const iso = (ms) => new Date(ms).toISOString();
  assert.equal(m.isKeyExpired({ expires_at: iso(now - 1) }, now), true);
  assert.equal(m.isKeyExpired({ expires_at: iso(now + day) }, now), false);
  assert.equal(m.isKeyExpired({ expires_at: null }, now), false);
  assert.equal(m.describeExpiry(iso(now + 5 * day), now), 'Expires in 5 days');
  assert.equal(m.describeExpiry(iso(now + day), now), 'Expires tomorrow');
  assert.match(m.describeExpiry(iso(now + 90 * day), now), /^Expires [A-Z]/);
  assert.match(m.describeExpiry(iso(now - day), now), /^Expired /);
  assert.equal(m.describeExpiry(null, now), null);
  const keys = [
    { is_active: true, expires_at: iso(now + day) },
    { is_active: true, expires_at: iso(now - day) },
    { is_active: false, expires_at: iso(now + day) },
  ];
  assert.equal(m.activeKeyCount(keys, now), 1, 'expired and revoked keys are not active');
}
