// Position handbooks (docs/decisions/0049): every book in both languages with both parts, safe links only,
// drafts hidden from members, and my_position names the internship next to the position.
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

export async function runHandbookChecks(tempRoot) {
  const sql = read('supabase/migrations/20261228000000_my_position_side.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql must contain the my_position_side migration verbatim');
  assert.match(sql, /'side_key', m\.side_position_key/);
  assert.match(sql, /WHERE m\.user_id = \(SELECT auth\.uid\(\)\)/, 'only the caller’s own row');

  const versions = read('supabase/migrations/20261229000000_handbook_versions.sql');
  assert.ok(read('supabase/schema.sql').includes(versions.trim()), 'schema.sql must contain the handbook_versions migration verbatim');
  assert.match(versions, /REVOKE ALL ON public\.handbook_versions FROM PUBLIC, anon, authenticated/);
  assert.doesNotMatch(versions, /\b(UPDATE|DELETE FROM) public\.handbook_versions/, 'a version is never changed or deleted');
  assert.match(versions, /save_handbook[\s\S]*?IF NOT \(SELECT private\.is_current_user_ceo\(\)\)/, 'only the Chairman and the CEOs write');

  const draftSql = read('supabase/migrations/20261229010000_text_drafts.sql');
  assert.ok(read('supabase/schema.sql').includes(draftSql.trim()), 'schema.sql must contain the text_drafts migration verbatim');
  assert.match(draftSql, /REVOKE ALL ON public\.text_drafts FROM PUBLIC, anon, authenticated/);
  for (const name of ['text_draft', 'text_draft_docs', 'save_text_draft']) {
    const from = draftSql.indexOf(`FUNCTION public.${name}(`);
    assert.match(draftSql.slice(from, draftSql.indexOf('$$;', from)), /private\.is_current_user_ceo\(\)/, `${name}: only the Chairman and the CEOs`);
  }
  for (const table of ['handbook_versions', 'conduct_versions']) assert.match(draftSql, new RegExp(`AFTER INSERT ON public\\.${table} `), 'publishing empties the draft');
  assert.match(read('src/features/people/components/ConductEditor.tsx'), /useTextDraft\('conduct'\)/, 'the Code of Conduct keeps a draft');

  const model = await load(tempRoot, 'src/features/handbooks/handbooks.model.ts', 'handbooksModel');
  const { HANDBOOKS } = await load(tempRoot, 'src/features/handbooks/handbooks.index.ts', 'handbooksIndex');
  const dir = 'src/features/handbooks/content';
  const files = new Set(fs.readdirSync(dir));
  assert.equal(new Set(HANDBOOKS.map((h) => h.key)).size, HANDBOOKS.length, 'one entry per position');
  for (const h of HANDBOOKS) {
    for (const lang of ['bn', 'en']) {
      const name = `${h.key}.${lang}.md`;
      assert.ok(files.delete(name), `${name} is missing`);
      const text = read(path.join(dir, name));
      const book = model.parseHandbook(text);
      assert.ok(book.title && book.updated, `${name}: title and updated`);
      assert.equal(book.parts.length, 2, `${name}: a handbook part and a learning-book part`);
      for (const [, href] of text.matchAll(/\]\(([^)\s]+)\)/g)) assert.ok(model.safeHref(href), `${name}: link ${href}`);
    }
  }
  // Editing one part leaves the rest of the file as it was.
  for (const h of HANDBOOKS) {
    const text = read(path.join(dir, `${h.key}.bn.md`));
    for (const i of [0, 1]) {
      const edited = model.replacePart(text, i, `${model.partText(text, i)}\n\nনতুন লাইন`);
      const [was, is] = [model.parseHandbook(text), model.parseHandbook(edited)];
      assert.deepEqual(is.parts[1 - i], was.parts[1 - i], `${h.key}: the other part stays`);
      assert.equal(is.parts[i].blocks.length, was.parts[i].blocks.length + 1);
      assert.deepEqual([is.title, is.updated], [was.title, was.updated]);
    }
  }
  const some = read(path.join(dir, 'ceo.en.md'));
  const typed = model.replacePart(some, 0, model.asPart('# One\n## Two\nlong enough text here'));
  assert.equal(model.partText(typed, 0), '## One\n## Two\nlong enough text here', 'a single # cannot start a third part');
  assert.deepEqual(model.changedParts(some, typed), [0]);
  assert.equal(model.tooShort(typed), false);
  assert.equal(model.tooShort(model.replacePart(some, 1, '')), true);
  assert.equal(model.draftDoc('ceo', 'bn'), 'handbook:ceo:bn');
  assert.deepEqual(model.currentSource('file', { id: 7, body: null, saved_at: 'x' }), { text: 'file', seen: 7, savedAt: null });
  assert.deepEqual([...files], [], 'every content file belongs to a listed position');

  // Parsing builds elements, never HTML.
  assert.deepEqual(model.parseInline('[x](javascript:alert)'), [{ kind: 'text', text: 'x' }]);
  assert.deepEqual(model.parseInline('a **b** `c`'), [{ kind: 'text', text: 'a ' }, { kind: 'bold', text: 'b' }, { kind: 'text', text: ' ' }, { kind: 'code', text: 'c' }]);
  const table = model.parseBlocks('| a | b |\n| --- | --- |\n| 1 | 2 |');
  assert.equal(table[0].rows.length, 2);
  assert.doesNotMatch(read('src/features/handbooks/components/HandbookText.tsx'), /dangerouslySetInnerHTML/);

  // Who sees what: a draft only for the Chairman and CEOs; a member only their own positions.
  const key = HANDBOOKS[0].key;
  const mine = { key, title: '', department: 'operations', intern: false, side_key: null };
  const seen = (over) => model.visibleHandbooks({ mine: null, seesAll: false, leads: null, department: 'operations', ...over }).map((h) => h.key);
  const drafts = HANDBOOKS.filter((h) => !h.published).map((h) => h.key);
  assert.deepEqual(seen({ seesAll: true }), HANDBOOKS.filter((h) => h.department === 'operations' || h.department === null).map((h) => h.key));
  for (const k of drafts) {
    assert.ok(!seen({ mine: { ...mine, key: k } }).includes(k), 'a member does not see a draft');
    assert.ok(!seen({ leads: 'operations' }).includes(k), 'a chief does not see a draft');
  }
  // Board books and the plain Member's belong to no department: never to a chief, and to a member only as their own.
  const board = HANDBOOKS.filter((h) => h.department === null).map((h) => h.key);
  assert.deepEqual([...board].sort(), ['board_director', 'ceo', 'chairman', 'member', 'vice_chairman']);
  for (const k of board) assert.ok(!seen({ leads: 'operations' }).includes(k) && !seen({ leads: null, department: null }).includes(k));
  const all = model.visibleHandbooks({ mine: null, seesAll: true, leads: null, department: 'finance' });
  assert.equal(model.firstHandbook(all, { ...mine, key: 'ceo' }).department, 'finance', 'a CEO opens on the department');
  // A chief or head reads every department (docs/decisions/0065), a member only their own positions.
  for (const department of ['operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research']) {
    const books = HANDBOOKS.filter((h) => h.department === department && h.published).map((h) => h.key);
    assert.deepEqual(seen({ leads: 'marketing', department }), books, `a head of Marketing reads ${department}`);
    assert.deepEqual(seen({ department }), [], 'a member without a position there reads nothing');
  }
  const readers = read('supabase/migrations/20270101050000_leads_read_handbooks.sql');
  assert.ok(read('supabase/schema.sql').includes(readers.trim()), 'schema.sql must contain the leads_read_handbooks migration verbatim');
  assert.doesNotMatch(readers, /FOR (INSERT|UPDATE|DELETE)|WITH CHECK/, 'reading only');
  assert.match(read('src/features/departments/components/HandbookPane.tsx'), /manages=\{manages && shown === department\}/, 'the PDF of another department is not replaced from here');
  assert.deepEqual(seen({ department: 'finance', seesAll: true }).filter((k) => k.startsWith('operations_')), []);

  // Specific places (docs/decisions/0088): every open working position has a book, and the book of a position
  // with areas of work describes each area under its own title, in both languages, so the box "Your area of work" finds it.
  const places = read('supabase/migrations/20270104090000_specific_places.sql');
  assert.ok(read('supabase/schema.sql').includes(places.trim()), 'schema.sql must contain the specific_places migration verbatim');
  const listed = new Map(HANDBOOKS.map((h) => [h.key, h]));
  const opened = places.slice(places.indexOf('INSERT INTO public.org_positions'), places.indexOf('ON CONFLICT (key) DO UPDATE SET title'));
  const working = [...opened.matchAll(/\('(\w+)', '([^']+)', 'staff', '(\w+)'/g)];
  assert.equal(working.length, 31, 'the open working positions, chiefs and heads aside');
  for (const [, key, title, department] of working) {
    assert.equal(listed.get(key)?.title, title, `${key}: a book under the title of the position`);
    assert.equal(listed.get(key)?.department, department, `${key}: the book belongs to its department`);
  }
  const areaRows = places.slice(places.indexOf('INSERT INTO public.org_areas (key, position_key, title, sort) VALUES'), places.indexOf('ON CONFLICT', places.indexOf('INSERT INTO public.org_areas')));
  const areas = [...areaRows.matchAll(/\('(\w+)__\w+', '(\w+)', '([^']+)', \d+\)/g)].map(([, owner, key, title]) => ({ owner, key, title }));
  assert.equal(areas.length, 82, 'the 82 areas of work');
  for (const area of areas) {
    assert.equal(area.owner, area.key, `${area.title}: its key starts with its position`);
    for (const lang of ['bn', 'en']) {
      const book = model.parseHandbook(read(path.join(dir, `${area.key}.${lang}.md`)));
      const found = model.ownArea(book, area.key, { ...mine, key: area.key, area: area.title, side_area: null, has_areas: true });
      assert.ok(found && found.blocks.length >= 2, `${area.key}.${lang}: no text for the area ${area.title}`);
    }
  }
  const reviewerBook = model.parseHandbook(read(path.join(dir, 'operations_data_quality_reviewer.en.md')));
  const asked = (over) => model.ownArea(reviewerBook, 'operations_data_quality_reviewer', { ...mine, key: 'operations_data_quality_reviewer', area: 'Script marks', side_area: null, has_areas: true, ...over });
  assert.equal(asked({}).title, 'Script marks');
  assert.deepEqual(asked({ area: null }), { title: null, blocks: [] }, 'not chosen yet: the box says so');
  assert.deepEqual(asked({ area: 'No such area' }).blocks, [], 'an area the book does not know shows no text');
  assert.equal(asked({ key: 'operations_data_engineer' }), null, 'only for the reader’s own position');
  assert.equal(asked({ has_areas: false }), null, 'a position without areas has no box');
  assert.equal(asked({ key: 'operations_data_engineer', side_key: 'operations_data_quality_reviewer', area: null, has_areas: false, side_area: 'Script marks', side_has_areas: true }).title, 'Script marks', 'the area of an internship');
}
