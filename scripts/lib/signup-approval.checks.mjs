/**
 * Checks for admin approval of new sign-ups: a self-service sign-up is held at
 * the auth level (banned_until far in the future, so no session at all) and gets
 * no profile until an admin approves it; only admins list and decide requests;
 * admin devices get a push without names; the sign-in screen explains a held
 * account; the Chairman and the CEOs decide on the People page. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const MIGRATION = 'supabase/migrations/20261219060000_signup_approval.sql';
const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');
const fnBody = (sql, name) => {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`);
  assert.ok(start >= 0, `${name} is defined`);
  return sql.slice(start, sql.indexOf('$$;', sql.indexOf('AS $$', start)) + 3);
};

export async function runSignupApprovalChecks(tempRoot) {
  const sql = read(MIGRATION);
  assert.match(sql, /^SET lock_timeout = '3s';$/m);

  // Held at the auth level, before the row exists; admin-made (confirmed) accounts are not held.
  assert.match(sql, /CREATE TRIGGER on_auth_user_hold_signup\s+BEFORE INSERT ON auth\.users/);
  const hold = fnBody(sql, 'public.hold_new_signup');
  assert.match(hold, /IF NEW\.email_confirmed_at IS NULL/);
  assert.match(hold, /NEW\.banned_until := TIMESTAMPTZ '2999-01-01 00:00:00\+00';/);
  assert.doesNotMatch(sql, /'infinity'/, 'Supabase Auth parses banned_until as a time');
  assert.match(fnBody(sql, 'public.record_signup_request'), /EXCEPTION WHEN OTHERS THEN\s+NULL;/, 'recording a request never blocks a sign-up');

  // No profile while held; approval creates it.
  const hnu = fnBody(sql, 'public.handle_new_user');
  assert.match(hnu, /IF NEW\.banned_until IS NOT NULL AND NEW\.banned_until > now\(\) THEN\s+RETURN NEW;/);
  const decide = fnBody(sql, 'public.decide_signup_request');
  assert.match(decide, /PERFORM private\.create_contributor_profile/);
  assert.match(decide, /SET banned_until = NULL,\s+email_confirmed_at = COALESCE\(u\.email_confirmed_at, now\(\)\)/);

  // Admins only; the table has no policies, so only these functions read it.
  for (const name of ['public.list_signup_requests', 'public.decide_signup_request']) {
    assert.match(fnBody(sql, name), /IF NOT \(SELECT private\.is_current_user_admin\(\)\) THEN/, `${name} is admin-only`);
  }
  assert.match(sql, /ALTER TABLE public\.signup_requests ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /REVOKE ALL ON public\.signup_requests FROM PUBLIC, anon, authenticated;/);
  assert.doesNotMatch(sql, /CREATE POLICY[^;]*signup_requests/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.claim_signup_notices\(\) TO service_role;/);
  assert.doesNotMatch(sql, /claim_signup_notices\(\) TO authenticated/);
  assert.doesNotMatch(sql, /\bDELETE FROM [\w.]+\s*;/, 'safeupdate: every DELETE has a WHERE');

  // Push to admin devices, behind the dispatch secret, without names.
  assert.match(sql, /'signup-approval-notice',\s+'2-59\/5 \* \* \* \*'/);
  const push = read('supabase/functions/prompt-push/index.ts');
  assert.match(push, /action === 'review_report' \|\| action === 'signup_notice' \|\| action === 'chat_notice' \|\| action === 'call_notice' \|\| action === 'meeting_notice'\) && req\.method === 'POST'\) \{\s+const secret = req\.headers\.get\('x-dispatch-secret'\)/);
  const notice = read('supabase/functions/prompt-push/signup_notice.ts');
  assert.match(notice, /rpc\('list_ops_alert_user_ids'\)/, 'only admin devices are told');
  assert.doesNotMatch(notice, /full_name|email/, 'the push carries no names or addresses');

  // The sign-in screen explains a held account; the admin tab exists.
  const outfile = path.join(tempRoot, 'signups-model.mjs');
  await build({ entryPoints: [path.resolve('src/features/signups/signups.model.ts')], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const { isPendingApprovalError } = await import(pathToFileURL(outfile).href);
  assert.equal(isPendingApprovalError({ code: 'user_banned', message: 'User is banned' }), true);
  assert.equal(isPendingApprovalError({ message: 'User is banned' }), true);
  assert.equal(isPendingApprovalError({ message: 'Invalid login credentials' }), false);
  assert.match(read('src/components/AuthScreen.tsx'), /if \(isPendingApprovalError\(err\)\) return SIGNUP_PENDING_MESSAGE;/);
  assert.match(read('src/features/auth/auth.controller.ts'), /setSuccessMessage\(SIGNUP_CREATED_MESSAGE\)/);
  // Sign-up without an email (docs/decisions/0022).
  assert.doesNotMatch(read('src/context/AuthContext.tsx'), /auth\.signUp\(/, 'sign-up never waits for an email');
  const signupFn = read('supabase/functions/account-signup/index.ts');
  assert.match(signupFn, /email_confirm: false/, 'the account stays held');
  assert.ok(signupFn.indexOf('await captchaPassed(') < signupFn.indexOf('createUser('), 'captcha first');
  const vOut = path.join(tempRoot, 'signup-validate.mjs');
  await build({ entryPoints: [path.resolve('supabase/functions/account-signup/validate.ts')], outfile: vOut, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const { readSignup } = await import(pathToFileURL(vOut).href);
  const good = { email: ' A@Example.com ', password: 'x'.repeat(12), full_name: ' Rahim  Uddin ' };
  assert.deepEqual(readSignup(good), { email: 'a@example.com', password: 'x'.repeat(12), fullName: 'Rahim Uddin' });
  for (const wrong of [{ email: 'a@b' }, { password: 'x'.repeat(11) }, { password: 'x'.repeat(73) }, { full_name: ' ' }]) assert.equal(typeof readSignup({ ...good, ...wrong }), 'string');
  assert.match(readSignup({ ...good, email: 'rahim@craftly.internal' }), /real email address/);
  assert.match(read('src/components/AuthScreen.tsx'), /placeholder="yourname@gmail\.com"/);
  // One account per mailbox, asked by the function and enforced by the database.
  const once = read('supabase/migrations/20261222200000_one_signup_per_email.sql');
  assert.match(fnBody(once, 'public.hold_new_signup'), /pg_advisory_xact_lock[\s\S]*private\.email_key\(NEW\.email\)[\s\S]*banned_until := /);
  assert.match(once, /GRANT EXECUTE ON FUNCTION public\.signup_email_taken\(TEXT\) TO service_role;/);
  assert.ok(signupFn.indexOf('await captchaPassed(') < signupFn.indexOf("rpc('claim_signup_email'"), 'nobody tests addresses without the captcha');
  const bulk = fnBody(read('supabase/migrations/20261222100000_signup_without_email.sql'), 'public.decide_signup_requests');
  assert.match(bulk, /private\.is_current_user_admin\(\)/);
  assert.match(bulk, /r\.status = 'pending'/);
  // New people are on People, reached from Home and from the notice; current within moments (docs/decisions/0027).
  const now = read('supabase/migrations/20261222180000_new_people.sql');
  assert.match(now, /GRANT SELECT \(user_id, status, requested_at\) ON public\.signup_requests TO authenticated;/, 'no names or emails over the live connection');
  assert.match(now, /FOR SELECT TO authenticated USING \(\(SELECT private\.is_current_user_admin\(\)\)\)/);
  assert.match(now, /AFTER INSERT ON public\.signup_requests/);
  assert.match(now, /'signup-approval-notice',\s+'\* \* \* \* \*'/);
  assert.match(fnBody(now, 'public.signup_waiting'), /private\.is_current_user_admin\(\)/);
  assert.match(notice, /url: '\/#people'/, 'the notice opens the requests');
  assert.match(read('src/App.tsx'), /useWaitingSignups\(isAdmin \? insideId : null\)/);
  assert.match(read('src/features/people/components/NewPeoplePane.tsx'), /<SignupRequestsPanel/);
  assert.match(read('src/features/people/components/PeopleSection.tsx'), /usePeople\(canManage, 'waiting'\)/, 'earlier contributors without a position are listed too');
  assert.doesNotMatch(read('src/features/review/components/ReviewSection.tsx'), /signups|SignupRequestsPanel/i);
  assert.match(read('supabase/schema.sql'), /CREATE TRIGGER on_auth_user_hold_signup/, 'schema.sql records the hold');
}
