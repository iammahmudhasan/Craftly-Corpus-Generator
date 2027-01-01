/**
 * The review record repaired on upload (docs/decisions/0047): a case nobody reviewed gets the
 * auto-check record, a person's statement is never changed, and the browser, the edge function and
 * the CLI's Python agree row by row. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';
import { toEdge } from './r12-replay-copies.mjs';

const TODAY = '2027-01-01';
const AUTO = { reviewer: 'craftly-auto-check', date: TODAY, verdict: 'approved' };
const ROWS = [
  ['no record', {}, AUTO],
  ['null', { review: null }, AUTO],
  ['empty object', { review: {} }, AUTO],
  ['approved by nobody', { review: { reviewer: ' ', verdict: 'approved' } }, AUTO],
  ['Bangla digits', { review: { reviewer: 'reader-7', date: '২০২৬-১২-২০', verdict: 'approved' } }, { reviewer: 'reader-7', date: '2026-12-20', verdict: 'approved' }],
  ['a person approved', { review: { reviewer: 'reader-7', date: '2026-12-20', verdict: 'approved' } }, null],
  ['a person held it back', { review: { reviewer: 'reader-7', date: '2026-12-20', verdict: 'needs_fix' } }, null],
  ['held back without a name', { review: { verdict: 'rejected' } }, null],
  ['a named reviewer without a date', { review: { reviewer: 'reader-7', verdict: 'approved' } }, null],
  ['not an object', { review: 'approved' }, null],
];

const PY = `
import json, sys
sys.path.insert(0, sys.argv[1])
from r12_review_record import repair_review_record
rows = json.load(sys.stdin)
print(json.dumps([[repair_review_record(c, sys.argv[2]), c] for c in rows]))
`;

export async function runReviewRecordChecks(tempRoot) {
  const source = 'src/features/r12/r12.reviewRecord.ts';
  assert.equal(
    fs.readFileSync('supabase/functions/corpus-upload/r12_review_record.ts', 'utf8'),
    toEdge(fs.readFileSync(source, 'utf8')),
    'run node scripts/lib/r12-replay-copies.mjs'
  );
  const outfile = path.join(tempRoot, 'reviewRecord.mjs');
  await esbuild({ entryPoints: [path.resolve(source)], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const { repairReviewRecord } = await import(pathToFileURL(outfile).href);
  const python = JSON.parse(
    execFileSync('python3', ['-I', '-c', PY, path.resolve('static-suite'), TODAY], { input: JSON.stringify(ROWS.map(([, c]) => c)), encoding: 'utf8' })
  );
  ROWS.forEach(([name, before, after], i) => {
    const c = structuredClone(before);
    assert.equal(repairReviewRecord(c, TODAY), after !== null, name);
    assert.deepEqual(c, after ? { review: after } : before, name);
    assert.deepEqual(python[i], [after !== null, c], `${name}: Python differs`);
  });
}

/** The archive as the CLI sends it from a clone of the repository. */
export function prepareWithPython(zipBytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craftly-review-'));
  try {
    const script = 'import sys; sys.path.insert(0, sys.argv[1]); from r12_attribution import prepare_r12_upload_bytes as p; from pathlib import Path; Path(sys.argv[3]).write_bytes(p(Path(sys.argv[2]).read_bytes()))';
    fs.writeFileSync(path.join(dir, 'in.zip'), zipBytes);
    execFileSync('python3', ['-I', '-c', script, path.resolve('static-suite'), path.join(dir, 'in.zip'), path.join(dir, 'out.zip')]);
    return new Uint8Array(fs.readFileSync(path.join(dir, 'out.zip')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** The review records inside a ZIP, in case order. */
export function readReviews(zipBytes) {
  const script = 'import io, json, sys, zipfile; z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps([json.loads(x)["review"] for x in z.read("cases.jsonl").decode().split("\\n") if x.strip()]))';
  return JSON.parse(execFileSync('python3', ['-I', '-c', script], { input: zipBytes, encoding: 'utf8' }));
}
