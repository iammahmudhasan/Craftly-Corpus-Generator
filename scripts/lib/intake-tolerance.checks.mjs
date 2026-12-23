/**
 * Upload rules that failed good archives on form alone (20 Dec 2026): the filler ratio on Bangla
 * text, exact answers with stray spaces, `license` spelling, group mailboxes in real documents,
 * a skill error that names the choices, null note fields read as absent, and holds with no page
 * (empty_return, tool_error, timeout) that need no exhibit. Browser, edge and Python must agree.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const same = (a, b) => assert.equal(fs.readFileSync(path.resolve(a), 'utf8'), fs.readFileSync(path.resolve(b), 'utf8'), `${a} != ${b}`);

/** Mirror of static-suite/fixtures/bangla_prose_gen.py (BigInt keeps the LCG exact). */
function banglaProse(minBytes = 40000) {
  const syll = [];
  for (let c = 0x0995; c < 0x09b9; c += 1) if (![0x09a9, 0x09b1, 0x09b3, 0x09b4, 0x09b5].includes(c)) syll.push(String.fromCodePoint(c));
  const vow = ['', '\u09be', '\u09bf', '\u09c0', '\u09c1', '\u09c7', '\u09cb'];
  let state = 12345n;
  const rnd = (n) => {
    state = (state * 1103515245n + 12345n) % 2147483648n;
    return Number(state % BigInt(n));
  };
  const word = () => {
    let w = '';
    const k = 2 + rnd(3);
    for (let i = 0; i < k; i += 1) w += syll[rnd(syll.length)] + vow[rnd(vow.length)];
    return w;
  };
  const vocab = Array.from({ length: 200 }, word);
  const parts = [];
  let size = 0;
  while (size < minBytes) {
    const n = 6 + rnd(9);
    const s = `${Array.from({ length: n }, () => vocab[rnd(200)]).join(' ')}।`;
    parts.push(s);
    size += Buffer.byteLength(s, 'utf8') + 1;
  }
  return parts.join(' ');
}

async function load(tempRoot, rel, name) {
  const out = path.join(tempRoot, `${name}.mjs`);
  await esbuild({ entryPoints: [path.resolve(rel)], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  return import(pathToFileURL(out).href);
}

export async function runIntakeToleranceChecks(tempRoot) {
  same('src/features/r12/r12.antiRepetition.ts', 'supabase/functions/corpus-upload/r12_anti_repetition.ts');
  same('src/features/r12/r12.intakeTolerance.ts', 'supabase/functions/corpus-upload/r12_intake_tolerance.ts');

  const anti = await load(tempRoot, 'src/features/r12/r12.antiRepetition.ts', 'antiRepetitionTol');
  const prose = banglaProse();
  const sha = crypto.createHash('sha256').update(anti.compressionSample(prose)).digest('hex');
  const pySha = execFileSync('python3', ['-I', 'static-suite/fixtures/bangla_prose_gen.py', path.resolve('static-suite')], { encoding: 'utf8' }).trim();
  assert.equal(sha, pySha, 'browser and Python compression samples differ');
  assert.equal(await anti.checkExhibitCompressionRatio('c-1', 'e1', new TextEncoder().encode(prose)), null, 'genuine Bangla prose is not filler');
  const filler = 'শাখার মাসিক আদায় স্বাভাবিক আছে এবং বকেয়া নেই। '.repeat(900);
  assert.match((await anti.checkExhibitCompressionRatio('c-1', 'e1', new TextEncoder().encode(filler))) ?? '', /compresses/);
  assert.deepEqual([...anti.compressionSample('a \n\t  b\u0995')], [0x61, 0x20, 0x62, 0x95]);

  const tol = await load(tempRoot, 'src/features/r12/r12.intakeTolerance.ts', 'intakeTolerance');
  assert.ok(tol.sameExactAnswer(' সকাল  ১০টা\n', 'সকাল ১০টা'));
  assert.ok(tol.sameExactAnswer('\u09af\u09bc', '\u09df'));
  assert.ok(!tol.sameExactAnswer('১০টা', '১১টা'));
  assert.match(tol.exactMismatchMessage('c-1', 'a', 'b'), /^Case c-1: exact answer mismatch: answer "a" is not check.expected "b"$/);
  assert.ok(tol.isRoleEmail('iesg@ietf.org') && tol.isRoleEmail('httpbis-chairs@ietf.org'));
  assert.ok(!tol.isRoleEmail('chris.newman@sun.com'));
  // 23 Dec diagnostics: project mailing lists and the reserved example domains are nobody's own address.
  for (const a of ['python-dev@python.org', 'ietf-http-wg@w3.org', 'user@mail.example.com']) assert.ok(tol.isRoleEmail(a), a);
  for (const a of ['john-ietf@jck.com', 'lukasz@python.org', 'python-fan@gmail.com']) assert.ok(!tol.isRoleEmail(a), a);
  // A saved real page keeps its own tables; an invented one made of table rows is still refused.
  const table = Array.from({ length: 1500 }, (_, i) => `| ${i * 7919 % 9973} | ${(i * 31337 % 65521).toString(36)} entry ${i * i % 7907} | ${i * 104729 % 99991} |`).join('\n');
  assert.equal(anti.checkAntiRepetitionExhibit('c-1', 'e1', table, '.txt', true), null);
  assert.match(anti.checkAntiRepetitionExhibit('c-1', 'e1', table, '.txt') ?? '', /pipe/i);
  assert.equal(tol.manifestLicence({ license: 'CC-BY-4.0' }), 'CC-BY-4.0');
  assert.equal(tol.manifestLicence({ licence: ' ' }), '');

  for (const k of ['empty_return', 'tool_error', 'timeout']) assert.ok(!tol.refusalNeedsExhibit({ refusal_kind: k }), k);
  for (const k of ['relation_missing', 'entity_missing', 'conflict', 'superseded', null]) assert.ok(tol.refusalNeedsExhibit({ refusal_kind: k }), String(k));
  const notes = await load(tempRoot, 'src/features/r12/r12.noteFields.ts', 'noteFieldsTol');
  const plain = { task: 'reasoning.math', script: 'latin', answer: '12', refusal_kind: null, spans_required: null, messages: [{ role: 'user', content: '6 + 6?' }, { role: 'assistant', content: '12' }] };
  assert.equal(notes.validateNoteFields('c-1', plain, new Map()), null, 'null refusal_kind and spans_required mean absent');
  for (const f of ['src/features/r12/r12.exhibits.ts', 'supabase/functions/corpus-upload/r12_worker.ts']) {
    assert.match(fs.readFileSync(f, 'utf8'), /task === 'abstain' && refusalNeedsExhibit\(c\)/, `${f}: pageless holds need no exhibit`);
  }
  same('src/features/r12/r12.noteFields.ts', 'supabase/functions/corpus-upload/r12_note_fields.ts');

  const text = await load(tempRoot, 'src/features/r12/r12.textModel.ts', 'textModelTol');
  assert.equal(text.checkPii('Contact iesg@ietf.org', 'w1'), null);
  // 21 Dec diagnostics: registry and working-group lists in RFCs, and names that cannot exist.
  for (const a of ['jose-reg-review@ietf.org', 'cbor@ietf.org', 'review@ietf.org', 'ipr@tools.ietf.org', 'redacted@example.invalid']) assert.equal(text.checkPii(`Mail ${a}`, 'w1'), null, a);
  assert.match(text.checkPii('Mail someone@notietf.org', 'w1') ?? '', /possible personal email/);
  assert.match(text.checkPii('Mail chris.newman@sun.com', 'w1') ?? '', /possible personal email/);

  for (const f of ['src/features/r12/r12.grounding.ts', 'supabase/functions/corpus-upload/r12_grounding.ts']) {
    assert.match(fs.readFileSync(f, 'utf8'), /a web search case is "research"/, f);
  }
  const worker = fs.readFileSync('supabase/functions/corpus-upload/r12_worker.ts', 'utf8');
  for (const needle of ['sameExactAnswer(c.answer, expVal)', 'isRoleEmail(match[0])', 'MISSING_LICENCE_MESSAGE']) assert.ok(worker.includes(needle), needle);
}
