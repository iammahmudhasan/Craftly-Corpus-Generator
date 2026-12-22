// Interns (docs/decisions/0034): who can be one, whose work it is, and that nobody is permanent by accident.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export async function runInternChecks(tempRoot) {
  const load = async (entry, name) => {
    const outfile = path.join(tempRoot, `${name}.mjs`);
    await build({ entryPoints: [path.resolve(entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
    return import(pathToFileURL(outfile).href);
  };
  const model = await load('src/features/people/people.model.ts', 'internPeople');
  const pos = (key, level, department, single_seat = false) => ({ key, title: key, level, department, team: null, single_seat });
  const chief = pos('cmo', 'chief', 'marketing', true);
  const writer = pos('writer', 'staff', 'marketing');
  const lead = pos('lead', 'staff', 'operations', true);
  const accountant = pos('accountant', 'staff', 'finance');
  const chart = { positions: [chief, writer, lead, accountant], people: [] };
  assert.deepEqual(chart.positions.filter(model.canIntern).map((p) => p.key), ['writer', 'accountant']);
  assert.deepEqual(model.sidePositions(chart, chief).map((p) => p.key), ['accountant'], 'a chief is no intern in the own department');
  assert.deepEqual(model.sidePositions(chart, writer).map((p) => p.key), ['accountant']);
  assert.equal(model.mayInternBeside({ intern: true }, writer), false);
  assert.equal(model.mayInternBeside({ intern: false }, writer), true);
  const choice = { positionKey: 'writer', branch: 'male', interim: false, intern: null };
  assert.match(model.choiceProblem(chart, choice, 'x'), /intern or permanent/);
  assert.equal(model.choiceProblem(chart, { ...choice, intern: true }, 'x'), null);
  assert.equal(model.choiceProblem(chart, { ...choice, positionKey: 'cmo' }, 'x'), null);

  const work = await load('src/features/workspace/workSection.model.ts', 'internWork');
  assert.deepEqual(work.twoPositions('Accountant + Intern HR Generalist'), { own: 'Accountant', intern: 'Intern HR Generalist' });
  assert.equal(work.twoPositions('Intern Accountant'), null);

  const sql = fs.readFileSync(path.resolve('supabase/migrations/20261223040000_interns.sql'), 'utf8');
  assert.equal(fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8').includes(sql.trim()), true, 'schema.sql must contain the interns migration verbatim');
  const body = (name) => sql.slice(sql.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`)).split('\n$$;')[0];
  for (const name of ['public.set_member_position', 'public.set_member_internship', 'public.dismiss_member']) assert.match(body(name), /private\.org_begin_change\(p_user_id\)/, name);
  assert.match(body('private.stamp_work_request'), /NEW\.as_intern := COALESCE\(NEW\.as_intern, false\) AND \(SELECT private\.my_internship_department\(\)\) IS NOT NULL/);
  assert.match(body('private.led_intern_ids'), /'aal2'/);
  assert.match(sql, /NOT as_intern AND submitted_by = ANY \(\(SELECT private\.led_member_ids\(\)\)/, 'the own chief does not review internship work');
  assert.match(sql, /REVOKE ALL ON private\.org_seats FROM PUBLIC, anon, authenticated;/);

  const rooms = fs.readFileSync(path.resolve('supabase/migrations/20261223050000_intern_rooms.sql'), 'utf8');
  assert.equal(fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8').includes(rooms.trim()), true, 'schema.sql must contain the intern rooms verbatim');
  assert.match(rooms, /p\.level IN \('chief', 'head', 'staff'\) AND NOT m\.intern THEN 'org:dept:'/, 'an intern does not read the room of the department');
  assert.match(rooms, /p\.unit = 'security' AND NOT m\.intern/, 'nor the Security room');
  const chat = await load('src/lib/workspaceChat.ts', 'internChat');
  assert.equal(chat.mapChatUnits([{ unit_key: 'org:interns:finance:male', members: [] }])[0].label, 'Finance interns');
}
