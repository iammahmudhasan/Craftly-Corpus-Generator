/**
 * Intake repeat keys (rule D1 of static-suite/intake_check.py; migration intake_hashes):
 * the edge's port of the lead's norm/h16 gives the same key as Python on Bangla, English and
 * mixed text; the sweep and export routes are wired; upload-only keys may download the list;
 * `craftly.mjs --intake-hashes FILE` pages through it; the API & CLI page shows the steps.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

export async function runIntakeHashChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'intake_hash.mjs');
  await build({ entryPoints: [path.resolve('supabase/functions/corpus-upload/intake_hash.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  const m = await import(pathToFileURL(outfile).href);
  const samples = [
    { messages: [{ role: 'user', content: 'চাঁদপুর অঞ্চলের মোট কোটা কত?' }, { role: 'assistant', content: 'মোট ৪৩৮৯ লিটার।' }], answer: '৪৩৮৯ লিটার' },
    { messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'What is the fee? (2026)' }, { role: 'assistant', content: 'It is 450 taka.' }], answer: '' },
    { messages: [{ role: 'user', content: 'ﬁle Ⅻ — Dhaka_Office' }, { role: 'assistant', content: 'ok' }], answer: { value: 3, unit: ['m', 's'] } },
    { messages: [{ role: 'user', content: 'ami jante chai: ফি কত?' }, { role: 'assistant', content: 'final' }], answer: 12.5 },
  ];
  const mine = [];
  for (const c of samples) mine.push(await m.intakeQaHash(c));
  // The lead's own functions, imported from the shipped file.
  const py = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("ic", "static-suite/intake_check.py")
ic = importlib.util.module_from_spec(spec); spec.loader.exec_module(ic)
out = []
for c in json.loads(sys.stdin.read()):
    users = [m for m in c["messages"] if m.get("role") == "user"]
    q = ic.txt(users[0].get("content")) if users else ""
    ans = ic.txt(c["answer"]); final = ic.txt(c["messages"][-1].get("content"))
    out.append(ic.h16(q + "||" + (ans or final)))
print(json.dumps(out))`;
  const theirs = JSON.parse(execFileSync('python3', ['-c', py], { input: JSON.stringify(samples) }).toString());
  assert.deepEqual(mine, theirs, 'intake keys match intake_check.py');
  assert.deepEqual(await m.intakeHashesOfCasesJsonl(`${JSON.stringify(samples[0])}\nnot json\n${JSON.stringify(samples[0])}\n`), [theirs[0]]);

  // Routes, cron and the database side.
  const index = read('supabase/functions/corpus-upload/index.ts');
  assert.match(index, /action === 'intake_hashes'\) return await handleIntakeHashes\(ctx\)/);
  assert.match(index, /scheduledAction === 'intake_hash_sweep'\) return jsonResponse\(await sweepIntakeHashes\(supabaseAdmin\), 200\)/);
  const route = read('supabase/functions/corpus-upload/intake_hashes_route.ts');
  for (const rpc of ['export_intake_hashes', 'list_uploads_for_intake_hashes', 'record_intake_hashes']) assert.match(route, new RegExp(`rpc\\('${rpc}'`));
  // r12.5-intake archives have no V21 MANIFEST.json: the sweep reads cases.jsonl without that rule.
  assert.match(route, /SWEEP_MAX_BYTES, \{ requireV21Roots: false \}\)/);
  const sql = read('supabase/migrations/20261220070000_intake_hashes.sql');
  const schema = read('supabase/schema.sql');
  for (const fn of ['export_intake_hashes(text, integer)', 'list_uploads_for_intake_hashes(integer)', 'record_intake_hashes(uuid, text[], text)']) {
    assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon, authenticated`), `${fn} is service role only`);
    assert.ok(schema.includes(`grant execute on function public.${fn} to service_role`), `schema.sql carries ${fn}`);
  }
  assert.match(sql, /u\.corpus_seq > 11414/);
  assert.match(sql, /'intake-hash-sweep'/);
  assert.match(read('supabase/functions/corpus-upload/upload_scope.ts'), /'intake_hashes',/);

  // CLI: pages through the list and writes one key per line.
  const cliOut = path.join(tempRoot, 'cli_intake_hashes.mjs');
  await build({ entryPoints: [path.resolve('scripts/lib/cli-case-hashes.mjs')], bundle: true, format: 'esm', platform: 'node', outfile: cliOut, logLevel: 'silent' });
  const cli = await import(pathToFileURL(cliOut).href);
  const pages = [{ hashes: ['b'.repeat(16), 'a'.repeat(16)], next_after: 'b'.repeat(16) }, { hashes: ['c'.repeat(16)], next_after: null }];
  const bodies = [];
  const file = path.join(tempRoot, 'intake-hashes.txt');
  const got = await cli.downloadIntakeHashes({
    apiUrl: 'https://x.supabase.co/functions/v1/corpus-api', apiKey: 'k', outFile: file,
    fetchImpl: async (url, init) => { assert.match(url, /action=intake_hashes/); bodies.push(JSON.parse(init.body)); return new Response(JSON.stringify(pages[bodies.length - 1]), { status: 200 }); },
  });
  assert.equal(got.hashes, 3);
  assert.deepEqual(bodies, [{}, { after: 'b'.repeat(16) }]);
  assert.equal(fs.readFileSync(file, 'utf8'), `${'a'.repeat(16)}\n${'b'.repeat(16)}\n${'c'.repeat(16)}\n`);
  assert.match(read('scripts/craftly-corpus.mjs'), /getCliArgValue\(args, '--intake-hashes'\)/);
  const guide = read('src/features/cli/cli.constants.ts');
  assert.ok(guide.includes('node craftly.mjs --intake-hashes intake-hashes.txt'), 'API & CLI page shows --intake-hashes');
  assert.ok(guide.includes('PRIOR_HASHES=intake-hashes.txt python3 -I static-suite/intake_check.py ./batch report.json'), 'API & CLI page shows intake_check.py');
}
