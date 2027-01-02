/**
 * The functions in NEAR work in the region of the database (ADR 0068): a request from elsewhere is passed on
 * once, whole, and never done twice. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
/** Functions that ask the database several times for one answer (ADR 0068, 0069). */
const NEAR = ['corpus-upload', 'account-signup', 'account-verify', 'chat-calls', 'chat-files', 'meetings', 'mcp'];
const EDGE = 'supabase/functions/corpus-upload';

export async function runNearDatabaseChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'near_database.mjs');
  await build({ entryPoints: [path.resolve('supabase/functions/_shared/near_database.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  const env = { SUPABASE_URL: 'https://x.test', SB_REGION: 'us-east-1', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  const before = globalThis.Deno;
  const warn = console.warn;
  globalThis.Deno = { env: { get: (k) => env[k] } };
  try {
    const { nearDatabase } = await import(pathToFileURL(outfile).href);
    const calls = [];
    let here = 0;
    const far = async (url, init) => {
      calls.push({ url, init });
      return new Response('{"corpus_seq":7}', { status: 201, headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Retry-After': '3' } });
    };
    const handler = nearDatabase('corpus-upload', async () => { here += 1; return new Response('here'); }, far);
    const req = (headers = {}, method = 'POST', body = 'zip bytes') =>
      new Request('http://inside/corpus-upload?action=x', { method, body: method === 'POST' ? body : undefined, headers: { 'content-length': '9', ...headers } });

    const res = await handler(req({ authorization: 'Bearer k', 'x-original-filename': 'a.zip', 'cf-connecting-ip': '1.2.3.4' }));
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { corpus_seq: 7 });
    assert.equal(res.headers.get('retry-after'), '3');
    assert.equal(res.headers.get('content-encoding'), null, 'the body is already unpacked');
    assert.equal(here, 0);
    assert.equal(calls[0].url, 'https://x.test/functions/v1/corpus-upload?action=x');
    const sent = calls[0].init.headers;
    assert.equal(sent.get('x-region'), 'ap-southeast-2');
    assert.equal(sent.get('authorization'), 'Bearer k');
    assert.equal(sent.get('x-original-filename'), 'a.zip');
    assert.equal(sent.get('cf-connecting-ip'), null, 'headers of the gateway stay behind');
    assert.equal(new TextDecoder().decode(calls[0].init.body), 'zip bytes', 'the whole body travels');

    // A function with addresses of its own below its name, such as mcp: the address, the answer and its headers arrive as they are.
    const below = [];
    const mcp = nearDatabase('mcp', async () => new Response('here'), async (url, init) => {
      below.push([url, init.redirect]);
      return new Response(null, { status: 302, headers: { Location: 'https://site.test/connect', 'WWW-Authenticate': 'Bearer x' } });
    });
    const hop = await mcp(new Request('http://inside/mcp/oauth/authorize?a=1'));
    assert.deepEqual([hop.status, hop.headers.get('location'), hop.headers.get('www-authenticate')], [302, 'https://site.test/connect', 'Bearer x']);
    await mcp(new Request('http://inside/mcp'));
    assert.deepEqual(below, [['https://x.test/functions/v1/mcp/oauth/authorize?a=1', 'manual'], ['https://x.test/functions/v1/mcp', 'manual']]);

    // The address of the caller travels under our own seal (docs/decisions/0081).
    const addressFile = path.join(tempRoot, 'client_address.mjs');
    await build({ entryPoints: [path.resolve('supabase/functions/_shared/client_address.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: addressFile, logLevel: 'silent' });
    const { clientAddress } = await import(pathToFileURL(addressFile).href);
    const gateway = (headers) => clientAddress(new Headers({ 'cf-connecting-ip': '9.9.9.9', ...headers }));
    const passed = sent.get('x-craftly-address');
    assert.equal(await gateway({ 'x-craftly-address': passed }), '1.2.3.4');
    for (const forged of ['5.6.7.8', '5.6.7.8 00', passed.replace('1.2.3.4', '5.6.7.8'), `${passed}0`]) assert.equal(await gateway({ 'x-craftly-address': forged }), '9.9.9.9', `not believed: ${forged}`);
    assert.equal(await clientAddress(new Headers({ 'x-forwarded-for': '2001:db8::1, 10.0.0.1' })), '2001:db8::1');
    assert.equal(await clientAddress(new Headers({ 'x-forwarded-for': 'nonsense' })), null);
    env.SUPABASE_SERVICE_ROLE_KEY = '';
    assert.equal(await gateway({ 'x-craftly-address': passed }), '9.9.9.9', 'without a secret nothing that arrives is believed');
    env.SUPABASE_SERVICE_ROLE_KEY = 'service';

    await handler(new Request('http://inside/corpus-upload', { method: 'POST', body: 'z', headers: sent }));
    assert.equal(here, 1, 'a request that was passed on is handled, never passed on again');
    await handler(req({ 'content-length': String(50 * 1024 * 1024) }));
    await handler(req({}, 'OPTIONS'));
    assert.equal(here, 3, 'a large body and a preflight are handled where they arrived');
    env.SB_REGION = 'ap-southeast-2';
    await handler(req());
    delete env.SB_REGION;
    await handler(req());
    assert.equal(here, 5, 'in Sydney and on our own servers nothing is passed on');
    assert.equal(calls.length, 1);

    env.SB_REGION = 'us-east-1';
    console.warn = () => {};
    const lost = await nearDatabase('corpus-upload', async () => { here += 1; return new Response('here'); }, async () => { throw new Error('gone'); })(req());
    assert.equal(lost.status, 503);
    assert.equal((await lost.json()).retryable, true);
    assert.equal(here, 5, 'an unknown outcome is not done a second time');
  } finally {
    console.warn = warn;
    if (before === undefined) delete globalThis.Deno; else globalThis.Deno = before;
  }

  // Every header the function reads has to travel with the request.
  const shared = read('supabase/functions/_shared/near_database.ts');
  const list = shared.slice(shared.indexOf('const FORWARDED'), shared.indexOf('];'));
  for (const fn of NEAR) {
    const dir = `supabase/functions/${fn}`;
    assert.ok(read(`${dir}/index.ts`).includes(`Deno.serve(nearDatabase('${fn}', withEdgeErrorLog('${fn}', `), `${fn} works near the database`);
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      for (const [, name] of read(`${dir}/${file}`).matchAll(/req\.headers\.(?:get|has)\('([^']+)'/g)) {
        if (name.toLowerCase() !== 'content-length') assert.ok(list.includes(`'${name.toLowerCase()}'`), `${fn}/${file} reads ${name}: add it to FORWARDED`);
      }
    }
  }
  const publish = read(`${EDGE}/api_zip_publish.ts`);
  assert.doesNotMatch(publish.slice(publish.lastIndexOf('copyUploadToR2(')), /loadCoverageContext\(/, 'an accepted upload does not count the corpus again');
  assert.match(read(`${EDGE}/api_zip_screen.ts`), /preState && preState\.index_status !== 'ready'/, 'the index gate stays');
  console.log('PASS: An upload is worked on near the database, once (ADR 0068)');
}
