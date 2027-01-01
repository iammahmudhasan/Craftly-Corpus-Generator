// The mark corpus_check.py leaves in a ZIP (docs/decisions/0053): Python writes it, TypeScript reads it, repairs do not matter.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const MAKE = `
import io, json, sys, zipfile
sys.path.insert(0, "static-suite")
import corpus_check as c
def pack(files):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for p, t in files.items(): z.writestr(p, t)
    return b.getvalue()
def files(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z: return {n: z.read(n) for n in z.namelist()}
raw = pack({"manifest.json": "{}", "cases.jsonl": "{}\\n", "exhibits/b-1/e1.txt": "বাংলা পাতা", "exhibits/B/e.txt": "x", "library/index.json": "{}"})
passed = c.stamp(raw, True, True)
old = files(c.stamp(raw, True)); man = json.loads(old["manifest.json"]); del man["checker"]["gate"]; old["manifest.json"] = json.dumps(man).encode()
changed = files(passed); changed["cases.jsonl"] = b'{"a":1}\\n'
extra = files(passed); extra["exhibits/new.txt"] = b"y"
odd = files(raw); odd["manifest.json"] = b'{"checker":"pass"}'
for name, data in {"missing": raw, "passed": passed, "partial": c.stamp(raw, True), "partial-old": pack(old), "failed": c.stamp(raw, False), "changed": pack(changed), "changed-extra": pack(extra), "missing-odd": pack(odd)}.items():
    open(sys.argv[1] + "/" + name + ".zip", "wb").write(data)
`;

export async function runCheckerStampChecks(tempRoot) {
  const load = async (entry, name) => {
    const outfile = path.join(tempRoot, `${name}.mjs`);
    await build({ entryPoints: [path.resolve(entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
    return import(pathToFileURL(outfile).href);
  };
  const dir = path.join(tempRoot, 'checker-stamp');
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('python3', ['-c', MAKE, dir]);

  const { extractNormalizedZipEntries } = await load('src/lib/zipContentInspect.ts', 'stampZip');
  for (const entry of ['src/features/r12/r12.checkerStamp.ts', 'supabase/functions/corpus-upload/r12_checker_stamp.ts']) {
    const { readCheckerState, checkerAdvice } = await load(entry, path.basename(entry, '.ts'));
    for (const file of fs.readdirSync(dir)) {
      const files = await extractNormalizedZipEntries(new Uint8Array(fs.readFileSync(path.join(dir, file))));
      assert.equal(await readCheckerState(files), file.replace('.zip', '').split('-')[0], `${entry}: ${file}`);
    }
    assert.equal(await readCheckerState(null), 'missing');
    assert.equal(checkerAdvice('passed'), null);
    for (const state of ['missing', 'partial', 'failed', 'changed']) assert.match(checkerAdvice(state), /python3 corpus_check\.py corpus\.zip/);
  }

  const { snapshotZipFileToMemory } = await load('src/features/uploads/uploadSnapshot.service.ts', 'stampSnapshot');
  const snap = await snapshotZipFileToMemory(new File([fs.readFileSync(path.join(dir, 'passed.zip'))], 'corpus.zip'));
  assert.equal(snap.checker, 'passed', 'the website reads the mark also when it refuses the ZIP');
  assert.ok(snap.r12Defect);

  const { uncheckedItems, uncheckedSummary, checkerRequest } = await load('src/features/uploads/checkerNotice.model.ts', 'stampNotice');
  const queue = [['queued', 'missing'], ['failed', 'missing'], ['failed', 'failed'], ['queued', 'passed'], ['uploaded', 'missing'], ['failed', null], ['queued', 'changed']].map(([status, checker]) => ({ status, checker }));
  assert.equal(uncheckedItems(queue).length, 4, 'waiting or refused, and known not to have passed');
  assert.equal(uncheckedSummary(uncheckedItems(queue)), '2 ZIPs were not checked with the current corpus_check.py, 1 ZIP still has problems the checker found, 1 ZIP was changed after the check.');
  const short = [{ status: 'queued', checker: 'partial' }, { status: 'failed', checker: 'partial' }];
  assert.equal(uncheckedItems(short).length, 1, 'the short checker is named only when the ZIP was refused');
  assert.equal(uncheckedSummary(uncheckedItems(short)), '1 ZIP passed only the short or an older checker.');
  assert.match(checkerRequest(), /corpus_check\.py finish work\/ corpus\.zip/);

  const screen = fs.readFileSync('supabase/functions/corpus-upload/api_zip_screen.ts', 'utf8');
  assert.ok(screen.indexOf('readCheckerState(z.members)') < screen.indexOf('await screenR12Archive('), 'read before the screen repairs the files');
  const size = fs.readFileSync('static-suite/corpus_check.py', 'utf8');
  assert.match(size, /200 \* 1024 <= len\(raw\) <= 800 \* 1024/, 'the checker asks for the size the upload asks for');
}
