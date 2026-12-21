/**
 * The validator faults behind a member's fix_rejects.py (21 Dec 2026), in TypeScript:
 * calc operands are traceable, a number in backticks is still checked (code is not),
 * markdown marks and curly quotes do not break an answer_span quote. The explanation
 * rows (Bangla-digit values, a rounded receipt) are in the intake fixture.
 * static-suite/test_member_rejects.py checks the same in Python. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const read = (p) => fs.readFileSync(p, 'utf8');
const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

function calcCase(expr, result, user, final) {
  return [
    { role: 'user', content: user },
    { role: 'assistant', content: 'Computing.', tool_calls: [{ id: 'k1', name: 'calc', arguments: { expression: expr } }] },
    { role: 'tool', tool_call_id: 'k1', content: result, execution_receipt: { tool_name: 'calc', code_sha256: sha(expr), verified_result: Number(result), stdout: result, exit_code: 0, result_sha256: sha(result) } },
    { role: 'assistant', content: final },
  ];
}

export async function runMemberRejectChecks(tempRoot) {
  for (const [src, edge] of [['receipts', 'r12_receipts'], ['noteFields', 'r12_note_fields'], ['intakeContract', 'r12_intake_contract']]) {
    assert.equal(read(`src/features/r12/r12.${src}.ts`), read(`supabase/functions/corpus-upload/${edge}.ts`), `edge ${edge}.ts is identical`);
  }
  const load = async (name) => {
    const out = path.join(tempRoot, `member-${name}.mjs`);
    await esbuild({ entryPoints: [path.resolve(`src/features/r12/r12.${name}.ts`)], outfile: out, bundle: true, platform: 'node', format: 'esm' });
    return import(pathToFileURL(out).href);
  };
  const receipts = await load('receipts');
  const notes = await load('noteFields');
  const trace = async (msgs) => (await receipts.validateCaseReceiptsDocReadAndNumbers('t-1', 'reasoning.math', msgs, new Map([['e1', 'rate sheet']]), msgs[3].content, msgs[3].content)).error;

  const yearly = '(1800*28+4500)*12';
  assert.equal(await trace(calcCase(yearly, '658800', '1800 sq ft at 28 taka plus 4500 a month. Yearly cost?', 'Over 12 months the yearly cost is 658800 taka.')), null, 'a calc operand is traceable');
  const hidden = await trace(calcCase('2*500', '1000', 'Rush fee is 500 taka, twice.', 'Two fees make `1000` taka; with tax it is `14800` taka.'));
  assert.ok(hidden && hidden.includes('number "14800" in answer is not traceable'), `a backticked number is checked: ${hidden}`);
  assert.equal(receipts.unwrapProseCode('seed `random.Random(42)` and `১,০৯০.৫০` টাকা'), 'seed `random.Random(42)` and ১,০৯০.৫০ টাকা');

  const sq = notes.squashText;
  assert.ok(sq('নিলে `P4`, `P2`, `P5` সবচেয়ে ভালো').includes(sq('P4, P2, P5')));
  assert.ok(sq('লেখা আছে: “Notice: tariff” [e1]').includes(sq('"Notice: tariff"')));
  assert.ok(sq('মাসিক **বিল: ৭৮০ টাকা**').includes(sq('বিল: ৭৮০ টাকা')));
}
