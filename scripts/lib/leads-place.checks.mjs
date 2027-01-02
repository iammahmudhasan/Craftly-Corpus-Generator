// Requests to join go to the chief and the head of the department (docs/decisions/0044): what can be asked for,
// whom it is with, and that a chief can give a working position of the own department and nothing else.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

export async function runLeadsPlaceChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'leadsPlace.mjs');
  await build({ entryPoints: [path.resolve('src/features/departments/departments.model.ts')], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
  const model = await import(pathToFileURL(outfile).href);

  const options = (o, intern = false) => model.joinOptions({ my_unit: null, my_team: null, led_unit: null, ...o }, intern).map((x) => x.team ?? x.department);
  assert.deepEqual(options({}), ['operations', 'security', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research']);
  assert.deepEqual(options({ my_unit: 'operations' }).slice(0, 2), ['security', 'marketing'], 'from Operations into its Security Team');
  assert.equal(options({ my_unit: 'operations', my_team: 'security' }).includes('security'), false);
  assert.deepEqual(options({ my_unit: 'operations', led_unit: 'operations' }, true)[0], 'marketing', 'no internship where they lead');
  assert.equal(model.withWhom([]), 'the CEO');
  assert.equal(model.withWhom([{ name: 'A' }, { name: 'B' }]), 'A and B');
  const line = (r) => model.requestLine({ to_department: 'operations', from_department: null, team: null, as_intern: false, title: null, ...r });
  assert.equal(line({ team: 'security' }), 'Operations, Specialized Security Team');
  assert.equal(line({ from_department: 'marketing' }), 'Marketing to Operations');
  assert.equal(line({ as_intern: true, from_department: 'finance', title: 'Accountant' }), 'Internship in Operations, next to Accountant');

  const sql = read('supabase/migrations/20261226040000_leads_place.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql must contain the leads_place migration verbatim');
  const body = (name) => sql.slice(sql.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`)).split('\n$$;')[0];

  // One rule for whom a request is with; it needs the second step and the signature.
  assert.match(body('private.join_request_leads'), /c\.level IN \('chief', 'head'\) AND NOT c\.side[\s\S]*c\.branch = p_branch[\s\S]*conduct_signed\(c\.user_id\)[\s\S]*mfa_factors/);
  for (const name of ['public.place_applicant', 'public.decline_department_request', 'public.department_overview', 'public.workspace_today', 'public.request_department']) {
    assert.match(body(name), /private\.join_request_leads\(/, name);
  }
  // Only working positions of the own department, whatever the page sends.
  assert.match(body('private.led_position'), /p\.department = p_unit AND p\.level = 'staff'/);
  for (const name of ['public.place_applicant', 'public.change_staff_position']) {
    assert.match(body(name), /v_unit TEXT := \(SELECT private\.my_led_unit\(\)\);\s+v_key TEXT := private\.led_position\(p_position_key, v_unit\);/, name);
    assert.doesNotMatch(body(name), /org_begin_change/, name);
  }
  assert.match(body('public.place_applicant'), /org_members WHERE user_id = v_ask\.requester_id FOR UPDATE;[\s\S]*r\.id = p_request FOR UPDATE;[\s\S]*'pending'/, 'two answers at once: the second is told');
  const women = fs.readFileSync('supabase/migrations/20261226050000_womens_requests.sql', 'utf8');
  assert.ok(fs.readFileSync('supabase/schema.sql', 'utf8').includes(women));
  assert.match(women, /p_branch = 'female' AND NOT EXISTS \(SELECT 1 FROM able w WHERE w\.level = 'chief' AND w\.branch = 'female'\)/, "men answer women's requests only while there is no female chief");
  assert.match(women, /REVOKE ALL ON FUNCTION private\.join_request_leads/);

  // The way of the CEOs is unchanged, and what gives positions cannot be called from outside.
  for (const name of ['public.set_member_position', 'public.set_member_internship']) assert.match(body(name), /private\.org_begin_change\(p_user_id\)/, name);
  for (const name of ['place_member', 'place_intern', 'led_position', 'join_request_leads', 'names_of', 'my_security_side']) {
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION private\\.${name}\\([^;]*FROM PUBLIC, anon, authenticated;`), name);
  }
  assert.equal(/DELETE FROM|TRUNCATE|DROP TABLE|DROP COLUMN/.test(sql), false, 'no data is removed');
}
