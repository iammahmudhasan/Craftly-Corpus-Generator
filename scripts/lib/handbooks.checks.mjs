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
  assert.equal(model.partProblem('# Title\nlong enough text here'), 'heading');
  assert.equal(model.partProblem('## Title\nlong enough text here'), null);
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
  assert.deepEqual(seen({ department: 'finance', seesAll: true }).filter((k) => k.startsWith('operations_')), []);
}
