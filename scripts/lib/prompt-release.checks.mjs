/**
 * Checks for the prompt release pipeline (scripts/prompt-release.mjs, public/prompt-changelog.json,
 * the prompt-push dispatcher logic, and the website changelog parser). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

async function bundle(entry, tempRoot, name) {
  const outfile = path.join(tempRoot, `${name}.mjs`);
  await esbuild({ entryPoints: [path.resolve(entry)], outfile, bundle: true, platform: 'node', format: 'esm' });
  return import(pathToFileURL(outfile).href);
}

function gitIn(dir, args) {
  return execFileSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' },
  });
}

export async function runPromptReleaseChecks(tempRoot) {
  const rel = await import(pathToFileURL(path.resolve('scripts/prompt-release.mjs')).href);

  // The repository's own changelog must be valid; missing notes for the served prompt only warn.
  const repo = rel.check(process.cwd());
  assert.deepEqual(repo.errors, [], repo.errors.join('\n'));
  assert.equal(fs.existsSync(path.resolve('public/prompt-sw.js')), true);
  assert.equal(fs.existsSync(path.resolve('public/manifest.webmanifest')), true);
  assert.match(fs.readFileSync(path.resolve('public/prompt-sw.js'), 'utf8'), /addEventListener\('push'/);

  // Pure helpers.
  assert.equal(rel.promptHash('a\r\nb'), rel.promptHash('a\nb'));
  const notes = rel.parseCommitNotes('Fix prompt\n\nPrompt-Title: নতুন নিয়ম\nPrompt-Changelog:\n- প্রথম\n* দ্বিতীয়\n\nCo-Authored-By: x');
  assert.deepEqual(notes, { title: 'নতুন নিয়ম', items: ['প্রথম', 'দ্বিতীয়'] });
  assert.deepEqual(rel.parseCommitNotes('nothing here').items, []);
  const diff = rel.diffSections('# A\nx\n## B\ny\n```\n# not a heading\n```\n## C\nz', '# A\nx\n## B\ny2\n```\n# not a heading\n```\n## D\nw');
  assert.deepEqual(diff, { changed: ['B'], added: ['D'], removed: ['C'] });
  assert.deepEqual(rel.autoChangesFromDiff({ changed: [], added: [], removed: [] }), ['Minor wording and formatting fixes.']);
  assert.equal(rel.autoChangesFromDiff({ changed: Array.from({ length: 12 }, (_, i) => `S${i}`), added: [], removed: [] }).length, 8);
  assert.equal(rel.dhakaDate(new Date('2026-12-16T20:00:00Z')).iso, '2026-12-17');
  assert.equal(rel.dhakaDate(new Date('2026-12-16T20:00:00Z')).label, 'Dec 17, 2026');
  assert.ok(rel.validateChangelog({ version: 1, entries: [{ hash: 'x', date: '', title: '', changes: [] }] }).length >= 3);
  const one = rel.buildEntry({ hash: 'abcdefabcdef', changes: ['c'], source: 'auto', commit: 'abc1234', date: new Date('2026-12-16T00:00:00Z') });
  let cl = rel.addEntry(rel.emptyChangelog(), one);
  assert.equal(cl.added, true);
  assert.equal(rel.addEntry(cl.changelog, one).added, false);
  assert.deepEqual(rel.validateChangelog(cl.changelog), []);

  // End to end in a scratch git repo: prompt edit without notes, then with commit notes.
  const dir = fs.mkdtempSync(path.join(tempRoot, 'prompt-release-'));
  fs.mkdirSync(path.join(dir, 'public'));
  const write = (p, s) => fs.writeFileSync(path.join(dir, p), s);
  const read = (p) => fs.readFileSync(path.join(dir, p), 'utf8');
  gitIn(dir, ['init', '-q', '-b', 'main']);
  write(rel.PUBLIC_PROMPT, '# Prompt\nintro\n## Rules\nold\n');
  write(rel.ROOT_PROMPT, '# Prompt\nintro\n## Rules\nold\n');
  write(rel.CHANGELOG_PATH, JSON.stringify(rel.emptyChangelog()));
  gitIn(dir, ['add', '-A']);
  gitIn(dir, ['commit', '-q', '-m', 'init']);
  const base = gitIn(dir, ['rev-parse', 'HEAD']).trim();

  // Only the root copy was edited: public follows it.
  write(rel.ROOT_PROMPT, '# Prompt\nintro\n## Rules\nnew rule\n## Output\nzip\n');
  gitIn(dir, ['commit', '-q', '-am', 'edit root prompt']);
  assert.equal(rel.syncCopies(dir, base).action, 'public_from_root');
  assert.equal(read(rel.PUBLIC_PROMPT), read(rel.ROOT_PROMPT));
  let res = rel.ensureChangelog(dir, base, 'HEAD');
  assert.equal(res.added, true);
  assert.equal(res.source, 'auto');
  assert.deepEqual(res.changes, ['Updated section: Rules', 'New section: Output']);
  assert.equal(res.hash, rel.promptHash(read(rel.PUBLIC_PROMPT)));
  assert.equal(rel.ensureChangelog(dir, base, 'HEAD').added, false, 'idempotent');
  gitIn(dir, ['commit', '-q', '-am', 'release notes [prompt-release-bot]']);
  const second = gitIn(dir, ['rev-parse', 'HEAD']).trim();

  // Both copies edited, different text: the served public copy wins; commit notes are used.
  write(rel.PUBLIC_PROMPT, '# Prompt\nintro v3\n## Rules\nnew rule\n## Output\nzip\n');
  write(rel.ROOT_PROMPT, '# Prompt\nstale\n');
  gitIn(dir, ['commit', '-q', '-am', 'Tighten intro\n\nPrompt-Changelog:\n- Intro এখন আরও কড়া।']);
  assert.equal(rel.syncCopies(dir, second).action, 'root_from_public');
  assert.equal(read(rel.ROOT_PROMPT), read(rel.PUBLIC_PROMPT));
  res = rel.ensureChangelog(dir, second, 'HEAD');
  assert.equal(res.source, 'commit');
  assert.deepEqual(res.changes, ['Intro এখন আরও কড়া।']);
  const saved = JSON.parse(read(rel.CHANGELOG_PATH));
  assert.equal(saved.entries.length, 2);
  assert.equal(saved.entries[0].hash, res.hash, 'newest first');
  assert.deepEqual(rel.validateChangelog(saved), []);

  // A broken changelog file never blocks a release: it is rebuilt.
  write(rel.CHANGELOG_PATH, '{ not json');
  assert.equal(rel.ensureChangelog(dir, second, 'HEAD').added, true);
  assert.deepEqual(rel.validateChangelog(JSON.parse(read(rel.CHANGELOG_PATH))), []);

  // Dispatcher decisions and payloads (supabase/functions/prompt-push/release.ts).
  const disp = await bundle('supabase/functions/prompt-push/release.ts', tempRoot, 'promptPushRelease');
  assert.equal(await disp.promptHash('a\r\nb'), rel.promptHash('a\nb'), 'server and script hash agree');
  const now = Date.parse('2026-12-16T12:00:00Z');
  const st = (seen, notified, seenAt = '2026-12-16T11:55:00Z') => ({ last_seen_hash: seen, last_seen_at: seenAt, last_notified_hash: notified });
  assert.equal(disp.decideDispatch(st(null, null), 'aaa', true, now).kind, 'baseline');
  assert.equal(disp.decideDispatch(st('aaa', 'aaa'), 'aaa', true, now).kind, 'idle');
  assert.equal(disp.decideDispatch(st('aaa', 'aaa'), 'bbb', true, now).kind, 'send');
  assert.equal(disp.decideDispatch(st('aaa', 'aaa'), 'bbb', false, now).kind, 'pending');
  assert.equal(disp.decideDispatch(st('bbb', 'aaa'), 'bbb', false, now).kind, 'pending');
  assert.equal(disp.decideDispatch(st('bbb', 'aaa', '2026-12-16T11:00:00Z'), 'bbb', false, now).kind, 'send');
  const changelog = JSON.parse(fs.readFileSync(path.resolve(rel.CHANGELOG_PATH), 'utf8'));
  const entry = disp.findChangelogEntry(changelog, changelog.entries[0].hash);
  assert.equal(entry.title, changelog.entries[0].title);
  assert.equal(disp.findChangelogEntry({ entries: 'bad' }, 'x'), null);
  const payload = disp.buildPromptPayload('abcdefabcdef', null);
  assert.equal(payload.tag, 'craftly-prompt-abcdefabcdef');

  // Website parser tolerates bad entries and matches by hash.
  const web = await bundle('src/features/workspace/promptChangelog.model.ts', tempRoot, 'promptChangelogModel');
  const parsed = web.parsePromptChangelog({ entries: [null, { hash: 'zz' }, ...changelog.entries, { hash: 'abcdefabcdef', changes: [] }] });
  assert.equal(parsed.length, changelog.entries.length);
  assert.equal(web.findReleaseNote(parsed, changelog.entries[0].hash).title, changelog.entries[0].title);
  assert.equal(web.findReleaseNote(parsed, 'ffffffffffff'), null);
  // A phone shows whole sentences without code marks, the same from the server and the page.
  const lib = { changes: ['O2: a table of every field `library/index.json` needs (version, three dates, author, source_url, licence). Most refused ZIPs of 22 and 23 December lacked one of them.'] };
  const words = 'Use it for your next batch. What is new: A table of every field library/index.json needs (version, three dates, author, source_url, licence).';
  assert.deepEqual([disp.buildPromptPayload('abcdefabcdef', lib).body, web.releaseNotificationText(lib).body], [words, words]);
  for (const change of [lib.changes[0], 'R10 point 9: short.', `${'word '.repeat(60)}end`, ...changelog.entries.flatMap((e) => e.changes)]) {
    assert.equal(disp.plainNote(change), web.plainNote(change));
    assert.ok(disp.plainNote(change).length <= 140 && !disp.plainNote(change).includes('`'), change);
  }
  assert.equal(disp.plainNote('R10 point 9: short.'), 'Short.');
  assert.match(disp.plainNote('word '.repeat(60)), /word…$/);
  assert.equal(web.releaseNotificationText(null).title, 'New prompt to download');
  assert.deepEqual(web.parsePromptChangelog('nope'), []);
}
