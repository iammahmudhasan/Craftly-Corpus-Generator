/** Nothing with the password alone (docs/decisions/0072). Run from verify-corpus-sync; the SQL runs in scripts/local-staging/second-step.sql. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(p, 'utf8');
const token = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;

export async function runSecondStepChecks(tempRoot) {
  const bundle = async (file) => {
    const outfile = path.join(tempRoot, `second_${path.basename(file, '.ts')}.mjs`);
    await build({ entryPoints: [path.resolve(file)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', define: { 'import.meta.env': '{}' } });
    return import(pathToFileURL(outfile).href);
  };

  const sql = read('supabase/migrations/20270101090000_second_step_everywhere.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql has the migration');
  assert.match(sql, /ALTER ROLE authenticator SET pgrst\.db_pre_request = 'public\.check_session';\s+NOTIFY pgrst, 'reload config';/);
  assert.ok(sql.indexOf('FUNCTION public.check_session()') < sql.indexOf('ALTER ROLE authenticator SET'), 'the function is there before every request needs it');
  assert.equal(sql.match(/AS RESTRICTIVE FOR ALL TO authenticated/g).length, 2, 'files and the live line');

  // The page reads the level from the token and asks for nothing before it.
  const auth = await bundle('src/features/auth/auth.model.ts');
  assert.equal(auth.secondStepDone({ access_token: token({ aal: 'aal2' }) }), true);
  for (const not of [null, undefined, { access_token: token({ aal: 'aal1' }) }, { access_token: token({}) }, { access_token: 'garbage' }]) assert.equal(auth.secondStepDone(not), false);
  const context = read('src/context/AuthContext.tsx');
  assert.match(context, /const fetchProfileSafely = async \(currentUser: User\) => \{\s+if \(!verifiedRef\.current\) return;/);
  assert.match(context, /!isSameUser \|\| !verifiedBefore \|\| !profileRef\.current/, 'the profile is read once the code is in');
  assert.match(read('src/features/workspace/workspace.controller.ts'), /const open = verified && !isPasswordRecovery;[\s\S]*if \(!user \|\| !open \|\| isResolvingProfile\) return;/);

  // A session that was ended elsewhere is left here too, but only that one.
  const end = await bundle('src/lib/sessionEnd.ts');
  const ended = [];
  const answer = (status, body) => async () => new Response(body, { status });
  const ask = async (run, sid) => end.watchSessionEnd(run, (id) => ended.push(id))('https://x/rest/v1/a', { headers: { Authorization: `Bearer ${token({ session_id: sid })}` } });
  const gone = await ask(answer(401, '{"code":"PT401"}'), 's1');
  assert.deepEqual(ended, ['s1']);
  assert.equal((await gone.json()).code, 'PT401', 'the answer can still be read');
  await ask(answer(401, '{"code":"PGRST301"}'), 's1');
  await ask(answer(401, 'not json'), 's1');
  await ask(answer(403, '{"code":"PT403"}'), 's1');
  await ask(answer(200, '[]'), 's1');
  assert.equal(ended.length, 1, 'no other refusal signs anybody out');
  assert.equal(end.isSession(token({ session_id: 's1' }), 's1'), true);
  assert.equal(end.isSession(token({ session_id: 's2' }), 's1'), false, 'a late answer does not end a new sign-in');
  assert.equal(end.isSession(undefined, null), false);
  assert.match(auth.signedOutNotice({ role: 'admin' }), /every 7 days/);
  // The server refuses it with the password alone, and a refused answer would hide a new Code of Conduct until the next load.
  assert.match(fs.readFileSync('src/features/conduct/conduct.controller.ts', 'utf8'), /userId && verified \? fetchMyConduct\(\)/);
  assert.doesNotMatch(auth.signedOutNotice(null), /7 days/);
}
