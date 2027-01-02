// The Department page (docs/decisions/0030): what each person sees first, and the rules behind joining.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export async function runDepartmentChecks(tempRoot, access) {
  const outfile = path.join(tempRoot, 'departmentsModel.mjs');
  await build({ entryPoints: [path.resolve('src/features/departments/departments.model.ts')], bundle: true, platform: 'node', format: 'esm', outfile });
  const model = await import(pathToFileURL(outfile).href);

  assert.deepEqual(access.resolveDepartmentAccess({ profile: { department: 'HR', position_title: 'Interim CEO' } }), { isCeo: true, assignedDepartment: 'human_resources', positionTitle: 'Interim CEO' });
  assert.equal(access.resolveDepartmentAccess({ profile: { is_ceo: false, position_title: 'Contributor' } }).positionTitle, 'Member');

  const seen = (o) => model.firstView({ can_manage: false, my_unit: null, ...o });
  assert.equal(seen({ can_manage: true, my_unit: 'finance' }), 'all');
  assert.equal(seen({ my_unit: 'marketing' }), 'marketing');
  assert.equal(seen({}), 'join', 'somebody without a department chooses one');
  assert.equal(model.unitLabel('public_relations'), 'Public Relations');

  const item = (title, status, created_at) => ({ title, status, created_at, resource_type: 'blockers' });
  assert.deepEqual(model.sortItems([item('done', 'solved', '9'), item('old', 'open', '1'), item('new', 'open', '2')]).map((i) => i.title), ['new', 'old', 'done']);
  assert.match(model.handbookProblem({ name: 'a.docx', size: 5 }), /PDF/);
  assert.match(model.handbookProblem({ name: 'a.pdf', size: 21 * 1024 * 1024 }), /20 MB/);
  assert.equal(model.handbookProblem({ name: 'A.PDF', size: 5 }), null);
  assert.equal(model.handbookPath('finance'), 'finance/handbook.pdf', 'the storage rules read the first folder');

  const sql = fs.readFileSync(path.resolve('supabase/migrations/20261223000000_department_page.sql'), 'utf8');
  assert.equal(fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8').includes(sql.trim()), true, 'schema.sql must contain the department_page migration verbatim');
  assert.equal((sql.match(/IF cardinality\(v_to\) > 0 THEN/g) || []).length, 2, 'nobody to tell must not mean everybody');
  assert.match(sql, /my_led_unit[\s\S]*?'aal2'/, 'a chief changes things only after the second step');
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS one_waiting_department_request/);
  assert.equal(/department_shift_requests FOR (INSERT|UPDATE|DELETE)/.test(sql), false, 'requests change only through the functions');
  assert.equal(/DELETE FROM|TRUNCATE|DROP TABLE/.test(sql), false, 'no data is removed');

  // Engineering & Research (docs/decisions/0087): every position has a book, and the migration places and removes nobody.
  const sixth = fs.readFileSync(path.resolve('supabase/migrations/20270103160000_engineering_research.sql'), 'utf8');
  assert.ok(fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8').includes(sixth.trim()), 'schema.sql must contain the engineering_research migration verbatim');
  const keys = [...sixth.matchAll(/\('(engineering_research_[a-z_]+)', '([^']+)'/g)];
  assert.equal(keys.length, 7);
  const index = fs.readFileSync(path.resolve('src/features/handbooks/handbooks.index.ts'), 'utf8');
  for (const [, key, title] of keys) assert.ok(index.includes(`key: '${key}', title: '${title}'`), `${key} needs a handbook`);
  assert.doesNotMatch(sixth, /org_members|DELETE|DROP TABLE|TRUNCATE/);
  assert.equal(model.unitLabel('engineering_research'), 'Engineering & Research');

  // The old page showed invented people, scores and projects.
  const dir = path.resolve('src/features/departments');
  const src = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  assert.equal(/performanceScore|applicationScore|Math\.random/.test(src), false);
}
