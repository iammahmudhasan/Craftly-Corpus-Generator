/**
 * Checks for training selection: the pure training model and the SQL guarantees
 * (admin-only, one rule source, defaults shared with the website). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

export async function runTrainingChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'training-model.mjs');
  await esbuild({
    entryPoints: [path.resolve('src/features/training/training.model.ts')],
    outfile, bundle: true, platform: 'node', format: 'esm',
  });
  const m = await import(pathToFileURL(outfile).href);
  const cOut = path.join(tempRoot, 'training-constants.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/training/training.constants.ts')], outfile: cOut, bundle: true, platform: 'node', format: 'esm' });
  const c = await import(pathToFileURL(cOut).href);

  const ok = c.DEFAULT_TRAINING_POLICY;
  assert.equal(m.policyError(ok), null);
  assert.match(m.policyError({ ...ok, min_overall: 6 }), /between 1 and 5/);
  assert.match(m.policyError({ ...ok, formats: [] }), /format/);
  assert.match(m.policyError({ ...ok, tier_weights: { ...ok.tier_weights, new: 1.5 } }), /Weights/);
  assert.deepEqual(m.toggleIn(['a', 'b'], 'a'), ['b']);
  assert.deepEqual(m.toggleIn(['a'], 'b'), ['a', 'b']);
  assert.equal(m.describeReason('flagged_archive'), 'Flagged by review');
  assert.equal(m.describeReason('some_new_reason'), 'some new reason');
  // Archives held back as a whole (docs/decisions/0085): each once, and the plan says why.
  const held = fs.readFileSync('supabase/migrations/20270103140000_training_held_archives.sql', 'utf8');
  const numbers = [...held.matchAll(/ARRAY\[\s([\d,\s]+)\]/g)].flatMap((g) => g[1].split(',').map(Number));
  assert.equal(numbers.length, 380);
  assert.equal(new Set(numbers).size, 380);
  assert.match(held, /WHEN b\.held THEN 'held_for_quality'/);
  assert.equal(m.describeReason('held_for_quality'), 'Held back for quality');
  assert.equal(m.manifestFilename({ name: 'SFT run #3!', created_at: '2026-12-17T04:30:00Z' }), 'training-manifest-2026-12-17-sft-run-3.json');
  const doc = m.buildManifestDocument(
    { id: 'e1', name: 'n', created_at: 't', policy: ok, archive_count: 2, summary: {} },
    [{ corpus_seq: 9 }, { corpus_seq: 2 }]
  );
  assert.deepEqual(doc.items.map((i) => i.corpus_seq), [2, 9]);
  assert.deepEqual(Object.keys(doc.export).sort(), ['archive_count', 'created_at', 'id', 'name', 'policy']);

  // SQL: in schema.sql verbatim, admin-only, and defaults equal the website's.
  const sql = fs.readFileSync(path.resolve('supabase/migrations/20261217150000_training_selection.sql'), 'utf8');
  const schema = fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8');
  assert.equal(schema.includes(sql.trim()), true, 'schema.sql must contain the training_selection migration verbatim');
  for (const table of ['training_exports', 'training_export_items']) {
    assert.equal(sql.includes(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`), true, `${table} RLS`);
    assert.equal(sql.includes(`REVOKE ALL ON public.${table} FROM PUBLIC, anon, authenticated;`), true, `${table} revoke`);
  }
  assert.equal((sql.match(/NOT private\.is_current_user_admin\(\) THEN/g) || []).length, 2, 'preview and export are admin-only');
  assert.equal(sql.includes("REVOKE ALL ON FUNCTION private.training_archive_plan(JSONB) FROM PUBLIC, anon, authenticated;"), true);
  assert.equal(sql.includes(`COALESCE((v ->> 'min_overall')::NUMERIC, ${ok.min_overall})`), true, 'min_overall default differs');
  assert.equal(sql.includes(`ELSE ARRAY[${ok.unreviewed_tiers.map((t) => `'${t}'`).join(', ')}] END`), true, 'tier default differs');
  assert.equal(sql.includes(`ELSE ARRAY[${ok.formats.map((f) => `'${f}'`).join(', ')}] END`), true, 'format default differs');
  const w = ok.tier_weights;
  assert.equal(sql.includes(`jsonb_build_object('trusted', ${w.trusted.toFixed(1)}, 'standard', ${w.standard}, 'new', ${w.new}, 'at_risk', ${w.at_risk})`), true, 'tier weight defaults differ');

  // Copies stay out (docs/decisions/0067); the SQL itself runs in CI job `schema` (training-copies.sql).
  assert.equal(m.describeReason('templated_copy'), 'Copy of an earlier case');
  const copies = fs.readFileSync(path.resolve('supabase/migrations/20270101060000_training_drops_copies.sql'), 'utf8');
  assert.equal(schema.includes(copies.trim()), true, 'schema.sql must contain the training_drops_copies migration verbatim');
  assert.equal(copies.includes('REVOKE ALL ON private.case_copies FROM PUBLIC, anon, authenticated;'), true);

  // CLI pages a frozen export; it never re-implements the rule.
  const cli = fs.readFileSync(path.resolve('supabase/functions/corpus-cli/training.ts'), 'utf8');
  assert.equal(cli.includes("from('training_export_items')"), true);
  assert.equal(/case_quality|contributor_review_quality|final_verdict/.test(cli), false, 'CLI must not duplicate the selection rule');
}
