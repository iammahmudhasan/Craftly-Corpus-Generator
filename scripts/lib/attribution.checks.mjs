/**
 * Attribution cleaning touches what the author wrote and never a page, and a case stays
 * consistent with itself after its digits or page form were repaired (ADR 0057). One fixture
 * for the browser, the edge copy and Python. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

async function load(tempRoot, entry, name) {
  const out = path.join(tempRoot, `${name}.mjs`);
  await build({ entryPoints: [path.resolve(entry)], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  return import(pathToFileURL(out).href);
}

export async function runAttributionChecks(tempRoot) {
  const fixture = JSON.parse(fs.readFileSync(path.resolve('static-suite/fixtures/attribution_cases.json'), 'utf8'));
  for (const [entry, name] of [
    ['src/features/r12/r12.attribution.ts', 'attr-web'],
    ['supabase/functions/corpus-upload/r12_attribution_text.ts', 'attr-edge'],
  ]) {
    const mod = await load(tempRoot, entry, name);
    for (const row of fixture.texts) {
      assert.equal(mod.sanitizeAttributionText(row.in, row.mode).text, row.out, `${name}: ${row.in}`);
      assert.equal(mod.sanitizeAttributionText(row.out, row.mode).changed, false, `${name}: a cleaned text needs nothing more`);
    }
    for (const row of fixture.cases) {
      const messages = [
        { role: 'user', content: row.user },
        { role: 'assistant', content: '', tool_calls: [{ function: { arguments: '{"query":"ChatGPT"}' } }] },
        { role: 'tool', content: row.page },
        { role: 'assistant', content: row.assistant },
      ];
      const c = { exhibits: [{ title: 'Claude Opus 4.5' }], answer_span: [{ quote: row.page.slice(0, 30) }], messages };
      const got = mod.sanitizeCaseAttribution(c, [row.page]).value;
      assert.equal(got.messages[3].content, row.expected, `${name}: ${row.name}`);
      assert.deepEqual({ ...got, messages: got.messages.slice(0, 3) }, { ...c, messages: messages.slice(0, 3) }, `${name}: evidence is kept`);
    }
    for (const p of ['exhibits/a/p.txt', 'library/web/p.txt']) {
      assert.equal(mod.sanitizeMemberAttribution(p, 'Written by Claude Opus 4.5').changed, false, `${name}: ${p} is a page`);
    }
    assert.equal(mod.sanitizeMemberAttribution('programs/a/x.py', '# Written by Claude Opus 4.5').changed, true);
    const manifest = { authors: ['Claude Shannon', 'Gemini 2.5 Pro', 'claude'], tools_used: [{ name: 'claude-sonnet' }], checker: { program: 'gpt-4' } };
    mod.sanitizeManifestAttribution(manifest);
    assert.deepEqual(manifest, { authors: ['Claude Shannon', "Developed by Craftly's Development Team"], tools_used: [{ name: 'claude-sonnet' }], checker: { program: 'gpt-4' } });
    const own = { tools_used: [{ name: "Developed by Craftly's Development Team", purpose: 'editing' }, { name: 'Craftly\u2019s Development Team' }, { name: 'human', purpose: 'reviewed' }] };
    mod.sanitizeManifestAttribution(own);
    assert.deepEqual(
      own.tools_used,
      [{ name: 'unrecorded-tool', purpose: 'editing' }, { name: 'unrecorded-tool', purpose: 'drafting' }, { name: 'human', purpose: 'reviewed' }],
      `${name}: the team is not a tool, and no tool is made up for it`
    );
    assert.equal(mod.sanitizeManifestAttribution(own), false);
  }

  const spans = await load(tempRoot, 'src/features/r12/r12.answerSpan.ts', 'answer-span');
  const pages = new Map([['p1', 'কৃষি 😀 তথ্য। ফি ৫০০ টাকা। ফি ৫০০']]);
  const moved = { answer_span: [{ exhibit_id: 'p1', quote: '৫০০ টাকা', char_start: 3, char_end: 11 }] };
  assert.equal(spans.repairAnswerSpans(moved, pages), true);
  const { char_start: a, char_end: b } = moved.answer_span[0];
  assert.equal(Array.from(pages.get('p1')).slice(a, b).join(''), '৫০০ টাকা', 'the span points at its quote again');
  assert.equal(spans.repairAnswerSpans(moved, pages), false);
  const twice = { answer_span: [{ exhibit_id: 'p1', quote: 'ফি ৫০০', char_start: 0, char_end: 6 }] };
  assert.equal(spans.repairAnswerSpans(twice, pages), false, 'a quote found twice is for the author to place');
  const toBn = (s) => s.replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
  const check = { type: 'exact', expected: '12 দিন', value: '13 দিন' };
  assert.equal(spans.followExactAnswer(check, '12 দিন', '১২ দিন', toBn), true);
  assert.deepEqual(check, { type: 'exact', expected: '১২ দিন', value: '13 দিন' }, 'a wrong value is not made right');

  const mix = await load(tempRoot, 'src/features/r12/r12.wave2Mix.ts', 'dup-key');
  assert.notEqual(mix.normalizeDupKey({ fee: 1 }), mix.normalizeDupKey({ fee: 2 }), 'two object answers are two answers');
  assert.equal(mix.normalizeDupKey('  A  b '), 'a b');

  // Digits inside words quoted from a page are the page's: kept by the repair, not counted as mixed.
  const normalize = await load(tempRoot, 'src/features/r12/r12.spanNormalize.ts', 'quoted-digits');
  const texts = new Map([['e1', 'The dam opened in 2015 near Dhaka.']]);
  const mixed = {
    case_id: 'q1', language: 'bn', claim: { statement: 'ফি 12 টাকা' },
    answer_span: [{ exhibit_id: 'e1', char_start: 0, char_end: 34 }],
    messages: [{ role: 'user', content: 'ফি 12 টাকা' }, { role: 'assistant', content: 'পৃষ্ঠায় আছে: "The dam opened in 2015 near Dhaka." মোট ১২ আর 7।' }],
  };
  assert.equal(normalize.normalizeBnMixedDigitsInCase(mixed, texts), true);
  assert.equal(mixed.messages[1].content, 'পৃষ্ঠায় আছে: "The dam opened in 2015 near Dhaka." মোট ১২ আর ৭।');
  assert.equal(mixed.claim.statement, 'ফি ১২ টাকা', 'a restated claim follows its message');
  assert.equal(normalize.normalizeBnMixedDigitsInCase(mixed, texts), false, 'a second pass finds nothing');

  const shared = await load(tempRoot, 'src/features/r12/r12.libraryFields.ts', 'library-fields');
  const doc = { doc_id: 'd1', source_url: 'https://en.wikipedia.org/wiki/Tide', licence: 'CC BY-SA 4.0', first_public_at: '2026-12-01' };
  const docs = shared.libraryDocsById(new Map([['library/index.json', new TextEncoder().encode(JSON.stringify({ documents: [doc, null] }))]]));
  const own = { exhibits: [{ doc_id: 'd1', invented: false, licence: 'CC0' }, { doc_id: 'd1', invented: true }, { doc_id: 'd2' }] };
  assert.equal(shared.fillFromLibrary(own, docs), true);
  assert.deepEqual(own.exhibits, [
    { doc_id: 'd1', invented: false, licence: 'CC0', source_url: doc.source_url, retrieved_at: '2026-12-01' },
    { doc_id: 'd1', invented: true }, { doc_id: 'd2' },
  ], 'a shared page brings its source; nothing is overwritten');
  assert.equal(shared.fillFromLibrary(own, docs), false);
  assert.equal(shared.libraryDocsById(new Map([['library/index.json', new Uint8Array([123])]])).size, 0);
}
