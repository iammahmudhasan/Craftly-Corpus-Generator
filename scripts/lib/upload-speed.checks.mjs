/**
 * A quick upload (ADR 0062): a file is committed as soon as it is staged, one "is there room" answer
 * serves the whole batch, and the page does not wait for the final file names. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

const FAKE_SUPABASE = `
  export const BUCKET_NAME = 'corpus-archives';
  export const supabaseUrl = 'https://example.test';
  const log = (globalThis.__uploadLog = { calls: [], sizes: [] });
  let seq = 0;
  export const supabase = {
    rpc: async (name, args) => {
      log.calls.push(name);
      if (name === 'upload_capacity') return { data: { ok: true }, error: null };
      log.sizes.push(args.p_items.length);
      await new Promise((r) => setTimeout(r, 30));
      return { data: args.p_items.map((i) => ({ item_id: i.id, status: 'uploaded', upload_id: 'u' + i.id, corpus_seq: ++seq, storage_path: i.storage_path })), error: null };
    },
    storage: { from: () => ({ upload: async (p) => { log.calls.push('store'); await new Promise((r) => setTimeout(r, log.delay?.(p) ?? 1)); return { error: null }; }, remove: async () => ({ data: [] }) }) },
  };`;

export async function runUploadSpeedChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'uploadSpeed.mjs');
  await build({
    entryPoints: [path.resolve('src/features/uploads/uploadPipeline.service.ts')], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent',
    plugins: [{ name: 'fake', setup(b) {
      b.onResolve({ filter: /lib\/supabase$/ }, () => ({ path: 'fake-supabase', namespace: 'fake' }));
      b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: FAKE_SUPABASE, loader: 'js' }));
    } }],
  });
  const { executeUploadPipeline } = await import(pathToFileURL(outfile).href);
  const log = globalThis.__uploadLog;
  const realFetch = globalThis.fetch;
  let namesAnswered = false;
  globalThis.fetch = async () => {
    await new Promise((r) => setTimeout(r, 400));
    namesAnswered = true;
    return new Response(JSON.stringify({ results: [] }), { status: 200 });
  };
  try {
    const items = Array.from({ length: 30 }, (_, i) => {
      const file = new File([new Uint8Array(300_000)], `${i}.zip`, { type: 'application/zip' });
      return { id: String(i), file, name: file.name, size: file.size, status: 'queued', serverDeduped: true, sha256: String(i).padStart(64, '0'), v21CaseRawHashes: [`h${i}`], r12Summary: {} };
    });
    // The last file is slow: the others must not wait for it.
    log.delay = (p) => (p.includes(String(29).padStart(64, '0')) ? 300 : 1);
    const done = new Map();
    const started = Date.now();
    const note = (patches) => { for (const [id, p] of patches) if (p.status === 'uploaded') done.set(id, Date.now() - started); };
    const same = (get) => new Map(items.map((i) => [i.id, get(i)]));
    const result = await executeUploadPipeline({
      itemsToRun: items, userId: 'me', accessToken: 't', abortController: new AbortController(), cancelRequestedRef: { current: false },
      setIsCheckingDuplicates() {}, setConsecutiveFailureBurst() {}, onFinalizingDelta() {}, updateItem() {}, updateItemsBatch: note,
      config: {
        minFileSizeBytes: 1, maxFileSizeBytes: 800_000, storageUploadConcurrency: 12, finalizeConcurrency: 6, dbCommitBatchSize: 20, finalizeBatchSize: 25,
        duplicateCheckChunkSize: 100, consecutiveFailureWarningThreshold: 4, defaultDatasetName: 'd', defaultModelVersion: 'v', submitRpcName: 'submit',
        duplicateCheckRpcName: 'dup', contentHashField: 'content_sha256', finalizeBatchAction: 'f', finalizeSingleAction: 'g', stagingPrefix: '.staging_',
        dbInsertLimiter: (task) => task(),
        prepareSnapshots: async () => ({
          resolvedHashes: same((i) => i.sha256), resolvedContentHashes: new Map(), resolvedCaseRawHashes: same((i) => i.v21CaseRawHashes), resolvedV21BatchIds: new Map(),
          resolvedV21CaseIds: new Map(), resolvedDefects: new Map(), resolvedSummaries: new Map(), memoryFiles: same((i) => i.file),
        }),
      },
    });
    assert.equal(result.anyUploaded, true);
    assert.equal(done.size, 30, 'every file is stored');
    assert.equal(log.sizes.reduce((a, b) => a + b, 0), 30, 'and sent once');
    assert.ok(Math.max(...log.sizes) <= 20, 'never more than 20 in one commit');
    assert.ok(done.get('0') < 250, `the first file does not wait for the slow one (${done.get('0')} ms)`);
    assert.equal(log.calls.filter((c) => c === 'upload_capacity').length, 1, 'one room question for the batch');
    assert.equal(namesAnswered, false, 'the page is done before the final names are');
  } finally {
    globalThis.fetch = realFetch;
  }
  const sql = read('supabase/migrations/20270101020000_fast_shape_check.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql holds the migration verbatim');
  assert.doesNotMatch(sql, /JOIN public\.corpus_uploads/, 'the shape check never joins the whole table');
  console.log('PASS: A file is committed as soon as it is staged, and the page waits for nothing else (ADR 0062)');
}
