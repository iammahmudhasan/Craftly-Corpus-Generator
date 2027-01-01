/** The shape of the code (docs/decisions/0071): no file needs itself over a detour, no failed action stays silent. Run from verify-corpus-sync. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));

/** Every circle of imports below a folder, types included: whoever reads one file of a circle has to read them all. */
export function importCircles(all, readText = (f) => fs.readFileSync(f, 'utf8')) {
  const known = new Set(all);
  const reach = (from, spec) => [spec, `${spec}.ts`, `${spec}.tsx`, `${spec}/index.ts`].map((s) => path.join(path.dirname(from), s)).find((f) => known.has(f));
  const needs = new Map(all.map((f) => [f, [...readText(f).matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)].map((m) => reach(f, m[1])).filter(Boolean)]));
  const [done, circles] = [new Set(), []];
  const visit = (file, way) => {
    if (way.includes(file)) return void circles.push([...way.slice(way.indexOf(file)), file].join(' > '));
    if (done.has(file)) return;
    needs.get(file).forEach((next) => visit(next, [...way, file]));
    done.add(file);
  };
  all.forEach((f) => visit(f, []));
  return circles;
}

export function runStructureChecks() {
  const pretend = { 'a/x.ts': "import { y } from './y';", 'a/y.ts': "import type { X } from './x';", 'a/z.ts': "import './x';" };
  assert.deepEqual(importCircles(Object.keys(pretend), (f) => pretend[f]), ['a/x.ts > a/y.ts > a/x.ts']);
  for (const dir of ['src', 'supabase/functions']) assert.deepEqual(importCircles(files(dir)), [], `${dir}: files that need each other`);

  const read = (p) => fs.readFileSync(p, 'utf8');
  const session = read('src/features/meetings/room/session.ts');
  assert.match(session, /show\(\{ mic: false, notice: 'A host muted you\.' \}\)/, 'the reason stays on the screen: nothing clears it a moment later');
  assert.match(session, /await asHost\(id, 'end'\);[\s\S]{0,60}catch \(err\) \{\s*complain\(err\);/, 'a meeting that could not be ended says so');
  assert.match(read('src/features/chat/components/ChatSection.tsx'), /setChatPrefs\(key, change\)\.then\(\(\) => setProblem\(null\), \(\) => setProblem\(/, 'pin, mute and archive say when they were not saved');

  // A check of the database that CI does not run is no check.
  const ci = read('.github/workflows/ci.yml');
  for (const sql of fs.readdirSync('scripts/local-staging').filter((f) => f.endsWith('.sql') && !/^(supabase-stub|workspace-seed|fingerprint)\.sql$/.test(f))) {
    assert.ok(ci.includes(`scripts/local-staging/${sql}`), `${sql} is not run by CI`);
  }

  const strict = JSON.parse(read('tsconfig.json')).compilerOptions;
  for (const rule of ['strict', 'noUnusedLocals', 'noUnusedParameters', 'noFallthroughCasesInSwitch', 'noImplicitReturns', 'noImplicitOverride']) assert.equal(strict[rule], true, rule);
  assert.equal(strict.allowUnreachableCode, false);
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.match(scripts.typecheck, /supabase\/functions\/tsconfig\.json/, 'the edge functions are type-checked too');
  for (const flow of fs.readdirSync('.github/workflows')) assert.match(read(`.github/workflows/${flow}`), /^permissions:/m, `${flow}: says what its token may do`);
}
