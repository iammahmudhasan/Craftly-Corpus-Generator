/**
 * The 21 Dec batch rules (tools.result_without_call, check.answer_fails_own_check): the edge
 * copy is identical, both groundings call it, and the TypeScript rule gives the shared
 * fixture's answers (static-suite/test_own_check.py runs the same fixture in Python).
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const read = (p) => fs.readFileSync(p, 'utf8');

export async function runOwnCheckChecks(tempRoot) {
  assert.equal(read('src/features/r12/r12.ownCheck.ts'), read('supabase/functions/corpus-upload/r12_own_check.ts'), 'edge copy is identical');
  assert.match(read('src/features/r12/r12.grounding.ts'), /const ownCheckError = validateOwnCheck\(cid, c\);/);
  assert.match(read('supabase/functions/corpus-upload/r12_grounding.ts'), /const ownCheckError = validateOwnCheck\(cid, c\);/);
  assert.match(read('static-suite/r12_validator.py'), /own_err = validate_own_check\(cid, c\)/);

  const out = path.join(tempRoot, 'r12OwnCheck.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/r12/r12.ownCheck.ts')], outfile: out, bundle: true, platform: 'node', format: 'esm' });
  const mod = await import(pathToFileURL(out).href);
  const rows = JSON.parse(read('static-suite/fixtures/own_check_cases.json'));
  assert.ok(rows.length >= 10);
  for (const row of rows) {
    const err = mod.validateOwnCheck('t-1', row.case);
    if (row.error === null) assert.equal(err, null, row.name);
    else assert.ok(err && err.includes(row.error), `${row.name}: ${err}`);
  }

  // calc's round() is the prompt's: the decimal as written, ties to even, in both runtimes.
  assert.equal(read('src/features/r12/r12.receipts.ts'), read('supabase/functions/corpus-upload/r12_receipts.ts'));
  const recOut = path.join(tempRoot, 'r12ReceiptsRound.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/r12/r12.receipts.ts')], outfile: recOut, bundle: true, platform: 'node', format: 'esm' });
  const rec = await import(pathToFileURL(recOut).href);
  for (const [expr, want] of [['round(2.675, 2)', 2.68], ['round(2.5)', 2], ['round(3.5)', 4], ['round(-2.5)', -2]]) {
    assert.equal(rec.safeEvalCalcExpr(expr), want, expr);
  }
}
