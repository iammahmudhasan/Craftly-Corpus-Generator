/**
 * A batch_id is a label, not an identity (ADR 0060): two different batches with the same one are
 * both stored, in the browser, the API and the signed CLI upload; the same file or the same cases
 * are still refused. Templated work reaches diagnostics as a rule rejection, and the checker gives
 * the same shape keys as the website. The SQL runs in CI job `schema` (batch-label.sql).
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

export async function runBatchLabelChecks(tempRoot) {
  const bundle = async (entry, name) => {
    const outfile = path.join(tempRoot, name);
    await build({ entryPoints: [path.resolve(entry)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
    return import(pathToFileURL(outfile).href);
  };

  const { classifyIncomingFilesByHash } = await bundle('src/features/uploads/uploadDedupe.model.ts', 'labelDedupe.mjs');
  const zip = (n, over = {}) => ({
    id: n, file: {}, name: `${n}.zip`, size: 300_000, type: 'application/zip', sha256: n.repeat(64), contentSha256: null,
    v21BatchId: 'pilot-60-01', v21CaseRawHashes: [`${n}-case`], ...over,
  });
  assert.deepEqual(
    classifyIncomingFilesByHash([zip('a'), zip('b'), zip('c'), zip('d', { v21CaseRawHashes: ['a-case'] }), zip('a')]).map((c) => c.status),
    ['queued', 'queued', 'queued', 'skipped_duplicate', 'skipped_duplicate'],
    'the same label is fine; the same cases or the same file are not'
  );

  const diag = await bundle('src/features/uploads/uploadDiagnostics.model.ts', 'labelDiag.mjs');
  const item = (id, reason) => ({ id, file: { name: `${id}.zip`, size: 1 }, status: 'skipped_duplicate', reason });
  const groups = diag.groupFailedQueueItems(
    [item('1', 'Templated cases: 12 of 60 cases repeat'), item('2', 'Templated cases: 20 of 60 cases repeat'), item('3', 'Already uploaded (duplicate ZIP file)')],
    new Set(), '0'
  );
  assert.equal(groups.length, 1, 'templated refusals form one report; a real duplicate forms none');
  assert.equal(diag.classifyFailureCode('Templated cases: 12 of 60 cases repeat'), 'templated_cases');
  assert.match(JSON.stringify(groups[0]), /"kind":"content"/);

  const http = await bundle('supabase/functions/corpus-upload/upload_http.ts', 'labelHttp.mjs');
  const own = http.ownBatchKey('x'.repeat(128), 'f'.repeat(64));
  assert.ok(http.SAFE_BATCH_ID_REGEX.test(own) && own.endsWith('-ffffffff'), 'the second key is valid, also for the longest label');

  // The signed CLI upload: another file with a known label goes on, the same file answers as stored.
  const cli = await bundle('supabase/functions/corpus-upload/signed_cli_upload.ts', 'labelCli.mjs');
  const prepare = (stored) => cli.handleCliPrepareSignedUpload(
    {
      isIndexReady: async () => true, findIndexedBatch: async () => stored, findDuplicateUpload: async () => null,
      createSignedUploadUrl: async (p) => ({ signedUrl: `https://x/${p}`, token: 't' }), randomUuid: () => '11111111-2222-4333-8444-555555555555',
    },
    { userId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', isAdmin: true },
    { original_filename: 'corpus.zip', file_size_bytes: 300_000, batch_id: 'pilot-60-01', source_sha256: 'a'.repeat(64) }
  );
  const row = (batch_id, source_sha256) => ({ batch_id, source_sha256, receipt: {}, published_corpus_seq: 7 });
  assert.equal((await prepare(row('pilot-60-01', 'b'.repeat(64)))).body.ok, true);
  for (const id of ['pilot-60-01', 'pilot-60-01-aaaaaaaa']) {
    assert.equal((await prepare(row(id, 'a'.repeat(64)))).body.code, 'already_indexed', id);
  }
  for (const f of ['api_zip_screen.ts', 'signed_cli_upload.ts']) {
    assert.match(read(`supabase/functions/corpus-upload/${f}`), /screened\.batch_id = ownKey;/, `${f} commits under its own key`);
  }

  const { shapeKeys } = await bundle('src/features/r12/r12.caseShape.ts', 'labelShape.mjs');
  for (const c of JSON.parse(read('static-suite/fixtures/case_shape_cases.json')).cases) {
    assert.deepEqual(shapeKeys(c.question, c.answer), c.keys, c.question);
  }

  const sql = read('supabase/migrations/20270101010000_batch_id_is_a_label.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql holds the migration verbatim');
  console.log('PASS: A batch_id is a label: different batches may share one (ADR 0060)');
}
