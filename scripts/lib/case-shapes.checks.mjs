/**
 * Checks for the templated-work gate (ADR 0019): cases that differ only in names and numbers
 * share a shape key, cases written separately do not; both screens put the keys in the
 * summary; the API and signed CLI paths refuse on the database's answer and store nothing;
 * receipts never carry the keys. The SQL itself runs in CI job `schema` (case-shapes.sql).
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

async function bundle(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, name);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

export async function runCaseShapeChecks(tempRoot) {
  const { shapeKeys, caseShapeKeys } = await bundle(tempRoot, 'src/features/r12/r12.caseShape.ts', 'caseShape.mjs');
  const share = (a, b) => a.some((k) => b.includes(k));
  const rent = (name, n, m) => shapeKeys(
    `${name} rents a shop for ${n} taka a month and pays ${m} taka as a service charge. What does the shop cost in a year with the charge?`,
    `The rent for a year is ${n * 12} taka and the service charge is ${m} taka, so ${name} pays ${n * 12 + m} taka for the shop in a year.`
  );
  const a = rent('Karim', 5000, 900);
  assert.equal(a.length, 5);
  assert.ok(a.every((k) => Number.isInteger(k) && Math.abs(k) <= 2 ** 31), 'keys fit an INTEGER column');
  assert.deepEqual(a, rent('Karim', 7100, 450), 'numbers do not count');
  assert.deepEqual(
    shapeKeys('করিম মাসে ৫০০০ টাকা ভাড়া দেয়, বছরে মোট কত টাকা দেয়?', 'বছরে মোট ৬০০০০ টাকা দেয়, কারণ বারো মাস ধরে একই ভাড়া চলে।'),
    shapeKeys('করিম মাসে ৭২০০ টাকা ভাড়া দেয়, বছরে মোট কত টাকা দেয়?', 'বছরে মোট ৮৬৪০০ টাকা দেয়, কারণ বারো মাস ধরে একই ভাড়া চলে।'),
    'Bangla digits do not count'
  );
  assert.equal(share(a, shapeKeys(
    'Which part of the port of Chattogram opened first, and what did the page say about the reason?',
    'The jetties on the Karnaphuli opened first; the page says the railway needed a direct link to ships carrying tea and jute.'
  )), false, 'separate cases share nothing');
  assert.deepEqual(shapeKeys('Hi', 'Hello there.'), [], 'too short to compare');
  assert.deepEqual(
    caseShapeKeys({ messages: [{ role: 'system', content: 'x' }, { role: 'user', content: 'Q one two three four five six' }, { role: 'assistant', content: 'plan' }, { role: 'tool', content: 'y' }, { role: 'assistant', content: 'seven eight nine ten eleven twelve' }] }),
    shapeKeys('Q one two three four five six', 'seven eight nine ten eleven twelve'),
    'first question and last answer'
  );

  for (const f of ['src/features/r12/r12.service.ts', 'supabase/functions/corpus-upload/r12_worker.ts']) {
    assert.match(read(f), /shape_keys: Object\.fromEntries\(parsedCases\.map\(/, f);
  }
  const shapes = await bundle(tempRoot, 'supabase/functions/corpus-upload/case_shapes.ts', 'caseShapesEdge.mjs');
  assert.deepEqual(shapes.publicSummary({ case_count: 3, shape_keys: { c: [1] } }), { case_count: 3 });
  const asked = [];
  const admin = (reply) => ({ rpc: async (fn, args) => { asked.push([fn, args]); return reply; } });
  assert.equal(await shapes.caseShapeRefusal(admin({ data: 'Templated cases: 9 of 10', error: null }), { shape_keys: { c: [1] } }, 'u'), 'Templated cases: 9 of 10');
  assert.deepEqual(asked[0], ['case_shape_refusal', { p_keys: { c: [1] }, p_uploader: 'u' }]);
  assert.equal(await shapes.caseShapeRefusal(admin({ data: null, error: null }), { shape_keys: { c: [1] } }, 'u'), null);

  // Every receipt and response uses the summary without the keys.
  for (const f of ['api_zip_publish.ts', 'signed_cli_upload.ts']) {
    assert.match(read(`supabase/functions/corpus-upload/${f}`), /r12_summary: publicSummary\(screened\.summary\)/, f);
  }
  const screen = read('supabase/functions/corpus-upload/api_zip_screen.ts');
  assert.ok(screen.indexOf('caseShapeRefusal(supabaseAdmin') > 0 && screen.indexOf('caseShapeRefusal(supabaseAdmin') < screen.indexOf('return { screened, sourceSha }'));
  assert.match(read('supabase/functions/corpus-upload/cli_routes.ts'), /shapeRefusal: \(summary\) => caseShapeRefusal\(/);
  assert.match(read('supabase/functions/corpus-upload/server_screen.ts'), /rpc\('record_case_shapes'/);

  const sql = read('supabase/migrations/20261222060000_case_shapes.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql holds the case_shapes migration verbatim');
  assert.equal(/TO (anon|authenticated)\b/.test(sql), false, 'the shape functions are service-only');

  // Phone alerts: urgent, so Android delivers them to a sleeping phone; a repeated tag alerts again.
  assert.match(read('supabase/functions/prompt-push/push.ts'), /urgency: 'high'/);
  assert.match(read('public/prompt-sw.js'), /renotify: true/);
}
