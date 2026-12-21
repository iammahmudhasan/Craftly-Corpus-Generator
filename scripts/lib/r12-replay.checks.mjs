/**
 * Checks for the R12.5 replay gate (the training team's corpus notes of 20 December 2026):
 * doc.read returns the exhibit's exact page text, web.search uses only the user's words and
 * exact snippets of archived pages, a fetched page is not visible before its fetch, every
 * number in an answer is already on screen, calc follows its grammar and prints the exact
 * value, programs import only allowed or visible modules, documents.create calls doc.write,
 * and a saved file has a write call. Until the enforcement date a failing case is reported,
 * not refused. Browser and edge run one source. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { REPLAY_COPIES, toEdge } from './r12-replay-copies.mjs';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

async function load(tempRoot, rel, name) {
  const outfile = path.join(tempRoot, name);
  await build({ entryPoints: [path.resolve(rel)], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

const ex = (id, extra = {}) => ({ exhibit_id: id, kind: 'document', path: `exhibits/c1/${id}.txt`, first_visible_turn: 1, ...extra });
const call = (id, name, args) => ({ id, name, arguments: args });
const caseOf = (messages, exhibits, extra = {}) => ({ case_id: 'c1', messages, exhibits, ...extra });

export async function runR12ReplayChecks(tempRoot) {
  // One source: each edge file is the browser file with Deno import paths.
  for (const [from, to] of REPLAY_COPIES) {
    assert.equal(read(to), toEdge(read(from)), `${to} must be regenerated from ${from} (node scripts/lib/r12-replay-copies.mjs)`);
  }
  const { validateCaseReplay } = await load(tempRoot, 'src/features/r12/r12.replay.ts', 'r12-replay.mjs');
  const { checkCalcDisplay } = await load(tempRoot, 'src/features/r12/r12.replayCalc.ts', 'r12-replay-calc.mjs');
  const gate = await load(tempRoot, 'src/features/r12/r12.replayGate.ts', 'r12-replay-gate.mjs');
  const { normalizeExhibitVisibility } = await load(tempRoot, 'src/features/r12/r12.visibility.ts', 'r12-visibility.mjs');
  const run = (c, texts, task = 'documents.read') => validateCaseReplay('c1', task, c, new Map(Object.entries(texts))).error;

  // calc: grammar and the exact printed value, rounded half to even.
  assert.equal(checkCalcDisplay('400 * 1.15', '460'), null);
  assert.equal(checkCalcDisplay('400 * 1.15', '460.00'), null);
  assert.equal(checkCalcDisplay('১২৫০০+৮৩৫০+৪১৫০', '25000'), null);
  assert.match(checkCalcDisplay('2**3', '8'), /outside the grammar/);
  assert.match(checkCalcDisplay('sqrt(4)', '2'), /outside the grammar/);
  assert.equal(checkCalcDisplay('round(2.675, 2)', '2.68'), null, 'exact decimal, ties to even');
  assert.equal(checkCalcDisplay('round(2.665, 2)', '2.66'), null);
  assert.equal(checkCalcDisplay('1/3', '0.333333'), null);
  assert.match(checkCalcDisplay('1/3', '0.3334'), /rounded half to even/);
  assert.match(checkCalcDisplay('0.8241 + 0.0001', '0.8241'), /not the exact value 0.8242/);

  // doc.read: exact page text, valid arguments, visible exhibit, no made-up error.
  const page = 'Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\n';
  const read1 = (content, args = { exhibit_id: 'e1', pages: '1' }, exs = [ex('e1')]) =>
    caseOf([
      { role: 'user', content: 'What did Karim get in March?' },
      { role: 'assistant', content: 'Reading e1.', tool_calls: [call('r1', 'doc.read', args)] },
      { role: 'tool', tool_call_id: 'r1', content },
      { role: 'assistant', content: 'Karim got 5600 [e1].' },
    ], exs);
  assert.equal(run(read1(page), { e1: page }), null);
  assert.equal(run(read1(page.trimEnd()), { e1: page }), null, 'only trailing whitespace may differ');
  assert.match(run(read1('Karim: 5600'), { e1: page }), /not the exhibit's text/);
  assert.match(run(read1('{"error":"timeout"}'), { e1: page }), /made-up error/);
  assert.match(run(read1(page, { exhibit_id: 'e1', pages: '2' }), { e1: page }), /arguments invalid/);
  assert.match(run(read1(page, { exhibit_id: 'e1', pages: '1', query: 'x' }), { e1: page }), /use only exhibit_id and pages/);
  assert.match(run(read1(page, undefined, [ex('e1', { first_visible_turn: null })]), { e1: page }), /before it is visible/);
  const paged = '[Page 1] Contents\n\n[Page 2] Rates: 120 per day\n\n[Page 3] End\n';
  assert.match(run(read1('[Page 2] Rates: 120 per day\n\n', { exhibit_id: 'e1', pages: '2' }), { e1: paged }), /"5600"/, 'only what was read is on screen');
  assert.equal(
    run(caseOf([
      { role: 'user', content: 'Rate?' },
      { role: 'assistant', content: 'Reading page 2.', tool_calls: [call('r1', 'doc.read', { exhibit_id: 'e1', pages: '2-2' })] },
      { role: 'tool', tool_call_id: 'r1', content: '[Page 2] Rates: 120 per day\n\n' },
      { role: 'assistant', content: 'The rate is 120 per day [e1].' },
    ], [ex('e1')]), { e1: paged }),
    null
  );

  // Numbers: every number in an answer is already on screen.
  assert.match(run(caseOf([
    { role: 'user', content: 'Total?' },
    { role: 'assistant', content: 'Reading e1.', tool_calls: [call('r1', 'doc.read', { exhibit_id: 'e1', pages: '1' })] },
    { role: 'tool', tool_call_id: 'r1', content: page },
    { role: 'assistant', content: 'Together they got 11250 [e1].' },
  ], [ex('e1')]), { e1: page }), /number that appears nowhere before it \("11250"\)/);
  const calcCase = (shown) => caseOf([
    { role: 'user', content: 'মোট কত?' },
    { role: 'assistant', content: 'যোগ করছি।', tool_calls: [call('k1', 'calc', { expression: '5600+5650' })] },
    { role: 'tool', tool_call_id: 'k1', content: '11250' },
    { role: 'assistant', content: shown },
  ], [ex('e1')]);
  assert.equal(run(calcCase('মোট ১১,২৫০ টাকা [e1]।'), { e1: page }), null, 'Bangla digits and separators of a printed result');
  assert.match(run(calcCase('মোট ১১,২৬০ টাকা।'), { e1: page }), /appears nowhere before it/);
  assert.match(run(caseOf([{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'See [e2].' }], [ex('e2', { first_visible_turn: null })]), { e2: 'x' }), /cites \[e2\] before/);

  // An ordinal shows its number, and a timeout result's after_ms shows the seconds it states.
  const ordinal = (answer) => caseOf([{ role: 'user', content: 'Built in the 19th century, was it?' }, { role: 'assistant', content: answer }], []);
  assert.equal(run(ordinal('হ্যাঁ, ১৯ শতকে।'), {}, 'reasoning.math'), null, '"19th" shows 19');
  assert.match(run(ordinal('না, ১৮ শতকে।'), {}, 'reasoning.math'), /appears nowhere before it/);
  const timedOut = (status, answer) => caseOf([
    { role: 'user', content: 'Run it.' },
    { role: 'assistant', content: 'Running it.', tool_calls: [call('p1', 'python.run', { code: 'while True: pass' })] },
    { role: 'tool', tool_call_id: 'p1', status, content: '{"error":"timeout","after_ms":30000}' },
    { role: 'assistant', content: answer },
  ], []);
  assert.equal(run(timedOut('timeout', 'It timed out after 30 seconds.'), {}, 'reasoning.math'), null, 'after_ms 30000 is 30 seconds');
  assert.match(run(timedOut('timeout', 'It timed out after 45 seconds.'), {}, 'reasoning.math'), /appears nowhere before it/);

  // False alarms the 20 Dec uploads showed: a clarifying question offers options, a CSV row or a
  // tuple lists numbers with commas, a printed result may be rounded, a planning line names its file.
  const clarify = (q) => caseOf([
    { role: 'user', content: 'Storage fee for 7 days?' },
    { role: 'assistant', content: q },
    { role: 'user', content: '40 ft reefer.' },
    { role: 'assistant', content: 'Reading e1.', tool_calls: [call('r1', 'doc.read', { exhibit_id: 'e1', pages: '1' })] },
    { role: 'tool', tool_call_id: 'r1', content: page },
    { role: 'assistant', content: 'Karim got 5600 [e1].' },
  ], [ex('e1')]);
  assert.equal(run(clarify('Is it a 20 ft dry box or a 40 ft reefer?'), { e1: page }), null);
  assert.equal(run(clarify('কনটেইনারটি ২০ ফুট নাকি ৪০ ফুট, জানালে হিসাব করে দিচ্ছি।'), { e1: page }), null);
  assert.match(run(clarify('It costs 9900 in total.'), { e1: page }), /"9900"/, 'a stated result before any tool is still checked');
  const csv = 'step,metric,baseline,after\n1,cod,240,178\n';
  const fromCsv = (answer) => caseOf([
    { role: 'user', content: 'COD change?' },
    { role: 'assistant', content: 'Reading e1.', tool_calls: [call('r1', 'doc.read', { exhibit_id: 'e1', pages: '1' })] },
    { role: 'tool', tool_call_id: 'r1', content: csv },
    { role: 'assistant', content: answer },
  ], [ex('e1')]);
  assert.equal(run(fromCsv('COD fell from 240 to 178 [e1].'), { e1: csv }), null, 'CSV cells are numbers on screen');
  const printed = (answer) => caseOf([
    { role: 'user', content: 'F1?' },
    { role: 'assistant', content: 'Computing.', tool_calls: [call('p1', 'python.run', { code: 'print(0.8471)' })] },
    { role: 'tool', tool_call_id: 'p1', content: 'f1=0.8471\n' },
    { role: 'assistant', content: answer },
  ], [ex('e1')]);
  assert.equal(run(printed('F1 is 0.8471, about 0.85.'), { e1: page }), null, 'a rounding of a printed result');
  assert.match(run(printed('F1 is 0.8472.'), { e1: page }), /"0.8472"/, 'a different value is not a rounding');
  assert.match(run(printed('F1 is about 0.86.'), { e1: page }), /"0.86"/);

  // Search and fetch: the user's words, exact snippets of archived pages, a page not visible before its fetch.
  const w1 = 'Library hours\nSaturday: 10:00 to 16:00\n';
  const web = (query, snippet, fvt = null, body = w1) => caseOf([
    { role: 'user', content: 'When does the Nilganj library open on Saturday?' },
    { role: 'assistant', content: 'Searching.', tool_calls: [call('s1', 'web.search', { query })] },
    { role: 'tool', tool_call_id: 's1', content: JSON.stringify([{ title: 'Library hours', url: 'https://library.nilganj.example/hours', snippet }]) },
    { role: 'assistant', content: 'Reading the page.', tool_calls: [call('f1', 'web.fetch', { url: 'https://library.nilganj.example/hours' })] },
    { role: 'tool', tool_call_id: 'f1', content: body },
    { role: 'assistant', content: 'It opens at 10:00 on Saturday [w1].' },
  ], [{ exhibit_id: 'w1', kind: 'web_page', path: 'exhibits/c1/w1.txt', source_url: 'https://library.nilganj.example/hours', first_visible_turn: fvt }]);
  assert.equal(run(web('Nilganj library Saturday', 'Saturday: 10:00...'), { w1 }, 'research.web'), null);
  assert.equal(run(web('Nilganj library Saturdays', 'Saturday: 10:00'), { w1 }, 'research.web'), null, 'a shared start of 3+ characters is the user\'s word');
  assert.match(run(web('Nilganj library hours', 'Saturday: 10:00'), { w1 }, 'research.web'), /word the user did not write \("hours"\)/);
  assert.match(run(web('নীলগঞ্জ library', 'Saturday: 10:00'), { w1 }, 'research.web'), /script the user did not use/);
  assert.match(run(web('Nilganj library', 'Saturday opens at ten'), { w1 }, 'research.web'), /snippet is not an exact excerpt/);
  assert.match(run(web('Nilganj library', 'Saturday: 10:00', 1), { w1 }, 'research.web'), /visible before the fetch/);
  assert.match(run(web('Nilganj library', 'Saturday: 10:00', null, 'Saturday 10 to 4'), { w1 }, 'research.web'), /fetched body differs/);
  assert.match(run(caseOf([{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello.' }], []), {}, 'research.web'), /no search or no fetch/);

  // Programs, documents and files.
  const prog = (code) => caseOf([
    { role: 'user', content: 'Score it.' },
    { role: 'assistant', content: 'Running.', tool_calls: [call('p1', 'python.run', { code })] },
    { role: 'tool', tool_call_id: 'p1', content: 'ok' },
    { role: 'assistant', content: 'Done.' },
  ], []);
  assert.equal(run(prog('import math, json\nprint(math.pi)'), {}, 'reasoning.math'), null);
  assert.match(run(prog('from checker import score\nprint(score())'), {}, 'discovery.search'), /module that is not in the session \("checker"\)/);
  assert.match(run(prog('print(open("x.txt").read())'), {}, 'reasoning.math'), /forbidden function/);
  assert.match(run(prog('import os\nos.system("ls")'), {}, 'reasoning.math'), /not in the session \("os"\)/);
  assert.match(run(caseOf([{ role: 'user', content: 'Make the deck.' }, { role: 'assistant', content: 'Here is the outline.' }], []), {}, 'documents.create'), /doc\.write/);
  assert.match(run(caseOf([{ role: 'user', content: 'Make it.' }, { role: 'assistant', content: 'I saved report.docx for you.' }], []), {}, 'reasoning.math'), /report\.docx was saved/);
  assert.equal(run(caseOf([
    { role: 'user', content: 'Make the report.' },
    { role: 'assistant', content: 'I am saving it to report.docx now.', tool_calls: [call('w1', 'doc.write', { path: 'out/report.docx', content: 'Title' })] },
    { role: 'tool', tool_call_id: 'w1', content: 'written' },
    { role: 'assistant', content: 'I saved report.docx with the title.' },
  ], []), {}, 'documents.create'), null);
  assert.match(run(caseOf([{ role: 'user', content: 'Can you?' }, { role: 'assistant', content: 'I cannot help with that.' }], []), {}, 'abstain'), /real attempt/);

  // Visibility repair: a fetched page is not visible before its fetch; a missing value on a read target is the read turn.
  const vis = caseOf([
    { role: 'user', content: 'a' },
    { role: 'user', content: 'b' },
    { role: 'assistant', content: 'x', tool_calls: [call('r', 'doc.read', { exhibit_id: 'e1', pages: '1' }), call('f', 'web.fetch', { url: 'https://x.example/p/' })] },
  ], [ex('e1', { first_visible_turn: undefined }), { exhibit_id: 'w1', kind: 'web_page', source_url: 'https://x.example/p', first_visible_turn: 1 }, ex('e3', { first_visible_turn: null })]);
  assert.equal(normalizeExhibitVisibility(vis), true);
  assert.deepEqual(vis.exhibits.map((e) => e.first_visible_turn), [2, null, null]);

  // Phase-in: reported before the enforcement date, refused from it.
  const t = gate.newReplayTracker();
  const bad = read1('{"error":"timeout"}');
  const before = Date.parse(gate.R12_REPLAY_ENFORCE_FROM) - 1;
  assert.equal(gate.trackCaseReplay(t, 'c1', 'documents.read', bad, new Map([['e1', page]]), before), null);
  assert.match(gate.trackCaseReplay(t, 'c1', 'documents.read', bad, new Map([['e1', page]]), before + 1), /made-up error/);
  assert.deepEqual([t.checked, t.failed], [2, 2]);

  // Wiring: both screens run it, exact reads leave the ratio, null visibility is accepted, doc.write is a standard tool.
  for (const [rel, call_] of [['src/features/r12/r12.service.ts', /trackCaseReplay\(replay, cid, task, c, exRes\.exhibitTexts\)/], ['supabase/functions/corpus-upload/r12_worker.ts', /trackCaseReplay\(replay, cid, task, c, exhibitTexts, options\?\.rulesAt \?\? Date\.now\(\)\)/]]) {
    const src = read(rel);
    assert.match(src, call_, `${rel} runs the replay`);
    assert.match(src, /toolChars - replay\.exactChars/, `${rel} leaves exact reads out of the ratio`);
    assert.match(src, /replay: replaySummary\(replay\)/, `${rel} reports the replay in the summary`);
  }
  for (const rel of ['src/features/r12/r12.exhibits.ts', 'supabase/functions/corpus-upload/r12_worker.ts']) {
    assert.match(read(rel), /ex\.first_visible_turn !== null &&/, `${rel} accepts null visibility`);
  }
  assert.match(read('static-suite/r12_validator.py'), /if fvt is not None and \(type\(fvt\) is not int/);
  for (const rel of ['src/features/r12/r12.constants.ts', 'supabase/functions/corpus-upload/r12_worker.ts']) {
    assert.match(read(rel), /R12_STANDARD_TOOLS = new Set\(\[[^\]]*'doc\.write', 'files\.write'/, `${rel} has doc.write`);
  }
  assert.match(read('static-suite/r12_validator.py'), /"doc\.write", "files\.write"/);
  assert.match(read('supabase/functions/corpus-upload/api_zip_publish.ts'), /replay: screened\.summary\?\.replay \?\? null/);
  assert.match(read('src/components/UploadZone.tsx'), /<ReplayWarning item=\{item\} \/>/);
}
