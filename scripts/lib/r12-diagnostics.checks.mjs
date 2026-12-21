/**
 * Checks for the R12 gate fixes found in upload diagnostics: calc reads lists and
 * tuples the way Python does and drops only thousands separators, and a library
 * exhibit (doc_id) whose own path is not shipped is read from the shared library.
 * Both the browser and the server copies are tested. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

async function load(tempRoot, rel, name) {
  const outfile = path.join(tempRoot, name);
  await build({ entryPoints: [path.resolve(rel)], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

function checkCalc(evalCalc, where) {
  const ok = {
    'sum([1,2,3])': 6,
    'min((4,2,9))': 2,
    'max([3, 7.5])': 7.5,
    '(2+3)*4': 20,
    '((1+2))*2': 6,
    'int(7.9)': 7,
    // calc rounds the decimal as written, ties to even (prompt R1; same as the replay check).
    'round(2.345, 2)': 2.34,
    'round(2.675, 2)': 2.68,
    '12,500+36,50,000': 3662500,
    '1,234,567*2': 2469134,
    '১২,৫০০ + ৫০০': 13000,
  };
  for (const [expr, want] of Object.entries(ok)) assert.equal(evalCalc(expr), want, `${where}: ${expr}`);
  for (const expr of ['(225 * 1920, 152 * 4100)', '[5]']) {
    assert.throws(() => evalCalc(expr), /not one number/, `${where}: ${expr} must be refused, not cut to its first item`);
  }
}

export async function runR12DiagnosticsChecks(tempRoot) {
  const web = await load(tempRoot, 'src/features/r12/r12.receipts.ts', 'r12-receipts-web.mjs');
  const edge = await load(tempRoot, 'supabase/functions/corpus-upload/r12_receipts.ts', 'r12-receipts-edge.mjs');
  checkCalc(web.safeEvalCalcExpr, 'browser');
  checkCalc(edge.safeEvalCalcExpr, 'server');

  const ex = await load(tempRoot, 'src/features/r12/r12.exhibits.ts', 'r12-exhibits-web.mjs');
  const enc = new TextEncoder();
  const libText = 'Decimal module reference. '.repeat(20);
  const store = {
    docsById: new Map([['lib_decimal', { doc_id: 'lib_decimal', path: 'library/decimal_ref.txt', licence: 'psf-2.0', source_url: 'https://docs.python.org/3/library/decimal.html', first_public_at: '2025-01-01' }]]),
  };
  const run = (exhibit, members) =>
    ex.validateCaseExhibitsAndDiscovery({
      cid: 'r6ab4c-0001',
      task: 'documents.read',
      caseRecord: { messages: [{ role: 'user', content: 'q' }], exhibits: [exhibit] },
      members,
      toolCallsById: new Map(),
      toolResults: [],
      counters: {},
      libraryStore: store,
    }).catch((e) => ({ error: String(e) }));
  const libOnly = new Map([['library/decimal_ref.txt', enc.encode(libText)]]);
  const base = { exhibit_id: 'e2', doc_id: 'lib_decimal', kind: 'document', first_visible_turn: 1, invented: false };

  let r = await run({ ...base, path: 'exhibits/r6ab4c-0001/decimal_ref.txt' }, libOnly);
  assert.equal(r.error, null, 'a doc_id exhibit falls back to the shared library file');
  assert.equal(r.exhibitTexts.get('e2'), libText);
  r = await run({ ...base, path: 'exhibits/r6ab4c-0001/decimal_ref.txt' }, new Map([...libOnly, ['exhibits/r6ab4c-0001/decimal_ref.txt', enc.encode(libText)]]));
  assert.doesNotMatch(String(r.error), /missing file/, 'a shipped per-case copy of a library doc is accepted');
  r = await run({ ...base, doc_id: 'lib_unknown' }, libOnly);
  assert.match(String(r.error), /unknown library doc_id/, 'an unknown doc_id is still refused');
  r = await run({ exhibit_id: 'e3', kind: 'document', first_visible_turn: 1, path: 'exhibits/r6ab4c-0001/missing.txt' }, libOnly);
  assert.match(String(r.error), /file missing/, 'a plain exhibit must still ship its file');
}
