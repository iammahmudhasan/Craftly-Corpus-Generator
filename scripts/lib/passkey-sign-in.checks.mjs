/** Signing in with the passkey alone (docs/decisions/0076); the database part is scripts/local-staging/passkey-sign-in.sql. Run from verify-corpus-sync. */
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
/** Edge code names its packages for Deno; here they come from node_modules. */
const fromNpm = { name: 'npm', setup: (b) => b.onResolve({ filter: /^npm:@simplewebauthn\/server/ }, () => b.resolve('@simplewebauthn/server', { kind: 'import-statement', resolveDir: path.resolve('.') })) };
const bundle = async (entry, outfile) => {
  await build({ entryPoints: [path.resolve(entry)], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent', plugins: [fromNpm], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  return import(pathToFileURL(outfile).href);
};
const sha256 = (data) => createHash('sha256').update(data).digest();

const SITE = { origin: 'https://workspace.craftlyrobot.com', rpId: 'workspace.craftlyrobot.com' };
const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'nadia@example.com', factors: [{ id: 'f1', status: 'verified' }] };

const SESSION = '22222222-2222-4222-8222-222222222222';
const HALF = `h.${Buffer.from(JSON.stringify({ session_id: SESSION })).toString('base64url')}.s`;

async function challengeChecks(tempRoot) {
  const { newChallenge, challengeTime } = await bundle('supabase/functions/account-verify/signin_challenge.ts', path.join(tempRoot, 'signin_challenge.mjs'));
  const now = 1_800_000_000_000;
  const made = await newChallenge('secret', SITE.rpId, now);
  assert.equal(await challengeTime('secret', SITE.rpId, made, now + 5 * 60_000), now);
  assert.equal(await challengeTime('secret', SITE.rpId, made, now + 5 * 60_000 + 1), null, 'five minutes');
  assert.equal(await challengeTime('secret', SITE.rpId, made, now - 1), null);
  assert.equal(await challengeTime('secret', 'other.example', made, now), null, 'made for one site');
  assert.equal(await challengeTime('another', SITE.rpId, made, now), null);
  for (const at of [0, 16, 23, 24, 55]) {
    const bent = made.slice();
    bent[at] ^= 1;
    assert.equal(await challengeTime('secret', SITE.rpId, bent, now), null, `byte ${at} changed`);
  }
  assert.equal(await challengeTime('secret', SITE.rpId, made.slice(1), now), null);
  assert.notDeepEqual(await newChallenge('secret', SITE.rpId, now), made, 'never the same one');
}

/** A passkey in software: the same bytes a phone sends. */
function device() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x, y } = publicKey.export({ format: 'jwk' });
  const cose = Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), Buffer.from(x, 'base64url'), Buffer.from('225820', 'hex'), Buffer.from(y, 'base64url')]);
  const id = Buffer.from('credential-one').toString('base64url');
  return {
    row: { id: 'p1', user_id: USER.id, credential_id: id, public_key: cose.toString('base64url'), counter: 0, transports: ['internal'], rp_id: SITE.rpId },
    answer(challenge, { origin = SITE.origin, flags = 0x05, handle = USER.id } = {}) {
      const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }));
      const data = Buffer.concat([sha256(SITE.rpId), Buffer.from([flags, 0, 0, 0, 0])]);
      const signature = sign('sha256', Buffer.concat([data, sha256(client)]), privateKey);
      return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: client.toString('base64url'), authenticatorData: data.toString('base64url'), signature: signature.toString('base64url'), userHandle: Buffer.from(handle).toString('base64url') } };
    },
  };
}

async function signinChecks(tempRoot) {
  const before = { Deno: globalThis.Deno, fetch: globalThis.fetch };
  globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'anon' })[k] } };
  try {
    const { signinOptions, passkeySignin } = await bundle('supabase/functions/account-verify/passkey_signin.ts', path.join(tempRoot, 'passkey_signin.mjs'));
    const phone = device();
    let did;
    /** One try. `world` is what the database and Supabase Auth say. */
    const attempt = async (world = {}, how = {}, change = (a) => a) => {
      did = [];
      const w = { user: USER, row: phone.row, taken: true, factor: { factor_id: 'f1', secret: 'JBSWY3DPEHPK3PXP' }, code: 200, ...world };
      const table = (name) => {
        const q = { eq: (k, v) => ((name === 'member_passkeys' && w.row?.[k] !== v && (q.none = true)), q), select: () => q, maybeSingle: async () => ({ error: null, data: q.none ? null : name === 'member_passkeys' ? w.row : w.factor }) };
        return q;
      };
      const admin = {
        from: table,
        rpc: async (name, args) => (did.push([name, args]), name === 'name_session' ? { data: null, error: w.unnamed ? { message: 'no' } : null } : { data: w.taken, error: null }),
        auth: { admin: {
          getUserById: async () => ({ data: { user: w.user }, error: null }),
          generateLink: async (a) => (did.push(['link', a]), { data: { properties: { hashed_token: 'h' } }, error: null }),
          signOut: async (...a) => void did.push(['signOut', ...a]),
        } },
      };
      globalThis.fetch = async (url, init) => {
        const { pathname } = new URL(url);
        did.push([pathname, JSON.parse(init.body), init.headers]);
        if (pathname.endsWith('/verify') && pathname.includes('/factors/')) return Response.json(w.code === 200 ? { access_token: 'full', refresh_token: 'r2' } : { msg: 'no' }, { status: w.code });
        return Response.json(pathname.endsWith('/challenge') ? { id: 'c1' } : { access_token: HALF, refresh_token: 'r1' });
      };
      const { challenge } = await signinOptions(SITE);
      return passkeySignin(admin, { address: '203.0.113.7', patience: 0 }, SITE, change(phone.answer(challenge, how)), 'Firefox on a phone');
    };
    const refused = (code, text) => (err) => err.code === code && (!text || text.test(err.message));
    const opened = () => did.some(([what]) => what === 'link' || String(what).startsWith('/auth'));

    assert.deepEqual(await signinOptions(SITE).then((o) => [o.userVerification, o.allowCredentials, o.rpId]), ['required', undefined, SITE.rpId], 'it names no account');
    assert.deepEqual(await attempt(), { access_token: 'full', refresh_token: 'r2' });
    const verify = did.find(([what]) => what === '/auth/v1/verify');
    assert.deepEqual(verify[1], { type: 'magiclink', token_hash: 'h' });
    const named = did.find(([what]) => what === 'name_session')[1];
    assert.deepEqual([named.p_user, named.p_session, named.p_user_agent], [USER.id, SESSION, 'Firefox on a phone'], 'My Devices can name the session');
    assert.equal(verify[2]['User-Agent'], undefined, 'the gateway refuses a secret key from a browser');
    assert.ok(did.findIndex(([w]) => w === 'take_passkey_signin') < did.findIndex(([w]) => w === 'link'), 'used up before a session exists');

    await assert.rejects(attempt({}, { flags: 0x01 }), refused('passkey_refused'), 'a touch without fingerprint, face or PIN');
    assert.equal(opened(), false);
    await assert.rejects(attempt({}, { origin: 'https://workspace.craftlyrobot.com.evil.example' }), refused('passkey_refused'), 'an answer given to another site');
    await assert.rejects(attempt({}, {}, (a) => ({ ...a, response: { ...a.response, signature: device().answer('x').response.signature } })), refused('passkey_refused'), 'somebody else’s signature');
    await assert.rejects(attempt({}, { handle: 'another member' }), refused('passkey_refused'));
    await assert.rejects(attempt({ row: null }), refused('passkey_refused', /Sign in with your password/), 'a passkey that was removed');
    for (const broken of [undefined, {}, { id: 'x', response: { clientDataJSON: '%' } }]) await assert.rejects(attempt({}, {}, () => broken), refused('expired'));
    await assert.rejects(attempt({}, {}, () => phone.answer(Buffer.alloc(56).toString('base64url'))), refused('expired'), 'a question the server did not ask');
    await assert.rejects(attempt({ taken: false }), refused('expired', /used already/));
    assert.equal(opened(), false);
    await assert.rejects(attempt({ user: { ...USER, banned_until: '2999-01-01T00:00:00Z' } }), refused('user_banned'), 'waiting for approval, or closed');
    assert.equal(opened(), false);
    await assert.rejects(attempt({ factor: null }), refused('not_set_up'));
    assert.equal(opened(), false, 'refused before a session exists');
    assert.equal((await attempt({ unnamed: true })).access_token, 'full', 'a session without a name is still a session');
    await assert.rejects(attempt({ code: 500 }));
    assert.deepEqual(did.at(-1), ['signOut', HALF, 'local'], 'no half session stays behind');
  } finally {
    Object.assign(globalThis, before);
    if (!before.Deno) delete globalThis.Deno;
  }
}

/** Supabase Auth hears whose request it is, and a busy moment is waited out (docs/decisions/0081). */
async function authCallChecks(tempRoot) {
  const before = { Deno: globalThis.Deno, fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, now: Date.now, warn: console.warn };
  const env = { SUPABASE_URL: 'https://db', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' };
  globalThis.Deno = { env: { get: (k) => env[k] } };
  let [now, asked, waited, answers] = [1_800_000_000_000, [], [], []];
  Date.now = () => now;
  console.warn = () => {};
  globalThis.setTimeout = (fn, ms) => (waited.push(ms), fn(), 0);
  globalThis.fetch = async (_url, { headers, signal }) => {
    assert.ok(signal);
    asked.push([headers.apikey, headers['Sb-Forwarded-For'], headers.Authorization]);
    const [status, body] = answers.shift() ?? [200, { ok: true }];
    return Response.json(body, { status });
  };
  try {
    const { askAuth, sideOf } = await bundle('supabase/functions/account-verify/auth_calls.ts', path.join(tempRoot, 'auth_calls.mjs'));
    const run = async (side, given = []) => {
      [asked, waited, answers] = [[], [], given];
      return (await askAuth(side, '/verify', {}, 'token')).status;
    };
    const member = () => ({ address: '203.0.113.7', patience: 12_000 });
    assert.deepEqual(await sideOf(new Request('https://f', { headers: { 'cf-connecting-ip': '203.0.113.7' } })), member());
    const OWN = ['sb_secret_x', '203.0.113.7', 'Bearer token'];
    const OLD = ['anon', undefined, 'Bearer token'];
    assert.equal(await run(member()), 200);
    assert.deepEqual(asked, [OWN]);
    assert.equal(await run({ address: null, patience: 0 }), 200);
    assert.deepEqual(asked, [OLD], 'without an address as before');

    const busy = [429, { error_code: 'over_request_rate_limit' }];
    assert.equal(await run(member(), [busy, busy]), 200);
    assert.ok(waited.length === 2 && waited[0] >= 1500 && waited[0] <= 2000 && waited[1] >= 3000 && waited[1] <= 4000, `${waited}`);
    const side = member();
    assert.equal(await run(side, Array(9).fill(busy)), 429, 'it gives up');
    assert.ok(waited.reduce((a, b) => a + b, 0) <= 12_000);
    assert.equal(await run(side, [busy]), 429);
    assert.deepEqual(waited, [], 'all calls of one request share its patience');

    assert.equal(await run(member(), [[429, { error_code: 'over_email_send_rate_limit' }]]), 429);
    assert.deepEqual(waited, [], 'the emails of an hour do not come back by waiting');

    assert.equal(await run(member(), [[403, { error_code: 'otp_expired' }]]), 403);
    assert.equal(asked.length, 1, 'a refusal of Auth itself is the answer; a link works once');
    assert.equal(await run(member(), [[401, { message: 'Unregistered API key' }]]), 200, 'a refused key never locks anybody out');
    assert.deepEqual(asked, [OWN, OLD]);
    await run(member());
    assert.deepEqual(asked, [OLD], 'and is left alone for ten minutes');
    now += 10 * 60_000;
    await run(member());
    assert.deepEqual(asked, [OWN]);
    for (const keys of ['', 'broken', '[]', 'null', '{"default":"legacy"}']) {
      env.SUPABASE_SECRET_KEYS = keys;
      await run(member());
      assert.deepEqual(asked, [OLD], keys);
    }
  } finally {
    Object.assign(globalThis, { fetch: before.fetch, setTimeout: before.setTimeout, Deno: before.Deno });
    if (!before.Deno) delete globalThis.Deno;
    Date.now = before.now;
    console.warn = before.warn;
  }
  for (const f of fs.readdirSync('supabase/functions/account-verify')) if (f !== 'auth_calls.ts') assert.ok(!read(`supabase/functions/account-verify/${f}`).includes('/auth/v1'), `${f} asks Supabase Auth past auth_calls.ts`);
  assert.ok(read('supabase/schema.sql').includes(read('supabase/migrations/20270103100000_name_session.sql').trim()), 'schema.sql holds the migration');
}

async function pageChecks(tempRoot) {
  const { keptPasskey, keepPasskey, forgetPasskey } = await bundle('src/lib/keptPasskey.ts', path.join(tempRoot, 'keptPasskey.mjs'));
  const store = () => {
    const has = new Map();
    return { getItem: (k) => has.get(k) ?? null, setItem: (k, v) => void has.set(k, String(v)), removeItem: (k) => void has.delete(k) };
  };
  const before = globalThis.window;
  globalThis.window = { localStorage: store(), sessionStorage: store() };
  try {
    assert.equal(keptPasskey(), null);
    keepPasskey({ id: 'a', name: 'Nadia' });
    assert.deepEqual(keptPasskey(), { id: 'a', name: 'Nadia' });
    forgetPasskey();
    assert.equal(keptPasskey(), null);
    window.sessionStorage.setItem('craftly.shared', '1');
    keepPasskey({ id: 'a', name: 'Nadia' });
    assert.equal(keptPasskey(), null, 'a shared computer shows nobody’s name');
    window.localStorage.setItem('craftly.passkey', '{"id":1}');
    assert.equal(keptPasskey(), null);
  } finally {
    globalThis.window = before;
  }
  const { isGateLoading } = await bundle('src/features/mfa/mfa.model.ts', path.join(tempRoot, 'mfaGateModel.mjs'));
  assert.equal(isGateLoading({ answered: true, gate: 'setup', profileReady: false }), false, 'the recovery codes are not covered while the profile loads');
  assert.equal(isGateLoading({ answered: true, gate: 'none', profileReady: false }), true);
  assert.equal(isGateLoading({ answered: false, gate: 'none', profileReady: true }), true);
  const controller = read('src/features/mfa/verification.controller.ts');
  assert.ok(controller.includes('setShared(shared);\n        return signInWithPasskeyOnly(null);'), 'the choice of a shared computer comes first');
}

export async function runPasskeySignInChecks(tempRoot) {
  await challengeChecks(tempRoot);
  await signinChecks(tempRoot);
  await authCallChecks(tempRoot);
  await pageChecks(tempRoot);
  const router = read('supabase/functions/account-verify/index.ts');
  const handle = router.slice(router.indexOf('async function handle('));
  const open = [...handle.slice(0, handle.indexOf('await resolveCaller(req, ')).matchAll(/action === '(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(open, ['passkey_signin_options', 'passkey_signin'], 'nothing else answers somebody who is not signed in');
  assert.match(read('supabase/functions/account-verify/passkeys.ts'), /residentKey: 'required', userVerification: 'required'/, 'a new passkey can be found without an email');
  assert.ok(read('supabase/schema.sql').includes(read('supabase/migrations/20270101120000_passkey_sign_in.sql').trim()), 'schema.sql holds the migration');
  assert.match(read('.github/workflows/ci.yml'), /scripts\/local-staging\/passkey-sign-in\.sql/);
  console.log('PASS: Signing in with a passkey (ADR 0076)');
}
