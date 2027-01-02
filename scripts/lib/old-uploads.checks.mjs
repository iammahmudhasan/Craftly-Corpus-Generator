/**
 * Uploads from before the server looked at every upload (ADR 0084): what the check takes and refuses, and what one run
 * writes down. The list and the scheduled job are checked in scripts/local-staging/old-uploads.sql. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
const bytes = (s) => new TextEncoder().encode(s);

async function load(tempRoot) {
  const outfile = path.join(tempRoot, 'old_uploads.mjs');
  const at = (f) => JSON.stringify(path.resolve('supabase/functions/corpus-upload', f));
  await build({
    stdin: {
      contents: `export * from ${at('old_upload_check.ts')};
        export { sweepUnscreenedUploads } from ${at('server_screen.ts')};
        export { buildCanonicalZip, sha256Hex } from ${at('static_worker.ts')};`,
      resolveDir: path.resolve('.'), loader: 'ts',
    },
    bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent',
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: /(archive_storage|upload_diagnostics)\.ts$/ }, (a) => ({ path: a.path, namespace: 'stand-in' }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, () => ({
          contents: `export const archiveStorage = (admin) => ({ download: async (p) => (admin.files[p] ? { data: new Blob([admin.files[p]]), error: null } : { data: null, error: { message: 'gone' } }) });
            export const captureServerUploadFailure = async (admin, who, what) => { admin.reports.push(what); };`,
        }));
      },
    }],
  });
  return import(pathToFileURL(outfile).href);
}

export async function runOldUploadsChecks(tempRoot) {
  const it = await load(tempRoot);
  const zip = (files) => it.buildCanonicalZip(new Map(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? bytes(v) : v])));
  // A case that breaks nearly every rule of today: the old check does not ask about them.
  const old = { 'manifest.json': '{"batch_id":"a"}', 'cases.jsonl': '{"id":"1"}\n{"id":"2"}\n', 'programs/a.py': 'print(1)' };
  const good = await zip(old);
  const sha = await it.sha256Hex(good);

  assert.equal(await it.checkOldUpload(good, sha), sha);
  assert.equal(await it.checkOldUpload(good, sha.toUpperCase()), sha);
  assert.equal(await it.checkOldUpload(good, null), sha, 'one without a recorded hash gets it');
  await it.checkOldUpload(await zip({ 'MANIFEST.json': '{"batch_id":"v21"}', 'CASES.jsonl': '{"id":"1"}' }), null);
  await it.checkOldUpload(await zip({ 'box/manifest.json': '{"batch_id":"a"}', 'box/cases.jsonl': '{"id":"1"}' }), null);
  await it.checkOldUpload(await zip({ ...old, 'exhibits/a.txt': `MZ is how this page begins. ${'text '.repeat(40)}` }), null);

  const refused = async (data, why, recorded = null) => assert.rejects(it.checkOldUpload(data, recorded), (e) => e.name === 'IntakeError' && why.test(e.message), String(why));
  await refused(good, /SHA-256 does not match/, 'f'.repeat(64));
  await refused(bytes('not an archive at all, only some text'), /zip/i);
  // The first member is cases.jsonl: 30 bytes of header, 11 of name, then its data.
  for (let i = 41; i < 60; i += 1) {
    const broken = good.slice();
    broken[i] ^= 0xff;
    await refused(broken, /ZIP/);
  }
  const named = good.slice();
  named[new TextDecoder('latin1').decode(good).lastIndexOf('manifest.json')] = 0xff;
  await refused(named, /cannot be opened/);
  await refused(await zip({ ...old, '../a.txt': 'x' }), /member path/);
  await refused(await zip({ 'cases.jsonl': '{}' }), /no manifest/);
  await refused(await zip({ ...old, 'cases.jsonl': '\n' }), /no cases/);
  await refused(await zip({ ...old, 'cases.jsonl': '{"id":"1"}\n{oops' }), /line 2 is not valid JSON/);
  await refused(await zip({ ...old, 'manifest.json': '[]' }), /not an object/);
  await refused(await zip({ ...old, 'cases.jsonl': new Uint8Array([0x7b, 0xff, 0x7d]) }), /UTF-8/);
  const program = (...head) => Uint8Array.from({ length: 200 }, (_, i) => head[i] ?? 0);
  for (const head of [[0x4d, 0x5a, 0x90], [0x7f, 0x45, 0x4c, 0x46], [0xcf, 0xfa, 0xed, 0xfe], [0xca, 0xfe, 0xba, 0xbe]]) {
    await refused(await zip({ ...old, 'exhibits/report.txt': program(...head) }), /exhibits\/report\.txt is a program/);
  }

  // One run.
  const run = async (sizes, { files = {}, fresh = [], hold = 'held', recorded = sha } = {}) => {
    const admin = {
      files: Object.fromEntries(sizes.map((_, i) => [`p${i}`, good])), reports: [], notes: [], calls: [],
      rpc: async (name, args) => {
        admin.calls.push(name);
        if (name === 'list_unscreened_corpus_uploads') return { data: fresh, error: null };
        if (name === 'list_unchecked_old_uploads') return { data: sizes.map((n, i) => ({ id: `u${i}`, uploaded_by: 'm', storage_path: `p${i}`, sha256: recorded, file_size_bytes: n, corpus_seq: i })), error: null };
        return { data: name === 'hold_rejected_upload' ? (admin.held = args.p_upload_id, hold) : null, error: null };
      },
      from: (table) => {
        admin.calls.push(table);
        return { upsert: async (rows) => (admin.notes.push(rows), { error: null }) };
      },
    };
    Object.assign(admin.files, files);
    return { admin, out: await it.sweepUnscreenedUploads(admin) };
  };
  const quiet = await run([100_000, 100_000, 100_000]);
  assert.deepEqual(quiet.out.old, { passed: 3, rejected: 0, error: 0 });
  assert.deepEqual(quiet.admin.notes.map((n) => n.map((r) => r.outcome)), [['error', 'error', 'error'], ['passed', 'passed', 'passed']], 'written down before the work, then the results');
  assert.ok(quiet.admin.notes[1].every((r) => r.via === 'old' && r.server_sha256 === sha && r.sha256_matches === true));
  assert.equal((await run([])).admin.notes.length, 0, 'nothing waits, nothing is written');
  assert.equal((await run([it.OLD_RUN_BYTES - 10, 100])).out.old.passed, 1, 'a run stays within its size');
  assert.equal((await run([it.OLD_RUN_BYTES + 10, 100])).out.old.passed, 1, 'a large one goes alone');

  const mixed = await run([1, 1, 1], { files: { p1: undefined, p2: bytes('no archive, only text, long enough') } });
  assert.deepEqual(mixed.out.old, { passed: 1, rejected: 1, error: 1 }, 'a missing file is tried again, a bad one is refused');
  assert.equal(mixed.admin.held, 'u2');
  assert.equal(mixed.admin.reports.length, 1, 'the admins hear of it');
  assert.ok(!mixed.admin.calls.includes('user_notifications'), 'the member is not told off for an archive of weeks ago');
  const paused = await run([1], { recorded: 'f'.repeat(64), hold: 'paused' });
  assert.deepEqual(paused.out.old, { passed: 0, rejected: 0, error: 1 }, 'too many refusals: our rule is wrong, not the archives');
  assert.match(paused.admin.notes[1][0].reason, /^not held/);

  const busy = await run([1], { fresh: [{ id: 'n', storage_path: 'p0', file_size_bytes: 1, created_at: '2027-01-01T00:00:00Z', uploaded_by: 'm' }] });
  assert.ok(!busy.admin.calls.includes('list_unchecked_old_uploads'), 'new uploads come first');

  // One date divides the two lists, so none is left between them.
  const since = read('supabase/functions/corpus-upload/server_screen.ts').match(/SCREEN_SINCE = '([^']+)'/)[1];
  const cut = read('supabase/migrations/20270103130000_check_old_uploads.sql').match(/created_at < TIMESTAMPTZ '([^']+)'/)[1];
  assert.equal(new Date(since).getTime(), new Date(`${cut.replace(' ', 'T')}:00`).getTime());
}
