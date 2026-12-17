/**
 * Checks for creation-stage quality: the coaching model (focus areas, exemplar snapshots,
 * defect rates) and the SQL guarantees of the creation_quality migration (admin-only
 * curation and trends, anonymous exemplars, one threshold). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

async function load(tempRoot, rel, name) {
  const outfile = path.join(tempRoot, name);
  await esbuild({ entryPoints: [path.resolve(rel)], outfile, bundle: true, platform: 'node', format: 'esm' });
  return import(pathToFileURL(outfile).href);
}

export async function runCoachingChecks(tempRoot) {
  const m = await load(tempRoot, 'src/features/review/reviewCoaching.model.ts', 'coaching-model.mjs');
  const c = await load(tempRoot, 'src/features/review/review.constants.ts', 'coaching-constants.mjs');
  const g = await load(tempRoot, 'src/features/review/review.guidance.ts', 'coaching-guidance.mjs');

  // Guidance covers exactly the SQL error tags, each with a fix and a prompt rule.
  const pipeline = fs.readFileSync(path.resolve('supabase/migrations/20261217120000_review_pipeline.sql'), 'utf8');
  const tagBlock = pipeline.slice(pipeline.indexOf('private.case_review_error_tags()'), pipeline.indexOf(']::TEXT[]'));
  const sqlTags = [...tagBlock.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();
  assert.deepEqual(Object.keys(g.DEFECT_GUIDANCE).sort(), sqlTags, 'DEFECT_GUIDANCE keys must equal the SQL error tags');
  for (const [tag, v] of Object.entries(g.DEFECT_GUIDANCE)) {
    assert.ok(v.fix.length > 10 && v.promptRule.length > 10, `${tag} guidance is empty`);
  }

  // Focus areas keep order and counts, and drop unknown tags.
  const areas = m.focusAreas([{ tag: 'wrong_citation', count: 3 }, { tag: 'nope', count: 9 }, { tag: 'pii', count: 1 }]);
  assert.deepEqual(areas.map((a) => [a.tag, a.count]), [['wrong_citation', 3], ['pii', 1]]);
  assert.equal(areas[0].fix, g.DEFECT_GUIDANCE.wrong_citation.fix);

  // Exemplar snapshots: long exhibits cut, self-reported verdict removed, missing text kept null.
  const long = 'x'.repeat(c.EXEMPLAR_EXHIBIT_CHARS + 50);
  const snap = m.exemplarContent({
    caseId: 'k1', task: 't', language: 'bn', difficulty: '3', answer: 'a', selfReportedVerdict: 'approved',
    messages: [{ role: 'user', content: 'q', toolCalls: [] }],
    exhibits: [{ id: 'e1', title: null, text: long }, { id: 'e2', title: null, text: null }, { id: 'e3', title: null, text: 'short' }],
  });
  assert.equal(snap.selfReportedVerdict, null);
  assert.equal(snap.exhibits[0].text.length, c.EXEMPLAR_EXHIBIT_CHARS + 1);
  assert.equal(snap.exhibits[1].text, null);
  assert.equal(snap.exhibits[2].text, 'short');
  const read = m.readExemplarContent({ caseId: 'k1', messages: [{ role: 'user' }] });
  assert.equal(read.caseId, 'k1');
  assert.equal(read.messages[0].content, '');
  assert.deepEqual(read.exhibits, []);
  assert.equal(m.readExemplarContent(null).messages.length, 0);

  // Rates.
  assert.equal(m.defectRate(1, 4), 0.25);
  assert.equal(m.defectRate(0, 0), null);
  assert.equal(m.weeklyRateChange([{ reviewed: 4, defective: 1 }, { reviewed: 0, defective: 0 }, { reviewed: 2, defective: 1 }]), 0.25);
  assert.equal(m.weeklyRateChange([{ reviewed: 2, defective: 1 }]), null);
  assert.deepEqual(m.exemplarTasks([{ task: 'b' }, { task: 'a' }, { task: 'b' }]), ['b', 'a']);

  // SQL: verbatim in schema.sql, one threshold, admin-only curation, anonymous reads.
  const sql = fs.readFileSync(path.resolve('supabase/migrations/20261217170000_creation_quality.sql'), 'utf8');
  const schema = fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8');
  assert.equal(schema.includes(sql.trim()), true, 'schema.sql must contain the creation_quality migration verbatim');
  assert.match(sql, new RegExp(`SELECT ${c.EXEMPLAR_MIN_OVERALL}::NUMERIC`), 'exemplar threshold differs from EXEMPLAR_MIN_OVERALL');
  assert.equal(sql.includes('ALTER TABLE public.case_exemplars ENABLE ROW LEVEL SECURITY;'), true);
  assert.equal(sql.includes('REVOKE ALL ON public.case_exemplars FROM PUBLIC, anon, authenticated;'), true);
  for (const fn of ['list_exemplar_candidates', 'feature_exemplar', 'set_exemplar_active', 'defect_trends']) {
    const body = sql.slice(sql.indexOf(`FUNCTION public.${fn}(`));
    assert.match(body.slice(0, body.indexOf('$$;')), /NOT private\.is_current_user_admin\(\) THEN\s+RAISE EXCEPTION 'admin_only'/, `${fn} must be admin-only`);
  }
  const list = sql.slice(sql.indexOf('FUNCTION public.list_case_exemplars('));
  const listBody = list.slice(0, list.indexOf('$$;'));
  assert.equal(/upload_id|created_by/.test(listBody.slice(0, listBody.indexOf('LANGUAGE'))), false, 'list_case_exemplars must not return the upload or author');
}
