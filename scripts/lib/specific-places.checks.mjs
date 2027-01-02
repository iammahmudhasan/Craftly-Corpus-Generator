/**
 * Specific places (docs/decisions/0088): a position keeps its name, and under it each place has its own area of work.
 * The website asks for the area where a position has areas, counts places the way the page shows them, sends the area
 * only when one was chosen (so an older page still works), and lets the Head of Engineering & Research review work.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');
const fnBody = (sql, name) => {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`);
  assert.ok(start >= 0, `${name} is defined`);
  return sql.slice(start, sql.indexOf('$$;', sql.indexOf('AS $$', start)) + 3);
};

async function load(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, `${name}.mjs`);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

export async function runSpecificPlacesChecks(tempRoot) {
  const sql = read('supabase/migrations/20270104090000_specific_places.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql must contain the specific_places migration verbatim');
  assert.doesNotMatch(sql, /DELETE FROM public\.org_positions|DROP TABLE/, 'a closed position is kept, never deleted');
  assert.match(sql, /REVOKE ALL ON public\.org_areas FROM PUBLIC, anon, authenticated/, 'areas are read through the functions only');
  assert.match(fnBody(sql, 'public.add_org_area'), /IF NOT \(SELECT private\.is_current_user_ceo\(\)\) THEN/, 'only a CEO adds an area');
  for (const name of ['public.set_member_position', 'public.set_member_internship', 'public.place_applicant', 'public.change_staff_position']) {
    assert.match(fnBody(sql, name), /p_area_key TEXT DEFAULT NULL\)/, `${name}: an older page that sends no area still works`);
  }
  assert.match(fnBody(sql, 'private.check_org_place'), /This position is closed/, 'nobody is placed in a closed position');
  assert.match(sql, /ALTER TABLE public\.org_members ENABLE TRIGGER trg_org_members_settle;/, 'the move turns the settle trigger back on');
  const moves = sql.slice(sql.indexOf('WITH moves (old_key, new_key, area_key) AS (VALUES'), sql.indexOf('SELECT mv.old_key AS closing'));
  assert.equal((moves.match(/^\s+\('\w+', '\w+', (NULL|'\w+')\)/gm) ?? []).length, 34, 'the 34 closed positions each name the position that took over');

  const people = await load(tempRoot, 'src/features/people/people.model.ts', 'placesPeopleModel');
  const pos = (key, level, single_seat, department = 'engineering_research') => ({ key, title: key, level, department, team: null, single_seat });
  const chart = {
    can_manage: true,
    positions: [
      pos('engineering_research_chief', 'chief', true), pos('engineering_research_ai_engineer', 'staff', false),
      pos('engineering_research_product_manager', 'staff', false), pos('engineering_research_member', 'staff', false),
      { ...pos('operations_security_team_member', 'staff', false, 'operations'), unit: 'security' },
    ],
    areas: [
      { key: 'ai__assistant', position_key: 'engineering_research_ai_engineer', title: 'Craftly Alphabet assistant' },
      { key: 'ai__agents', position_key: 'engineering_research_ai_engineer', title: 'Office agents and their limits' },
    ],
    people: [
      { id: 'a', name: 'Rahim', avatar_url: null, position_key: 'engineering_research_chief', branch: 'male', interim: false },
      { id: 'b', name: 'Karim', avatar_url: null, position_key: 'engineering_research_chief', branch: 'female', interim: false },
      { id: 'c', name: 'Sadia', avatar_url: null, position_key: 'engineering_research_ai_engineer', area_key: 'ai__agents', branch: 'female', interim: false },
      { id: 'd', name: 'Nabil', avatar_url: null, position_key: 'engineering_research_ai_engineer', area_key: null, branch: 'male', interim: false },
      { id: 'e', name: 'Tania', avatar_url: null, position_key: 'engineering_research_member', branch: 'female', interim: false },
    ],
  };
  assert.deepEqual(people.workAreasOf(chart, 'engineering_research_ai_engineer').map((a) => a.key), ['ai__assistant', 'ai__agents']);
  assert.deepEqual(people.workAreasOf(chart, 'engineering_research_product_manager'), [], 'a single place has no areas');
  assert.deepEqual(people.workAreasOf({ ...chart, areas: undefined }, 'engineering_research_ai_engineer'), [], 'an older server sends no areas');
  assert.equal(people.workAreaTitle(chart, 'ai__agents'), 'Office agents and their limits');
  assert.equal(people.workAreaTitle(chart, null), null);
  // Places: chief on both sides 2, two areas of which one is held, the product manager 1; the waiting place and units do not count.
  assert.deepEqual(people.countPlaces(chart, 'engineering_research'), { places: 5, filled: 3 });
  assert.deepEqual(people.countPlaces(chart, 'operations'), { places: 0, filled: 0 }, 'a special unit is counted on its own');

  const choice = { positionKey: 'engineering_research_ai_engineer', branch: 'male', intern: false, interim: false, workArea: null };
  assert.equal(people.choiceProblem(chart, choice, 'x'), 'Choose the area of work.');
  assert.equal(people.choiceProblem(chart, { ...choice, workArea: 'ai__assistant' }, 'x'), null);
  assert.notEqual(people.choiceProblem(chart, { ...choice, positionKey: 'engineering_research_product_manager' }, 'x'), 'Choose the area of work.', 'no area asked where there is none');

  // The area is sent only when chosen, so a page of today works with the server of today and of yesterday.
  const service = read('src/features/people/people.service.ts');
  assert.match(service, /export const areaArg = \(key: string \| null\): \{ p_area_key\?: string \} => \(key \? \{ p_area_key: key \} : \{\}\);/);
  assert.match(read('src/features/departments/departments.service.ts'), /\.\.\.areaArg\(choice\.workArea\)/);

  const work = await load(tempRoot, 'src/features/workspace/workSection.model.ts', 'placesWorkModel');
  for (const title of ['Head of Engineering & Research', 'Chief Technology Officer', 'Head of Operations + Intern Content Writer · Bangla writing']) {
    assert.equal(work.canReviewWork({ isCeo: false, positionTitle: title }), true, `${title} reviews the work of the unit`);
  }
  for (const title of ['AI Engineer · Craftly Alphabet assistant', 'Intern Head of Engineering & Research helper', 'Member']) {
    assert.equal(work.canReviewWork({ isCeo: false, positionTitle: title }), false, `${title} reviews nobody`);
  }
  assert.deepEqual(work.twoPositions('AI Engineer · Office agents and their limits + Intern Content Writer · Bangla writing'), {
    own: 'AI Engineer · Office agents and their limits',
    intern: 'Intern Content Writer · Bangla writing',
  }, 'an area in the title does not break the two positions apart');
  console.log('PASS: Every place has its own work, and the page asks for it (ADR 0088)');
}
