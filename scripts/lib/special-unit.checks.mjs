// Who sees the unit outside the departments (docs/decisions/0048): hidden in what the server answers,
// no name of it in the website, and the Code of Conduct says what Craftly watches.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

async function load(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, `${name}.mjs`);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

export async function runSpecialUnitChecks(tempRoot) {
  const sql = read('supabase/migrations/20261227010000_special_unit_seen_by.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql must contain the special_unit_seen_by migration verbatim');
  const body = (name) => sql.slice(sql.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`)).split('\n$$;')[0];
  assert.match(body('private.write_position_title'), /WHEN s\.special = 'intelligence' THEN 'Member'/);
  assert.match(body('public.org_chart'), /AND NOT v_sees THEN 'member'/);
  assert.match(body('public.org_chart'), /WHERE v_sees OR p\.unit IS DISTINCT FROM 'intelligence'/);
  assert.match(body('public.department_overview'), /1000 WHERE \(SELECT private\.sees_special_unit\(\)\)/);
  assert.match(sql, /p\.level IN \('ceo', 'member'\) THEN 'org:members:'/, 'in the Members room like any Member');
  assert.match(sql, /REVOKE ALL ON private\.org_unit_members FROM PUBLIC, anon, authenticated;/);
  assert.match(body('public.publish_conduct'), /IF v_version > 1 THEN\s+PERFORM public\.record_user_notifications\(NULL/);

  // The website learns the unit from the database and carries no name for it.
  const files = fs.readdirSync('src', { recursive: true }).filter((f) => /\.tsx?$/.test(f));
  assert.deepEqual(files.filter((f) => /intelligence (unit|team)|'intelligence'/i.test(read(path.join('src', f)))), []);
  const people = await load(tempRoot, 'src/features/people/people.model.ts', 'specialPeople');
  const pos = (key, over) => ({ key, title: key, level: 'member', department: null, team: null, unit: null, single_seat: false, ...over });
  assert.deepEqual(people.specialAreas([pos('member'), pos('s', { unit: 'security', department: 'operations', team: 'S' })]), []);
  assert.deepEqual(people.specialAreas([pos('a', { unit: 'x', team: 'X' }), pos('b', { unit: 'x', team: 'X' })]), [{ area: 'x', name: 'X' }]);

  const { CONDUCT_DRAFT, CONDUCT_DRAFT_OF } = await load(tempRoot, 'src/features/conduct/conduct.draft.ts', 'specialDraft');
  assert.equal(CONDUCT_DRAFT_OF, 2);
  assert.match(CONDUCT_DRAFT, /Craftly monitors how its accounts, systems and data are used/);
  assert.doesNotMatch(CONDUCT_DRAFT, /may read them/, 'chats are encrypted, so the text must not say they can be read');
  const { changedLines } = await load(tempRoot, 'src/features/conduct/conduct.model.ts', 'specialConduct');
  assert.deepEqual(changedLines('## A\n- one', '## A\n- one\n- two\n'), ['two']);
}
