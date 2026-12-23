/**
 * Checks for the company structure and the Code of Conduct (docs/decisions/0025): the database
 * decides who may place, dismiss, publish and open identity files; titles cannot be written through
 * the API; the website applies the same choice rules; the workspace opens only after signing.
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

export async function runCompanyStructureChecks(tempRoot) {
  const org = read('supabase/migrations/20261222140000_company_structure.sql');
  const conduct = read('supabase/migrations/20261222130000_code_of_conduct.sql');

  // Every change goes through one rule; the rest check the CEO themselves.
  assert.match(fnBody(org, 'private.org_begin_change'), /private\.is_current_user_ceo\(\)[\s\S]*p_user = auth\.uid\(\)[\s\S]*FOR UPDATE[\s\S]*'chairman'/);
  for (const name of ['public.set_member_position', 'public.dismiss_member', 'public.reinstate_member']) {
    assert.match(fnBody(org, name), /private\.org_begin_change\(p_user_id\)/, name);
  }
  for (const name of ['public.org_people', 'public.org_member_history', 'public.add_org_position']) {
    assert.match(fnBody(org, name), /IF NOT \(SELECT private\.is_current_user_ceo\(\)\) THEN/, name);
  }
  for (const name of ['public.publish_conduct', 'public.open_member_identity']) {
    assert.match(fnBody(conduct, name), /IF NOT \(SELECT private\.is_current_user_ceo\(\)\) THEN/, name);
  }
  const dismiss = fnBody(org, 'public.dismiss_member');
  for (const step of [/banned_until = /, /DELETE FROM auth\.sessions/, /cli_api_keys SET is_active = false/, /is_ceo = false/]) assert.match(dismiss, step);
  assert.doesNotMatch(dismiss, /DELETE FROM public\./, 'a dismissal deletes no work');

  // Two ways to remove; both keep the work, and the address is freed only for a removed account that may apply again.
  const ways = read('supabase/migrations/20261223030000_remove_two_ways.sql');
  assert.doesNotMatch(ways, /DELETE FROM (public\.(?!sessions)|auth\.(users|identities))/, 'removing a person deletes no work and no account');
  const twoWays = fnBody(ways, 'public.dismiss_member');
  for (const step of [/private\.org_begin_change\(p_user_id\)/, /banned_until = /, /DELETE FROM auth\.sessions/, /cli_api_keys SET is_active = false/, /is_ceo = false/, /private\.set_reapply/]) assert.match(twoWays, step);
  assert.match(fnBody(ways, 'public.set_member_reapply'), /private\.org_begin_change\(p_user_id\)/);
  assert.match(fnBody(ways, 'public.claim_signup_email'), /pg_advisory_xact_lock[\s\S]*email_blocked[\s\S]*RETURN 'used'[\s\S]*RETURN 'closed'[\s\S]*set_account_email/);
  assert.match(ways, /GRANT EXECUTE ON FUNCTION public\.claim_signup_email\(TEXT\) TO service_role;/);
  assert.match(fnBody(ways, 'public.hold_new_signup'), /private\.email_blocked\(NEW\.email\)[\s\S]*banned_until := /);
  assert.match(read('src/features/people/components/MemberRemoval.tsx'), /again === null \|\| reason/, 'the way is always chosen, never assumed');

  // A title gives powers, so the API cannot write one, and no new position may carry a CEO title.
  assert.match(fnBody(org, 'private.guard_profile_structure'), /NEW\.position_title[\s\S]*IS DISTINCT FROM/);
  assert.match(org, /BEFORE INSERT OR UPDATE ON public\.profiles/);
  assert.match(org, /org_positions_reserved_titles/);
  assert.match(fnBody(org, 'private.can_use_chat_unit'), /private\.conduct_signed/);

  // Identity files: private, never read back by the member, read by a CEO only after a logged opening.
  assert.match(conduct, /'member-identity', 'member-identity', false/);
  assert.match(fnBody(conduct, 'private.may_read_identity_file'), /is_current_user_ceo\(\)[\s\S]*identity_access_log/);
  assert.match(conduct, /REVOKE ALL ON public\.conduct_versions, public\.conduct_signatures, public\.identity_access_log FROM PUBLIC, anon, authenticated;/);

  // A chief decides only for the head and staff of the same department and side; a review changes the status only.
  const approvals = read('supabase/migrations/20261222150000_chief_approvals.sql');
  assert.match(fnBody(approvals, 'private.leads_member'), /'aal2'[\s\S]*m\.branch = c\.branch[\s\S]*mp\.department = cp\.department AND mp\.level IN \('head', 'staff'\)/);
  assert.match(fnBody(approvals, 'private.stamp_work_request'), /NEW := OLD;\s+NEW\.status := v_status;/);
  const work = await load(tempRoot, 'src/features/workspace/workSection.model.ts', 'workModel');
  const reviews = (positionTitle, isCeo = false) => work.canReviewWork({ isCeo, positionTitle });
  assert.deepEqual([reviews('Interim CEO', true), reviews('Chief Marketing Officer'), reviews('Head of Marketing'), reviews('Head of Security Team'), reviews('Member')], [true, true, true, false, false]);

  const heads = read('supabase/migrations/20261223070000_heads_lead.sql');
  assert.equal(read('supabase/schema.sql').includes(heads.trim()), true, 'schema.sql must contain heads_lead verbatim');
  assert.match(fnBody(heads, 'private.led_member_ids'), /m\.user_id <> c\.user_id[\s\S]*mp\.level = 'staff' OR \(mp\.level = 'head' AND cp\.level = 'chief'\)[\s\S]*'aal2'/, 'a head leads the staff, never the chief or themself');

  const app = read('src/App.tsx');
  assert.ok(app.indexOf('<Page.MfaGateScreen') > 0 && app.indexOf('<Page.MfaGateScreen') < app.indexOf('<Page.ConductScreen'), 'the code comes before the signature');
  assert.match(app, /conduct\.failed/, 'an unreadable state keeps the workspace closed');

  const people = await load(tempRoot, 'src/features/people/people.model.ts', 'peopleModel');
  const pos = (key, level, single_seat) => ({ key, title: key, level, department: level === 'chief' || level === 'staff' ? 'marketing' : null, team: null, single_seat });
  const chart = {
    can_manage: true,
    positions: [pos('chairman', 'chairman', true), pos('ceo', 'ceo', true), pos('cmo', 'chief', true), pos('writer', 'staff', false)],
    people: [{ id: 'a', name: 'Karim', avatar_url: null, position_key: 'cmo', branch: 'male', interim: false }],
  };
  // The interim CEO has a row of their own, and the CEO's seat stays open beside it.
  const interim = { id: 'm', name: 'Mahmud', avatar_url: null, position_key: 'ceo', branch: 'male', interim: true };
  const rows = (extra) => people.topRows({ ...chart, people: [interim, ...extra] }).map((r) => `${r.title}:${r.people.length}`);
  assert.deepEqual(rows([]), ['chairman:0', 'ceo, male:0', 'ceo, female:0', 'Interim CEO, male:1']);
  assert.equal(rows([{ ...interim, id: 'f', branch: 'female' }]).at(-1), 'Interim CEO, female:1');

  // A plain Member is no board seat: it has a side, and the picker keeps it apart.
  const plain = pos('member', 'member', false);
  assert.equal(people.areaOf(plain), 'member');
  assert.deepEqual(people.groupPositions([plain, ...chart.positions], 'top').flatMap((g) => g.positions.map((p) => p.key)), ['chairman', 'ceo']);
  assert.equal(people.needsBranch(plain), true);
  const member = read('supabase/migrations/20261222160000_plain_member.sql');
  assert.match(fnBody(member, 'private.org_unit_keys'), /level IN \('ceo', 'member'\) THEN 'org:members:'/);
  assert.match(fnBody(member, 'public.org_people'), /IF NOT \(SELECT private\.is_current_user_ceo\(\)\) THEN/);
  assert.match(fnBody(member, 'public.set_member_position'), /private\.org_begin_change\(p_user_id\)/);

  // Special units (docs/decisions/0028): Security is Operations staff, Intelligence belongs to no department.
  const units = read('supabase/migrations/20261222190000_special_units.sql');
  assert.match(units, /'Security Team Member', 'staff', 'operations', 'Specialized Security Team', false, 67, 'security'/);
  const headOfSecurity = fs.readFileSync(path.resolve('supabase/migrations/20261223060000_head_of_security.sql'), 'utf8');
  assert.equal(fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8').trimEnd().includes(headOfSecurity.trim()), true, 'schema.sql must contain the new name of the security lead');
  assert.match(units, /'Intelligence Team Member', 'member', NULL, 'Specialized Intelligence Team', false, 48, 'intelligence'/);
  assert.match(units, /p\.level = 'member' AND p\.unit IS NULL\) THEN 'org:members:'/, 'Intelligence is not in the Members room');
  const roles = read('supabase/migrations/20261222210000_security_team_positions.sql');
  assert.match(roles, /'staff', 'operations', 'Specialized Security Team', false, v\.sort, 'security'/);
  assert.equal((roles.match(/^  \('[a-z_]+', '[^']+', \d+\),?$/gm) ?? []).length, 12);
  // A team stays together on the page, however far apart its positions sort.
  const team = (key, name) => ({ ...pos(key, 'staff', false), team: name });
  assert.deepEqual(people.groupPositions([team('a', 'S'), team('b', 'X'), team('c', 'S')], 'marketing').map((g) => g.positions.length), [2, 1]);
  const agent = { ...pos('intelligence_team_member', 'member', false), unit: 'intelligence' };
  assert.equal(people.areaOf(agent), 'intelligence');
  assert.equal(people.needsBranch(agent), true);

  const problem = (positionKey, branch, member = 'b', interim = false) => people.choiceProblem(chart, { positionKey, branch, interim }, member);
  assert.match(problem('cmo', 'male'), /Karim holds this position/);
  assert.equal(problem('cmo', 'male', 'a'), null, 'the holder keeps the seat');
  assert.equal(problem('cmo', 'female'), null, 'the female side is another seat');
  assert.match(problem('writer', null), /male or female/);
  assert.equal(problem('chairman', null), null, 'the board has no sides');
  assert.equal(problem('ceo', 'male', 'b', true), null);

  const model = await load(tempRoot, 'src/features/conduct/conduct.model.ts', 'conductModel');
  assert.deepEqual(model.parseConductText('## A\n\n- one\ntext').map((b) => b.kind), ['heading', 'item', 'text']);
  // The draft fits what publish_conduct accepts, and its sections are numbered without a gap.
  const { CONDUCT_DRAFT } = await load(tempRoot, 'src/features/conduct/conduct.draft.ts', 'conductDraft');
  assert.ok(CONDUCT_DRAFT.length > 100 && CONDUCT_DRAFT.length < 60000);
  const sections = model.parseConductText(CONDUCT_DRAFT).filter((b) => b.kind === 'heading');
  assert.deepEqual(sections.map((b) => parseInt(b.text, 10)), sections.map((_, i) => i + 1));
  const doc = model.conductParts('Hello\n## 4. Data\n- a\n- b\n## Last');
  assert.deepEqual([doc.intro.length, ...doc.parts.map((p) => [p.number, p.title, p.blocks.length])], [1, ['4', 'Data', 2], [null, 'Last', 0]]);
  // The CEO sees the real signing page before publishing, and nothing can be sent from it.
  assert.match(read('src/features/people/components/ConductEditor.tsx'), /<ConductPreview /);
  assert.match(read('src/features/conduct/components/ConductSignForm.tsx'), /if \(!preview\) void form\.submit\(\)/);
  const ago = (at, now) => model.lastChanged(new Date(2026, 11, ...at).toISOString(), new Date(2026, 11, ...now)).match(/\((.+)\)/)[1];
  assert.deepEqual([ago([22, 1], [22, 23]), ago([22, 23], [23, 1]), ago([22, 12], [25, 9])], ['today', 'yesterday', '3 days ago']);
  // One signature is enough, whatever is published later.
  const once = read('supabase/migrations/20261222240000_sign_once.sql');
  assert.doesNotMatch(fnBody(once, 'private.conduct_signed'), /max\(/);
  assert.match(fnBody(once, 'public.my_conduct'), /v_required := v_mine\.id IS NULL;/);
  // The list of signatures is the CEO's, and never carries the signature itself.
  const signers = fnBody(read('supabase/migrations/20261222240000_sign_once.sql'), 'public.conduct_people');
  assert.match(signers, /IF NOT \(SELECT private\.is_current_user_ceo\(\)\) THEN/);
  assert.doesNotMatch(signers, /id_paths|signature_path/);
  const form = { agreed: true, knowsConsequence: true, legalName: 'Some Name', hasSignature: true };
  assert.equal(model.missingForSignature(form), null);
  for (const gap of [{ agreed: false }, { knowsConsequence: false }, { legalName: ' a ' }, { hasSignature: false }]) {
    assert.ok(model.missingForSignature({ ...form, ...gap }), JSON.stringify(gap));
  }
  // A name and a drawn signature, never a document: the server takes only the signature's PNG.
  const nameOnly = read('supabase/migrations/20261222250000_name_and_signature.sql');
  assert.match(nameOnly, /DROP FUNCTION IF EXISTS public\.sign_conduct\(INTEGER, TEXT, TEXT, TEXT, TEXT\[\]\)/);
  assert.match(fnBody(nameOnly, 'private.may_add_identity_file'), /\\\.png\$/);
  assert.match(fnBody(nameOnly, 'public.open_member_identity'), /is_current_user_ceo\(\)[\s\S]*INSERT INTO public\.identity_access_log/);
  assert.match(CONDUCT_DRAFT, /16 or older/);
}
