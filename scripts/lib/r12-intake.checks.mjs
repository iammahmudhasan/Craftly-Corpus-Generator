/**
 * Intake contract r12.5-intake/1 (INTAKE-CONTRACT.md, 20 Dec 2026). The TypeScript check runs
 * the fixture static-suite/fixtures/intake_contract_cases.json that test_r12_intake_contract.py
 * runs, so both runtimes give the same verdict on every case; the edge copy is identical; the
 * validators accept contract tool statuses (empty returns, recorded errors) and the
 * spans_required "one" list; intake_check.py ships beside the batch gate. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

export async function runIntakeContractChecks(tempRoot) {
  assert.equal(read('src/features/r12/r12.intakeContract.ts'), read('supabase/functions/corpus-upload/r12_intake_contract.ts'), 'r12_intake_contract.ts must be an identical copy');
  const outfile = path.join(tempRoot, 'r12_intake.mjs');
  await build({ entryPoints: [path.resolve('src/features/r12/r12.intakeContract.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  const m = await import(pathToFileURL(outfile).href);
  const fixture = JSON.parse(read('static-suite/fixtures/intake_contract_cases.json'));
  const texts = new Map(Object.entries(fixture.exhibit_texts));
  assert.ok(fixture.cases.length >= 30, 'intake fixture covers every rule');
  for (const row of fixture.cases) {
    const err = m.validateIntakeCase('c-1', row.case, texts, row.declared);
    if (row.error === null) assert.equal(err, null, `intake fixture "${row.name}" must pass`);
    else assert.ok(err && err.includes(row.error), `intake fixture "${row.name}" must fail with "${row.error}", got ${err}`);
  }
  assert.equal(m.intakeManifestError({}), null);
  assert.match(m.intakeManifestError({ contract: 'r12.5-intake/2' }), /contract must be "r12\.5-intake\/1"/);

  // Wiring: manifest, browser service, edge worker and Python validator all apply the contract.
  assert.match(read('src/features/r12/r12.manifest.ts'), /intakeManifestError\(manifest\)/);
  assert.match(read('src/features/r12/r12.service.ts'), /validateCaseGroundingAndMeta\(cid, c, exRes\.exhibitTexts, lastAssistantText, intakeContract\)/);
  const worker = read('supabase/functions/corpus-upload/r12_worker.ts');
  assert.match(worker, /intakeManifestError\(manifest\)/);
  assert.match(worker, /validateCaseGroundingAndMeta\(cid, c, exhibitTexts, lastAssistantText, intakeContract, options\?\.rulesAt \?\? Date\.now\(\)\)/);
  for (const p of ['src/features/r12/r12.grounding.ts', 'supabase/functions/corpus-upload/r12_grounding.ts']) {
    assert.match(read(p), /validateIntakeCase\(cid, c, exhibitTexts, intakeContractDeclared\)/, `${p} runs the intake check`);
  }
  const py = read('static-suite/r12_validator.py');
  assert.match(py, /intake_manifest_error\(manifest\)/);
  assert.match(py, /validate_intake_case\(cid, c, exhibit_texts, intake_declared\)/);

  // Contract statuses: an empty return is not matched against exhibits, and a recorded
  // none/error/timeout result is not a made-up error for the replay check.
  for (const p of ['src/features/r12/r12.exhibits.ts', 'supabase/functions/corpus-upload/r12_worker.ts']) {
    assert.match(read(p), /intake status "none"\) found nothing to match/, `${p} skips empty returns`);
  }
  assert.match(py, /intake status "none"\) found nothing to match/);
  for (const p of ['src/features/r12/r12.replay.ts', 'supabase/functions/corpus-upload/r12_replay.ts']) {
    assert.match(read(p), /m\.status === 'none' \|\| m\.status === 'error' \|\| m\.status === 'timeout'\) continue;/, `${p} keeps recorded failures`);
  }
  assert.ok(fs.existsSync(path.resolve('static-suite/intake_check.py')), 'static-suite/intake_check.py ships with the repo');

  // A contract batch is measured by its six behaviours, not the old task and skill mix.
  const mixOut = path.join(tempRoot, 'r12_mix.mjs');
  await build({ entryPoints: [path.resolve('src/features/r12/r12.wave2Mix.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: mixOut, logLevel: 'silent' });
  const mix = await import(pathToFileURL(mixOut).href);
  const pilot = Array.from({ length: 60 }, (_, i) => ({ case_id: `p-${i}`, task: 'research.web', answer: `answer ${i}`, messages: [{ role: 'assistant', content: 'x'.repeat(160) }] }));
  const metas = pilot.map((_, i) => ({ familyId: `f-${Math.floor(i / 5)}`, split: 'train', skill: 'research' }));
  const stats = { noiseCases: 0, multiExhibit2Plus: 0, assistantChars: 9000, toolChars: 1000 };
  assert.ok(mix.validateBatchCourseMix(pilot, metas, stats), 'the portfolio mix still applies without the contract');
  assert.equal(mix.validateBatchCourseMix(pilot, metas, { ...stats, intakeContract: true }), null);
  for (const p of ['src/features/r12/r12.wave2Mix.ts', 'supabase/functions/corpus-upload/r12_grounding.ts']) {
    assert.match(read(p), /if \(stats\.intakeContract\) return checkUniversalQuality\(\);/, `${p} skips the portfolio mix for contract batches`);
  }
  assert.match(read('static-suite/r12_validator.py'), /"intake_contract": intake_declared,/);
}
