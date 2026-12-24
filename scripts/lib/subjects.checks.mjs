// Subjects of the batches (docs/decisions/0052): the neediest first, the line the prompt knows, closed tables.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

export async function runSubjectChecks(tempRoot) {
  const sql = read('supabase/migrations/20261229020000_corpus_subjects.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql must contain the corpus_subjects migration verbatim');
  for (const table of ['corpus_subjects', 'corpus_subject_choices']) assert.match(sql, new RegExp(`REVOKE ALL ON public\\.${table} FROM PUBLIC, anon, authenticated`));
  assert.match(sql, /v_user <> v_me AND NOT v_admin/, 'a member chooses only for themselves');
  assert.doesNotMatch(sql, /DELETE FROM/, 'an earlier choice stays');

  const outfile = path.join(tempRoot, 'subjectsModel.mjs');
  await build({ entryPoints: [path.resolve('src/features/subjects/subjects.model.ts')], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
  const { neediestFirst, subjectLine } = await import(pathToFileURL(outfile).href);
  const subject = (key, people, archives) => ({ key, name: 'Law and rights', name_bn: 'আইন ও অধিকার', covers: 'Acts, rules', people: Array(people).fill({ id: 'x', name: 'X' }), archives });
  const list = [subject('a', 2, 0), subject('b', 0, 9), subject('c', 0, 3), subject('d', 0, 3)];
  assert.deepEqual(neediestFirst(list).map((s) => s.key), ['c', 'd', 'b', 'a']);
  const line = subjectLine(list[0]);
  assert.equal(line, 'Subject: Law and rights (আইন ও অধিকার). It covers: Acts, rules.');
  const prompt = read('public/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md');
  assert.ok(prompt.includes('a line that starts with `Subject:`') && line.startsWith('Subject:'), 'the prompt knows the line members paste');
}
