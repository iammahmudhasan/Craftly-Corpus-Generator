/** What the workflows bring in from outside is pinned by content (docs/decisions/0079). Run from verify-corpus-sync. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitsOfTags, newest, readPins, readWorkflows, unreadable } from '../action-pins.mjs';

export function runActionPinsChecks() {
  const { problems, actions } = readWorkflows();
  assert.deepEqual(problems, []);
  assert.ok(actions.length >= 3);
  assert.equal(new Set(actions.map((a) => a.repo)).size, actions.length, 'one version of an action in every workflow');

  // The reader notices what it is for.
  const sha = 'a'.repeat(40);
  const bad = (line) => readPins(line).problems.length;
  for (const line of ['- uses: actions/checkout@v7', `- uses: actions/checkout@${sha}`, `  uses: "someone/thing/sub@main" # v1.0.0`, '- uses: docker://alpine:3', "- 'uses': a/b@v1", 'image: postgres:17', 'container: node:26', '- run: pip install asyncpg', '- run: npx -y thing', '- run: npm install -g x', '- run: curl -s https://x.sh | sudo bash'])
    assert.equal(bad(line), 1, line);
  for (const line of [`- uses: actions/checkout@${sha} # v7.0.1`, '- uses: ./.github/actions/own', `image: postgres:17@sha256:${'b'.repeat(64)}`, '- run: pip install --require-hashes -r r.txt', '- run: npm ci', '# uses: nothing']) assert.equal(bad(line), 0, line);
  assert.deepEqual([...commitsOfTags(`${sha}\trefs/tags/v1.0.0\n${'c'.repeat(40)}\trefs/tags/v1.0.0^{}\n${sha}\trefs/tags/v1`)], [['v1.0.0', 'c'.repeat(40)]]);
  assert.equal(newest(['v1.9.0', 'v1.10.0', 'v1.2.3']), 'v1.10.0');

  // A value GitHub cannot read stops every check without a word.
  for (const line of ['      - run: pip install --only-binary :all: -r r.txt', 'name: one: two', 'run: ends with a colon:']) assert.equal(unreadable(line).length, 1, line);
  for (const text of ["- run: 'pip install --only-binary :all: -r r.txt'", 'run: |\n  echo a: b\n  x: y: z\nname: fine', '- uses: a/b@c # v1: new', 'on: [push]', 'url: https://x.org:80/a', '# note: one: two', "if: ${{ a == 'b' }}"]) assert.deepEqual(unreadable(text), [], text);
  const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ci, /push:\n\s+branches: \[main, 'claude\/\*\*'\]/, 'the checks run before something goes live, not only after');

  // Only the workflow that pushes keeps the token on the disk of the runner.
  for (const flow of fs.readdirSync('.github/workflows')) {
    const text = fs.readFileSync(`.github/workflows/${flow}`, 'utf8');
    const checkouts = text.match(/uses: actions\/checkout@/g)?.length ?? 0;
    assert.equal(text.match(/persist-credentials: false/g)?.length ?? 0, flow === 'prompt-release.yml' ? 0 : checkouts, flow);
  }

  // An edge function holds the service key: what it imports is one version from the npm registry, the one the lockfile has.
  const locked = JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages;
  const seen = new Set();
  for (const file of fs.readdirSync('supabase/functions', { recursive: true }).filter((f) => f.endsWith('.ts'))) {
    for (const [, from] of fs.readFileSync(path.join('supabase/functions', file), 'utf8').matchAll(/(?:\bfrom|\bimport\(?|declare module)\s*['"]([a-z]+:[^'"]+)['"]/g)) {
      const [, name, version] = from.match(/^npm:((?:@[\w.-]+\/)?[\w.-]+)@(\d+\.\d+\.\d+)$/) ?? [];
      assert.ok(name || from.startsWith('node:'), `${file} imports ${from}: use npm:<name>@<exact version>`);
      if (!name) continue;
      seen.add(name);
      const ours = locked[`node_modules/${name}`]?.version;
      if (ours) assert.equal(version, ours, `${file}: ${name} has the version of package-lock.json`);
    }
  }
  assert.ok(seen.has('@supabase/supabase-js'));
}
