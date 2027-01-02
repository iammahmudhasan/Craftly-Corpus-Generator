/**
 * Claude, ChatGPT and other assistants in the workspace (docs/decisions/0086). Run from verify-corpus-sync; what the
 * database decides is checked in scripts/local-staging/connected-apps.sql. The function runs here whole, with the
 * official client in front of it and a small stand-in for the database behind it.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
const SITE = 'https://site.test';
const MIGRATION = 'supabase/migrations/20270103150000_connected_apps.sql';
/** The edge function names its packages with their version; here they are the ones of package-lock.json. */
const fromNpm = { name: 'npm', setup: (b) => b.onResolve({ filter: /^npm:/ }, (a) => b.resolve(a.path.replace(/^npm:/, '').replace(/@[\d.]+$/, ''), { kind: 'import-statement', resolveDir: path.resolve('.') })) };

async function load(tempRoot, file, name) {
  const outfile = path.join(tempRoot, `${name}.mjs`);
  await build({ entryPoints: [path.resolve(file)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', plugins: [fromNpm] });
  return import(pathToFileURL(outfile).href);
}

/** Answers as the functions of the migration do, for one member who says yes to everything. */
function standIn() {
  const db = { clients: new Map(), codes: new Map(), tokens: new Map(), calls: [], answer: { result: { fine: true } }, errors: [], down: false, silent: false };
  const give = (a, scopes) => {
    const expires = Math.floor(Date.now() / 1000) + 3600;
    db.tokens.set(a.p_access, { kind: 'access', client: a.p_client, scopes, expires });
    db.tokens.set(a.p_refresh, { kind: 'refresh', client: a.p_client, scopes });
    return { scope: scopes.join(' '), expires_in: 3600 };
  };
  const rpc = {
    app_client_age: (a) => db.clients.get(a.p_client)?.age ?? null,
    app_client_save: (a) => void db.clients.set(a.p_client, { age: 0, name: a.p_name, redirects: a.p_redirects, byDocument: a.p_by_document }),
    app_take_code: (a) => {
      const code = db.codes.get(a.p_code);
      db.codes.delete(a.p_code);
      return code && code.client === a.p_client && code.redirect === a.p_redirect && code.challenge === a.p_challenge ? give(a, code.scopes) : null;
    },
    app_renew: (a) => {
      const old = db.tokens.get(a.p_token);
      db.tokens.delete(a.p_token);
      return old?.kind === 'refresh' && old.client === a.p_client ? give(a, old.scopes) : null;
    },
    app_let_go: (a) => void db.tokens.delete(a.p_token),
    app_session: (a) => {
      const t = db.tokens.get(a.p_token);
      return t?.kind === 'access' ? { client: t.client, scopes: t.scopes, expires_at: t.expires } : null;
    },
    app_tool: (a) => {
      db.calls.push(a);
      return db.answer;
    },
  };
  db.fetch = async (url, init) => {
    const { pathname } = new URL(url);
    if (db.down || (db.silent && pathname.endsWith('/app_tool'))) return new Response('{"message":"gone"}', { status: 500 });
    if (pathname === '/rest/v1/edge_error_events') return void db.errors.push(JSON.parse(init.body)) ?? new Response(null, { status: 201 });
    const fn = rpc[pathname.replace('/rest/v1/rpc/', '')];
    assert.ok(fn, `unknown question: ${pathname}`);
    const args = JSON.parse(init.body);
    for (const [name, value] of Object.entries(args)) if (['p_token', 'p_code', 'p_access', 'p_refresh'].includes(name)) assert.match(value, /^[0-9a-f]{64}$/, `${name} goes to the database as a hash`);
    const out = fn(args);
    return out === undefined ? new Response(null, { status: 204 }) : Response.json(out);
  };
  return db;
}

const hash = (text) => createHash('sha256').update(text).digest('hex');

async function checkFunction(tempRoot) {
  const env = { SUPABASE_URL: 'https://x.test', SUPABASE_SERVICE_ROLE_KEY: 'service', CRAFTLY_SITE_URL: SITE };
  const before = { deno: globalThis.Deno, fetch: globalThis.fetch, error: console.error, warn: console.warn };
  const db = standIn();
  const said = [];
  globalThis.Deno = { env: { get: (k) => env[k] } };
  globalThis.fetch = db.fetch;
  console.error = console.warn = (...a) => void said.push(a.join(' '));
  try {
    const { route } = await load(tempRoot, 'supabase/functions/mcp/router.ts', 'mcp_router');
    /** As the website passes a request on. */
    const site = (url, init) => {
      const u = new URL(url instanceof Request ? url.url : url);
      assert.equal(u.origin, SITE);
      const headers = new Headers(init?.headers);
      return route(new Request(`http://inside/mcp${u.pathname.replace(/^\/mcp$/, '')}${u.search}`, { ...init, headers }));
    };
    const post = (where, body, headers = {}) => site(`${SITE}${where}`, { method: 'POST', body, headers });
    const form = (o) => new URLSearchParams(o);

    // 1. Without a token an app learns where to ask, and every address it is told is one of ours.
    const first = await post('/mcp', '{}');
    assert.equal(first.status, 401);
    const pointer = /resource_metadata="([^"]+)"/.exec(first.headers.get('www-authenticate'))[1];
    const resource = await (await site(pointer)).json();
    assert.deepEqual([resource.resource, resource.authorization_servers], [`${SITE}/mcp`, [SITE]]);
    const server = await (await site(`${SITE}/.well-known/oauth-authorization-server`)).json();
    assert.equal(server.issuer, SITE);
    assert.deepEqual([server.code_challenge_methods_supported, server.token_endpoint_auth_methods_supported], [['S256'], ['none']]);
    for (const [name, address] of Object.entries(server)) if (name.endsWith('_endpoint')) assert.ok((await site(address, { method: 'PUT', body: 'x' })).status === 405, name);
    assert.equal((await site(`${SITE}/oauth/nothing`)).status, 404);
    assert.equal((await post('/mcp', '{}', { authorization: 'Bearer cwa_notatokenatall0000000' })).status, 401);
    assert.match((await post('/mcp', '{}', { authorization: 'Bearer cwa_notatokenatall0000000' })).headers.get('www-authenticate'), /error="invalid_token"/);

    // 2. The official client, from nothing to a tool and a new token.
    const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client');
    const p = { redirectUrl: 'http://localhost:4321/callback', clientMetadata: { client_name: 'Test <b>App</b>', redirect_uris: ['http://localhost:4321/callback', 'https://evil.test/cb'] }, state: () => 's', clientInformation: () => p.info, saveClientInformation: (i) => (p.info = i), tokens: () => p.t, saveTokens: (t) => (p.t = t), redirectToAuthorization: (u) => (p.url = u), saveCodeVerifier: (v) => (p.v = v), codeVerifier: () => p.v, saveDiscoveryState: (d) => (p.d = d), discoveryState: () => p.d };
    const transport = () => new StreamableHTTPClientTransport(new URL(`${SITE}/mcp`), { authProvider: p, fetch: site });
    const waiting = transport();
    await assert.rejects(new Client({ name: 't', version: '1' }).connect(waiting));
    assert.match(p.info.client_id, /^cwr_[0-9a-f]{40}$/);
    assert.deepEqual(db.clients.get(p.info.client_id), { age: 0, name: 'Test bAppb', redirects: ['http://localhost/callback'], byDocument: false }, 'no tags in the name, no strange address, no port');
    const page = (await site(p.url, { redirect: 'manual' })).headers.get('location');
    assert.ok(page.startsWith(`${SITE}/connect?`), 'the member decides on a page of the website');
    const q = new URL(page).searchParams;
    assert.equal(q.get('code_challenge'), createHash('sha256').update(p.v).digest('base64url'));
    const yes = (scopes) => db.codes.set(hash('cwc_code'), { client: q.get('client_id'), redirect: q.get('redirect_uri'), challenge: q.get('code_challenge'), scopes });
    yes(['workspace:read']);
    await waiting.finishAuth(new URLSearchParams({ code: 'cwc_code', state: 's', iss: SITE }));
    const connect = async (options) => {
      const client = new Client({ name: 't', version: '1' }, options);
      await client.connect(transport());
      return client;
    };
    const reader = await connect();
    const seen = (await reader.listTools()).tools;
    assert.ok(seen.length >= 5 && seen.every((t) => t.annotations.readOnlyHint === true), 'only what was allowed is offered');
    assert.match(reader.getInstructions(), /do not do it, tell the member/);

    const old = p.t;
    db.tokens.delete(hash(old.access_token)); // an hour later
    assert.deepEqual((await reader.callTool({ name: 'get_my_day', arguments: {} })).content, [{ type: 'text', text: '{"fine":true}' }]);
    assert.ok(p.t.access_token !== old.access_token && p.t.refresh_token !== old.refresh_token, 'the client gets new tokens by itself');

    // 3. All tools, in both kinds of the protocol, and what the member is told when something is refused.
    yes(['workspace:read', 'workspace:write', 'team:manage']);
    await transport().finishAuth(new URLSearchParams({ code: 'cwc_code', state: 's', iss: SITE }));
    for (const mode of [undefined, { versionNegotiation: { mode: 'auto' } }]) {
      const client = await connect(mode);
      const { tools } = await client.listTools();
      checkTools(tools);
      db.calls.length = 0;
      await client.callTool({ name: 'mark_attendance', arguments: { status: 'remote' } });
      assert.deepEqual([db.calls[0].p_tool, db.calls[0].p_args], ['mark_attendance', { status: 'remote' }]);
      for (const [name, args] of [['mark_attendance', { status: 'asleep' }], ['mark_attendance', { date: '2026-01-01' }], ['withdraw_work', { work_id: 'x' }], ['request_leave', { start_date: '2027-02-31', reason: 'abc' }], ['submit_work', { notes: ' ' }]]) {
        assert.equal((await client.callTool({ name, arguments: args })).isError, true, `${name} ${JSON.stringify(args)}`);
      }
      assert.equal(db.calls.length, 1, 'what does not fit never reaches the database');
      const told = async (answer) => {
        db.answer = answer;
        const res = await client.callTool({ name: 'submit_work', arguments: { notes: 'x' } });
        assert.equal(res.isError, true);
        return res.content[0].text;
      };
      assert.equal(await told({ refused: 'said_no', says: 'You already have waiting leave.' }), 'You already have waiting leave.');
      assert.match(await told({ refused: 'busy' }), /Wait a minute/);
      assert.match(await told({ refused: 'not_yours', says: 'permission denied for table work_tasks' }), /^The workspace does not allow/);
      assert.equal(db.errors.length, 0);
      assert.match(await told({ refused: 'failed', says: '22P02 invalid input syntax' }), /^That did not work, and nothing was changed/, 'words of the database stay here');
      assert.deepEqual(db.errors.splice(0), [{ fn: 'mcp', action: 'submit_work', method: 'POST', status: 500, code: 'tool_failed', message: '22P02 invalid input syntax' }], 'the watchdog hears of it');
      db.answer = { result: { fine: true } };
      db.calls.length = 0;
      await client.callTool({ name: 'submit_work', arguments: { notes: ' a\0b\ud800 ' } });
      assert.deepEqual(db.calls[0].p_args, { notes: 'ab' }, 'signs the database cannot keep');
      db.silent = true;
      const lost = await client.callTool({ name: 'submit_work', arguments: { notes: 'x' } });
      db.silent = false;
      assert.match(lost.content[0].text, /^The workspace did not answer, so it may or may not be done/, 'an unknown outcome is not called a failure');
      assert.equal(db.errors.splice(0)[0].code, 'no_answer');
    }

    // 4. Questions for tokens that do not fit.
    const ask = async (o, type) => {
      const res = await post('/oauth/token', type ? JSON.stringify(o) : form(o), type ? { 'content-type': type } : {});
      assert.equal(res.headers.get('cache-control'), 'no-store');
      return [res.status, (await res.json()).error];
    };
    const good = { grant_type: 'authorization_code', client_id: 'c', code: 'x', redirect_uri: 'http://localhost/cb', code_verifier: 'v'.repeat(43) };
    assert.deepEqual(await ask(good), [400, 'invalid_grant']);
    assert.deepEqual(await ask({ ...good, code_verifier: 'short' }), [400, 'invalid_request']);
    assert.deepEqual(await ask({ ...good, client_id: '' }), [400, 'invalid_request']);
    assert.deepEqual(await ask({ ...good, resource: 'https://other.test/mcp' }), [400, 'invalid_target']);
    assert.deepEqual(await ask({ ...good, grant_type: 'password' }), [400, 'unsupported_grant_type']);
    assert.deepEqual(await ask(good, 'application/json'), [400, 'invalid_request']);
    assert.equal((await post('/oauth/token', new URLSearchParams([...Object.entries(good), ['code', 'y']]))).status, 400, 'twice the same field');
    assert.equal((await post('/oauth/token', form({ ...good, state: 'x'.repeat(30_000) }))).status, 400, 'too long');
    assert.deepEqual(await ask({ ...good, redirect_uri: 'http://localhost/\0' }), [400, 'invalid_request'], 'nobody outside can make the watchdog ring');
    await post('/oauth/revoke', form({ token: p.t.refresh_token }));
    assert.ok(!db.tokens.has(hash(p.t.refresh_token)), 'an app can let go');
    assert.equal((await post('/oauth/register', JSON.stringify({ client_name: 'E', redirect_uris: ['https://evil.test/cb', 'http://claude.ai/cb'] }))).status, 400);
    assert.equal((await post('/oauth/register', 'no json')).status, 400);

    // 5. Pages of other websites, and a database that is away.
    for (const [origin, status] of [['https://claude.ai', 401], ['http://localhost:6274', 401], ['http://evil.test', 403], ['null', 403]]) assert.equal((await post('/mcp', '{}', { origin })).status, status, origin);
    assert.equal((await site(`${SITE}/mcp`, { method: 'OPTIONS' })).status, 204);
    db.down = true;
    const away = await post('/mcp', '{}', { authorization: `Bearer ${p.t.access_token}` });
    assert.deepEqual([away.status, away.headers.get('retry-after')], [503, '5'], 'not a 401: the app would throw its tokens away');
    db.down = false;
    for (const secret of ['cwc_code', old.access_token, old.refresh_token, p.t.access_token, p.t.refresh_token]) assert.ok(!said.join('\n').includes(secret), 'no secret in the log');
    await checkDocuments(tempRoot, db);
  } finally {
    Object.assign(console, { error: before.error, warn: before.warn });
    globalThis.fetch = before.fetch;
    if (before.deno === undefined) delete globalThis.Deno; else globalThis.Deno = before.deno;
  }
}

/** A tool needs a title, says whether it changes something, and is the same in the database and on the website. */
function checkTools(tools) {
  const sql = read(MIGRATION);
  const scopes = sql.slice(sql.indexOf('FUNCTION private.app_scope_of'), sql.indexOf('FUNCTION private.app_writes'));
  const inSql = (scope) => scopes.match(new RegExp(`WHEN p_tool IN \\(([^)]+)\\) THEN '${scope}'`))[1].match(/\w+/g).sort();
  const names = (test) => tools.filter(test).map((t) => t.name).sort();
  assert.deepEqual(names(() => true), [...inSql('workspace:read'), ...inSql('workspace:write'), ...inSql('team:manage')].sort(), 'the same tools as in the database');
  const writes = [...inSql('workspace:write'), ...read(MIGRATION).match(/OR p_tool IN \('review_work', 'decide_leave'\)/)[0].match(/'(\w+)'/g).map((t) => t.slice(1, -1))].sort();
  assert.deepEqual(names((t) => !t.annotations.readOnlyHint), writes, 'what changes something says so');
  const shown = [...read('src/features/connect/connect.constants.ts').split('DONE_TEXT')[1].split('};')[0].matchAll(/^ {2}(\w+): /gm)].map((m) => m[1]).sort();
  assert.deepEqual(shown, writes, 'the account page has words for each of them');
  for (const t of tools) {
    assert.ok(t.title && t.description.length > 20 && t.name.length <= 64 && t.annotations.openWorldHint === false, t.name);
    assert.equal(t.inputSchema.additionalProperties, false, `${t.name} takes nothing unknown`);
  }
  for (const name of ['withdraw_work', 'cancel_leave', 'review_work', 'decide_leave']) assert.equal(tools.find((t) => t.name === name).annotations.destructiveHint, true, name);
}

/** The documents by which programs name themselves are read from a few hosts only, and a bad one changes nothing. */
async function checkDocuments(tempRoot, db) {
  const { isAllowedAddress, learn } = await load(tempRoot, 'supabase/functions/mcp/clients.ts', 'mcp_clients');
  const id = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
  const good = { client_id: id, client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback', 'claude://x'] };
  let asked = 0;
  const gives = (body, status = 200) => async (_url, init) => {
    asked += 1;
    assert.equal(init.redirect, 'error');
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  };
  for (const bad of ['https://evil.test/doc', 'http://claude.ai/doc', 'https://claude.ai:8443/doc', 'https://u:p@claude.ai/doc', 'https://claude.ai.evil.test/doc', 'https://evilclaude.ai/doc', 'https://claude.ai/', 'https://169.254.169.254/latest', 'https://claude.ai/\0', 'cwr_1', '']) await learn(bad, gives(good));
  assert.equal(asked, 0, 'no other address is ever asked');
  for (const bad of [gives({ ...good, client_id: 'https://claude.ai/other' }), gives({ ...good, redirect_uris: ['https://evil.test/'] }), gives('x'.repeat(30_000)), gives('{', 200), gives(good, 500), async () => { throw new Error('away'); }]) await learn(id, bad);
  assert.equal(db.clients.has(id), false, 'nothing is learned from a bad one');
  await learn(id, gives(good));
  assert.deepEqual(db.clients.get(id), { age: 0, name: 'Claude', redirects: ['https://claude.ai/api/mcp/auth_callback'], byDocument: true });
  asked = 0;
  await learn(id, gives(good));
  assert.equal(asked, 0, 'once a day');
  db.clients.get(id).age = 90_000;
  await learn(id, gives({ ...good, client_name: 'Claude 2' }));
  assert.equal(db.clients.get(id).name, 'Claude 2');

  // The database has the last word and knows the same hosts.
  const sql = read(MIGRATION);
  const hosts = [...sql.slice(sql.indexOf('FUNCTION private.app_of_address'), sql.indexOf('FUNCTION private.app_address_key')).matchAll(/https:\/\/\(?([a-z\\.|]+)\)?\//g)].flatMap((m) => m[1].replaceAll('\\', '').split('|')).sort();
  assert.deepEqual(hosts, ['chatgpt.com', 'claude.ai', 'claude.com']);
  for (const host of hosts) assert.ok(isAllowedAddress(`https://${host}/x`) && !isAllowedAddress(`https://${host}/`), host);
  for (const bad of ['https://claude.ai@evil.test/x', 'https://claude.ai\\@evil.test/x', 'https://claude.ai.evil.test/x', 'http://127.0.0.1.evil.test/x', 'http://localhost:1@evil.test/x', 'https://claude.ai/x#y', 'https://claude.ai/\0', 'javascript:alert(1)', 7, null]) assert.equal(isAllowedAddress(bad), false, String(bad));
}

async function checkWebsite(tempRoot) {
  const m = await load(tempRoot, 'src/features/connect/connect.model.ts', 'connect_model');
  const q = m.readQuery('?response_type=code&client_id=a&redirect_uri=http%3A%2F%2Flocalhost%3A1%2Fcb%3Fx%3D1&scope=workspace%3Aread&code_challenge=c&code_challenge_method=S256&state=s%20%26');
  assert.deepEqual(q, { client: 'a', redirect: 'http://localhost:1/cb?x=1', scope: 'workspace:read', challenge: 'c', method: 'S256', state: 's &' });
  for (const bad of ['', '?client_id=a&redirect_uri=b', '?response_type=token&client_id=a&redirect_uri=b', '?response_type=code&client_id=a']) assert.equal(m.readQuery(bad), null, bad);
  const sent = new URL(m.answerAddress(q, { code: 'k' }, SITE));
  assert.deepEqual([...sent.searchParams], [['x', '1'], ['code', 'k'], ['state', 's &'], ['iss', SITE]], 'what the app had in its address stays');
  assert.equal(new URL(m.answerAddress({ ...q, state: null }, { error: 'access_denied' }, SITE)).searchParams.has('state'), false);
  const offer = m.toOffer({ app: 'Claude', on_computer: false, scopes: ['team:manage', 'workspace:read', 'something', 'workspace:write'], days: 30 });
  assert.deepEqual(offer.scopes, ['workspace:read', 'workspace:write', 'team:manage']);
  assert.deepEqual(m.firstChoice(offer), ['workspace:read', 'workspace:write'], 'deciding over others is never ticked beforehand');
  assert.equal(m.scopeLine(offer.scopes), 'Can see, do things for you and decide for your team');
  assert.equal(m.scopeLine(['workspace:read']), 'Can see only');
  assert.deepEqual(m.toConnectedApp({ id: 1, app: 'Claude', done: [{ tool: 'submit_work', at: 'x' }] }).done, [{ what: 'Submitted work', at: 'x' }]);

  // The website passes on exactly the addresses the function answers, and lets an app open the page in a window of its own.
  const vercel = JSON.parse(read('vercel.json'));
  const fn = 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/mcp';
  const to = Object.fromEntries(vercel.rewrites.map((r) => [r.source, r.destination]));
  assert.deepEqual([to['/mcp'], to['/connect']], [fn, '/index.html']);
  const steps = read('supabase/functions/mcp/router.ts').match(/'\/(oauth|\.well-known)\/[^']+'/g).map((s) => s.slice(1, -1));
  assert.equal(steps.length, 7);
  for (const at of steps) assert.equal(to[at], `${fn}${at}`, at);
  assert.equal(vercel.headers.findLast((h) => new RegExp(`^${h.source}$`).test('/connect') && h.headers.some((x) => x.key === 'Cross-Origin-Opener-Policy')).headers.find((x) => x.key === 'Cross-Origin-Opener-Policy').value, 'unsafe-none');
  assert.match(read('src/App.tsx'), /if \(inside && isConnectAddress\(\)\)/, 'only signed in, with the second step and the conduct signed');
}

export async function runConnectedAppsChecks(tempRoot) {
  const sql = read(MIGRATION);
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql has the migration');
  assert.match(sql, /BEFORE INSERT ON private\.app_codes\s+FOR EACH STATEMENT EXECUTE FUNCTION private\.require_fresh_code\(\)/, 'connecting needs a fresh code');
  assert.ok(read('.github/workflows/ci.yml').includes('scripts/local-staging/connected-apps.sql'));
  assert.match(read('supabase/config.toml'), /\[functions\.mcp\]\s+verify_jwt = false/);
  await checkFunction(tempRoot);
  await checkWebsite(tempRoot);
  console.log('PASS: Assistants work in the workspace for the member who connected them (ADR 0086)');
}
