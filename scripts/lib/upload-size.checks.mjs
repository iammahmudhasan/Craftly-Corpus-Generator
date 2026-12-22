/**
 * One corpus ZIP is 200–800 KB on every upload path (docs/decisions/0017-upload-size-range.md):
 * browser queue, direct API, signed CLI upload, database commit and batch gate share the same
 * numbers and the same text. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const MIN = 204800;
const MAX = 819200;
const MIGRATION = 'supabase/migrations/20261222040000_corpus_size_range.sql';
const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

async function bundle(tempRoot, entry, name) {
  const out = path.join(tempRoot, `${name}.mjs`);
  await build({ entryPoints: [path.resolve(entry)], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  return import(pathToFileURL(out).href);
}

export async function runUploadSizeChecks(tempRoot) {
  const web = await bundle(tempRoot, 'src/features/uploads/uploadSize.model.ts', 'size-web');
  const edge = await bundle(tempRoot, 'supabase/functions/corpus-upload/upload_size.ts', 'size-edge');
  assert.equal(edge.MIN_CORPUS_ZIP_BYTES, MIN);
  assert.equal(edge.MAX_CORPUS_ZIP_BYTES, MAX);
  assert.equal(web.CORPUS_SIZE_RANGE_LABEL, '200–800 KB');
  for (const size of [0, 1, 98304, MIN - 1, MIN, 500000, MAX, MAX + 1, 5242881]) {
    assert.equal(web.corpusSizeRefusal(size), edge.corpusSizeRefusal(size), `website and server agree at ${size} bytes`);
    assert.equal(web.corpusSizeRefusal(size) === null, size >= MIN && size <= MAX, `${size} bytes`);
  }
  const small = web.corpusSizeRefusal(98304);
  const large = web.corpusSizeRefusal(1048576);
  assert.match(small, /^Archive is 96\.0 KB; a corpus ZIP must be 200–800 KB\. Put about 60 cases/);
  assert.match(large, /^Archive is 1024\.0 KB; .* Split the cases into two ZIPs\.$/);
  assert.equal(edge.corpusSizeError(98304).httpStatus, 422);
  assert.equal(edge.corpusSizeError(98304).body.code, 'upload_too_small');
  assert.equal(edge.corpusSizeError(1048576).body.code, 'upload_too_large');

  // Browser queue: refused before hashing, and again on the final size after a repack.
  const prep = await bundle(tempRoot, 'src/features/uploads/uploadQueuePrep.model.ts', 'size-prep');
  const file = (n) => new File([new Uint8Array(n)], 'corpus.zip', { type: 'application/zip' });
  const queue = prep.buildProvisionalQueueItems([file(MIN - 1), file(MIN), file(MAX), file(MAX + 1)], MAX, MIN);
  assert.deepEqual(queue.map((q) => q.status), ['rejected_size', 'queued', 'queued', 'rejected_size']);
  const zone = await bundle(tempRoot, 'src/features/uploads/uploadZone.model.ts', 'size-zone');
  const empty = () => new Map();
  const preflight = zone.preflightQueueCandidates({
    itemsToRun: [{ id: 's', file: file(MIN - 1), status: 'queued' }, { id: 'ok', file: file(MIN), status: 'queued' }],
    minFileSizeBytes: MIN, maxFileSizeBytes: MAX, resolvedHashes: empty(), resolvedContentHashes: empty(),
    resolvedCaseRawHashes: empty(), resolvedDefects: empty(), resolvedSummaries: empty(), serverDuplicateReasons: empty(),
  });
  assert.equal(preflight.preflightPatches.get('s').status, 'rejected_size');
  assert.deepEqual(preflight.uploadableItems.map((i) => i.id), ['ok']);
  assert.match(read('src/components/UploadZone.tsx'), /minFileSizeBytes: MIN_CORPUS_ZIP_BYTES,\s+maxFileSizeBytes: MAX_CORPUS_ZIP_BYTES,/);
  assert.match(read('src/features/uploads/useUploadQueue.ts'), /buildProvisionalQueueItems\(incoming, config\.maxFileSizeBytes, config\.minFileSizeBytes\)/);
  assert.match(read('src/features/uploads/uploadPipeline.service.ts'), /minFileSizeBytes: config\.minFileSizeBytes,/);

  // Direct API upload.
  const api = await bundle(tempRoot, 'supabase/functions/corpus-upload/api_zip_body.ts', 'size-api');
  const post = (n) => api.readApiZipBody({
    req: new Request('https://x.test/', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: new Uint8Array(n) }),
  });
  assert.equal((await post(MIN - 1)).status, 422);
  assert.equal((await post(MAX + 1)).status, 413);
  // Refused before the body is read: it is read before the answer leaves, or the gateway answers 503.
  const { drainRefusedBody } = await bundle(tempRoot, 'supabase/functions/corpus-upload/drain_body.ts', 'size-drain');
  const declared = () => new Request('https://x.test/', { method: 'POST', headers: { 'Content-Type': 'application/zip', 'Content-Length': String(MAX + 1) }, body: new Uint8Array(MAX + 1) });
  let refusedReq = declared();
  const refused = await drainRefusedBody(refusedReq, await api.readApiZipBody({ req: refusedReq }));
  assert.equal(refused.status, 413);
  assert.equal(refusedReq.bodyUsed, true, 'the refused body was read');
  assert.equal((await drainRefusedBody(refusedReq, refused)).status, 413, 'a body already read is left alone');
  refusedReq = declared();
  await drainRefusedBody(refusedReq, new Response('ok'));
  assert.equal(refusedReq.bodyUsed, false, 'a success is not touched');
  assert.match(read('supabase/functions/corpus-upload/index.ts'), /await drainRefusedBody\(req, await handleRequest\(req, state\)\)/);
  assert.equal((await post(MIN)).rawBytes.length, MIN);
  const form = new FormData();
  form.set('file', file(MAX + 1));
  assert.equal((await api.readApiZipBody({ req: new Request('https://x.test/', { method: 'POST', body: form }) })).status, 413);

  // Signed CLI upload: the minimum is for everyone, over 800 KB only for an admin key.
  const signed = await bundle(tempRoot, 'supabase/functions/corpus-upload/signed_cli_upload.ts', 'size-signed');
  const prepare = (n, isAdmin) => signed.handleCliPrepareSignedUpload({}, { userId: 'u', isAdmin, uploadOnly: !isAdmin }, { file_size_bytes: n });
  assert.equal((await prepare(MIN - 1, true)).body.code, 'upload_too_small');
  assert.equal((await prepare(MIN - 1, false)).body.code, 'upload_too_small');
  assert.equal((await prepare(MAX + 1, false)).body.code, 'upload_too_large');
  assert.equal((await prepare(MAX + 1, true)).httpStatus, 400, 'an admin passes the size check and fails on the missing ids');
  const uid = '11111111-1111-4111-8111-111111111111';
  const removed = [];
  const commit = await signed.handleCliCommitSignedUpload(
    { isIndexReady: async () => true, statPendingObject: async () => ({ exists: true, sizeBytes: 5000 }), removeObject: async (p) => { removed.push(p); } },
    { userId: uid, isAdmin: true },
    { pending_path: `pending/${uid}/22222222-2222-4333-8444-555555555555.zip` },
    true
  );
  assert.equal(commit.body.code, 'upload_too_small', 'the stored size counts, not the declared one');
  assert.equal(removed.length, 1);

  // Database commit and batch gate.
  const sql = read(MIGRATION);
  assert.ok(read('supabase/schema.sql').includes(sql), 'schema.sql carries the migration verbatim');
  assert.match(sql, /BETWEEN 204800 AND 819200/);
  for (const text of [small, large]) assert.ok(sql.includes(text.split(' KB. ')[1]), 'the database gives the same advice');
  assert.match(read('static-suite/r12_batch_gate.py'), /MIN_CORPUS_ZIP_BYTES, MAX_CORPUS_ZIP_BYTES = 204_800, 819_200/);
}
