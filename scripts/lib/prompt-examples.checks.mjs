/**
 * The corpus generator prompt ends with an output spec whose section O9 is a complete example batch and whose O10 is the check before hand-over. The batch must pass what an
 * upload meets: the website validator, the server screen and the replay check, which refuses
 * uploads from R12_REPLAY_ENFORCE_FROM. static-suite/test_prompt_examples.py runs the Python
 * validator and the intake contract on the same ZIP, built by static-suite/prompt_examples.py.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const PROMPT = 'public/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md';

async function load(tempRoot, rel, name) {
  const out = path.join(tempRoot, `${name}.mjs`);
  await esbuild({ entryPoints: [path.resolve(rel)], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  return import(pathToFileURL(out).href);
}

export async function runPromptExampleChecks(tempRoot) {
  const prompt = fs.readFileSync(PROMPT, 'utf8');
  assert.equal(prompt, fs.readFileSync('Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md', 'utf8'), 'root and public prompt copies differ');
  // The full prompt (R1–R8 and the older sections) stays; the output spec is appended at its end.
  assert.ok(prompt.includes('## R12.5 Replay Contract') && prompt.includes('### R8. Intake contract'), 'the earlier sections stay in the prompt');
  const spec = prompt.indexOf('## Output Specification');
  assert.ok(spec > prompt.indexOf('### R8. Intake contract'), 'the output spec comes after everything else');
  assert.ok(prompt.indexOf('### O9. ') > spec, 'the output spec ends with the example batch');

  // The page cleaner in R10 gives text the hygiene rule accepts and keeps joiners inside Bangla words.
  const cleaner = /```python\n(import re, unicodedata\ndef clean_page[\s\S]*?)```/.exec(prompt)?.[1];
  assert.ok(cleaner, 'R10 has clean_page');
  const cleaned = JSON.parse(execFileSync('python3', ['-I', '-c', `${cleaner}\nimport json\nprint(json.dumps([clean_page(t) for t in json.loads(${JSON.stringify(JSON.stringify(
    ['\ufeffa\u00adb\r\nc', 'করা\u200c হয়', 'র\u200d্যাব', 'x\u200dy', 'শেষ\u200c\u200b।', 'cafe\u0301']))})]))`], { encoding: 'utf8' }));
  assert.deepEqual(cleaned, ['ab\nc', 'করা হয়'.normalize('NFC'), 'র\u200d্যাব', 'xy', 'শেষ।', 'caf\u00e9']);

  const zipPath = path.join(tempRoot, 'prompt-example.zip');
  execFileSync('python3', ['-I', 'static-suite/prompt_examples.py', PROMPT, zipPath]);
  const bytes = new Uint8Array(fs.readFileSync(zipPath));

  const client = await load(tempRoot, 'src/lib/r12Validator.ts', 'promptExClient');
  const res = await client.validateR12ArchiveBytes(bytes);
  assert.ok(res.valid, `prompt example batch fails the website check: ${JSON.stringify(res.defects ?? res.error)}`);

  const worker = await load(tempRoot, 'supabase/functions/corpus-upload/r12_worker.ts', 'promptExWorker');
  const screen = await worker.screenR12Archive(bytes, 5_242_880);
  assert.deepEqual(screen.defects, [], 'prompt example batch fails the server screen');

  const replay = await load(tempRoot, 'src/features/r12/r12.replay.ts', 'promptExReplay');
  const files = JSON.parse(execFileSync('python3', ['-I', '-c', [
    'import json, sys',
    "sys.path.insert(0, 'static-suite')",
    'from prompt_examples import example_files',
    `print(json.dumps(example_files(open(${JSON.stringify(PROMPT)}, encoding='utf-8').read())))`,
  ].join('\n')], { encoding: 'utf8' }));
  const cases = files['cases.jsonl'].split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  for (const c of cases) {
    const texts = new Map((c.exhibits ?? []).map((e) => [e.exhibit_id, files[e.path]]));
    const r = replay.validateCaseReplay(c.case_id, c.task, c, texts);
    assert.equal(r.error, null, `prompt example ${c.case_id} fails the replay check`);
  }
  assert.ok(cases.length >= 10, 'the example batch is a full archive');

  // A refused ZIP names every broken case and every manifest problem at once, not only the first.
  assert.ok(prompt.indexOf('### O10. ') > prompt.indexOf('### O9. '), 'the prompt ends with the check before hand-over');
  const broken = cases.map((c) => (['ref-srq-02', 'ref-state-01', 'ref-json-01'].includes(c.case_id) ? { ...c, skill: 'search' } : c));
  broken[0] = { ...broken[0], messages: 'none' };
  const badFiles = { ...files, 'cases.jsonl': broken.map((c) => `${JSON.stringify(c)}\n`).join('') };
  const manifest = JSON.parse(files['manifest.json']);
  manifest.sha256['cases.jsonl'] = createHash('sha256').update(badFiles['cases.jsonl']).digest('hex');
  delete manifest.licence;
  badFiles['manifest.json'] = JSON.stringify({ ...manifest, authors: [] });
  const list = path.join(tempRoot, 'prompt-broken.json');
  const badZip = path.join(tempRoot, 'prompt-broken.zip');
  fs.writeFileSync(list, JSON.stringify(badFiles));
  execFileSync('python3', ['-I', '-c', 'import json,sys,zipfile\nz=zipfile.ZipFile(sys.argv[2],"w")\nfor p,t in json.load(open(sys.argv[1],encoding="utf-8")).items(): z.writestr(p,t)\nz.close()', list, badZip]);
  const all = (await client.validateR12ArchiveBytes(new Uint8Array(fs.readFileSync(badZip)))).defects.join('\n');
  for (const word of ['licence', 'authors', cases[0].case_id, 'ref-srq-02', 'ref-state-01', 'ref-json-01']) {
    assert.ok(all.includes(word), `the website lists every problem at once (missing: ${word}): ${all}`);
  }
  const { problemsForAi } = await load(tempRoot, 'src/features/uploads/refusedProblems.model.ts', 'refusedProblems');
  const text = problemsForAi('corpus.zip', ['a', 'b']);
  assert.ok(text.includes('1. a') && text.includes('2. b') && text.includes('O10'), 'the copied list is numbered and names O10');
}
