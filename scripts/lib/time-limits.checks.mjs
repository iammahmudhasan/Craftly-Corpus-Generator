/** Every question to a server ends (docs/decisions/0071). Run from verify-corpus-sync. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));

export async function runTimeLimitChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'ask_server.mjs');
  await build({ entryPoints: [path.resolve('src/lib/askServer.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  const s = await import(pathToFileURL(outfile).href);
  const base = 'https://x.supabase.co';
  const zip = new Blob(['zip']);

  // Longer than the server itself needs in the worst case.
  assert.equal(s.answerLimit(`${base}/rest/v1/rpc/submit_corpus_uploads_batch`, '{}'), s.TABLE_LIMIT_MS);
  assert.ok(s.TABLE_LIMIT_MS > 45_000 + 10_000, 'the slowest database function may run 45 seconds');
  assert.equal(s.answerLimit(`${base}/auth/v1/token`), s.TABLE_LIMIT_MS);
  assert.equal(s.answerLimit(`${base}/functions/v1/corpus-upload?action=contributors_summary`), s.FUNCTION_LIMIT_MS);
  assert.ok(s.FUNCTION_LIMIT_MS > 150_000, 'the platform ends a function after 150 seconds');
  assert.equal(s.answerLimit(`${base}/functions/v1/corpus-upload?action=task_upload`, zip), s.FILE_LIMIT_MS);
  assert.equal(s.answerLimit(`${base}/storage/v1/object/corpus-archives/a.zip`, zip), null, 'an archive on its way has its own limit');
  assert.equal(s.answerLimit(`${base}/storage/v1/object/list/corpus-archives`, '{}'), s.FILE_LIMIT_MS);

  const [fetchBefore, timeoutBefore] = [globalThis.fetch, AbortSignal.timeout];
  const waited = [];
  const never = (_url, init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(init.signal.reason), { once: true }));
  try {
    AbortSignal.timeout = (ms) => {
      waited.push(ms);
      const limit = new AbortController();
      setTimeout(() => limit.abort(new DOMException('late', 'TimeoutError')), 20);
      return limit.signal;
    };
    globalThis.fetch = never;
    const late = await s.limitedFetch(`${base}/rest/v1/profiles`).catch((e) => e);
    assert.equal(`${late.name}: ${late.message}`, `Timeout: ${s.TOO_LATE}`);
    assert.equal(late.code, 'ABORT_ERR', 'the database client must not ask three times more');
    assert.deepEqual(waited, [s.TABLE_LIMIT_MS]);

    // What the caller stops is reported as stopped, not as a slow server.
    const own = new AbortController();
    const stopped = s.limitedFetch(`${base}/functions/v1/x`, { signal: own.signal }).catch((e) => e);
    own.abort();
    assert.equal((await stopped).name, 'AbortError');

    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    const lost = await s.limitedFetch(`${base}/rest/v1/profiles`).catch((e) => e);
    assert.ok(lost instanceof TypeError);
    assert.equal(`${lost.name}: ${lost.message}`, 'No connection: Check your internet and try again. (Failed to fetch)');
    assert.equal((await s.askServer(`${base}/functions/v1/x`).catch((e) => e)).message, s.NO_CONNECTION);
    assert.equal((await s.limitedFetch(`${base}/auth/v1/token`).catch((e) => e)).message, 'Failed to fetch', 'the sign-in reads this text');

    globalThis.fetch = async (_url, init) => new Response(init.method);
    assert.equal(await (await s.askServer(`${base}/functions/v1/x`, { method: 'POST' })).text(), 'POST', 'an answer comes through untouched');
  } finally {
    [globalThis.fetch, AbortSignal.timeout] = [fetchBefore, timeoutBefore];
  }

  // A new request goes through askServer, or says for itself how long it waits.
  const quiet = new Set([
    'src/lib/askServer.ts',
    'src/lib/lazyPage.tsx', // asks again for a part of the website, nobody waits for it
    'src/features/meetings/record/recordPicture.ts', // the faces of a recording, painted when they come
    'src/features/chat/files/fileStore.ts', // a chat file may be large; the reader sees it load and can leave
    'src/features/cli/cli.constants.ts', // an example in the guide
  ]);
  for (const file of files('src')) {
    if (quiet.has(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const { index } of text.matchAll(/(?<![\w.])fetch\(/g)) {
      const call = text.slice(index, index + 500);
      assert.ok(/signal|keepalive/.test(call), `${file}: use askServer, a bare fetch can wait for ever`);
    }
  }
  assert.match(fs.readFileSync('src/lib/supabase.ts', 'utf8'), /createClockCalibratedFetch\(limitedFetch,/);
  for (const file of files('supabase/functions')) {
    const text = fs.readFileSync(file, 'utf8');
    for (const { index } of text.matchAll(/(?<![\w.])fetch\((?!\s*(?:req|request)\b)/g)) {
      if (/^\s*(?:\/\/|\*)/.test(text.slice(text.lastIndexOf('\n', index) + 1, index))) continue;
      assert.match(text.slice(index, index + 700), /signal|AbortSignal/, `${file}: a request to another server needs a limit`);
    }
  }
}
