#!/usr/bin/env node
/**
 * Everything a workflow brings in from outside is named by its content, not by a name its owner can move
 * (docs/decisions/0079). A tag like v7 can be pointed at other code tomorrow; a commit cannot.
 *
 *   node scripts/action-pins.mjs            are all pinned? (also part of npm run test:sync)
 *   node scripts/action-pins.mjs --online   and is each commit the version its comment names, is there a newer one?
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** What is wrong with the text of one workflow, and the actions it uses. */
/**
 * Values GitHub cannot read: a colon and a space inside a value without quotes. The whole workflow is then refused and
 * none of its checks run, which looks like nothing at all.
 */
export function unreadable(text) {
  const found = [];
  let block = -1;
  text.split('\n').forEach((line, i) => {
    const indent = line.search(/\S/);
    if (indent < 0 || (block >= 0 && indent > block)) return;
    block = -1;
    const [, lead, value] = line.match(/^(\s*(?:-\s+)*)(?:[\w.-]+|"[^"]*"|'[^']*')\s*:\s+(\S.*)$/) ?? [];
    if (!value || line.trim().startsWith('#')) return;
    if (/^[|>][-+\d]*(\s+#.*)?$/.test(value)) block = lead.length;
    else if (!/^["'[{#]/.test(value) && /:(\s|$)/.test(value.replace(/\s#.*$/, ''))) found.push(`line ${i + 1}: ${line.trim()} (put the value in quotes)`);
  });
  return found;
}

export function readPins(text) {
  const problems = [];
  const actions = [];
  text.split('\n').forEach((line, i) => {
    const at = `line ${i + 1}: ${line.trim()}`;
    const uses = line.match(/^\s*(?:-\s*)?["']?uses["']?\s*:\s*["']?([^\s"'#]+)["']?\s*(?:#\s*(\S+))?/);
    if (uses && !uses[1].startsWith('./')) {
      const [, repo, sha] = uses[1].match(/^([\w.-]+\/[\w.-]+)(?:\/[\w./-]+)?@([0-9a-f]{40})$/) ?? [];
      if (!sha) problems.push(`${at} (pin the 40-character commit)`);
      else if (!/^v\d+\.\d+\.\d+$/.test(uses[2] ?? '')) problems.push(`${at} (name its version after the commit: # v1.2.3)`);
      else actions.push({ repo, sha, version: uses[2] });
    } else if (/^\s*(?:image|container)\s*:\s*\S/.test(line) && !/@sha256:[0-9a-f]{64}\s*$/.test(line)) problems.push(`${at} (pin the image: @sha256:…)`);
    if (/\bpip3? install\b/.test(line) && !/--require-hashes/.test(line)) problems.push(`${at} (pip install --require-hashes -r …)`);
    if (/\bnpx\s+(?!--no-install)|\bnpm (?:i|install|exec)\b/.test(line)) problems.push(`${at} (npm ci, from the lockfile)`);
    if (/\b(?:curl|wget)\b.*\|\s*(?:sudo\s+)?(?:ba)?sh\b/.test(line)) problems.push(`${at} (never pipe a download into a shell)`);
  });
  return { problems, actions };
}

export function readWorkflows(dir = '.github/workflows') {
  const problems = [];
  const actions = new Map();
  for (const name of fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    const found = readPins(text);
    problems.push(...[...unreadable(text), ...found.problems].map((p) => `${name}, ${p}`));
    for (const a of found.actions) actions.set(`${a.repo}@${a.sha} ${a.version}`, a);
  }
  return { problems, actions: [...actions.values()] };
}

/** tag -> commit; an annotated tag is listed twice and its ^{} line names the commit. */
export function commitsOfTags(lsRemote) {
  const tags = new Map();
  for (const line of lsRemote.split('\n')) {
    const [, sha, tag] = line.match(/^([0-9a-f]{40})\s+refs\/tags\/(v\d+\.\d+\.\d+)(?:\^\{\})?$/) ?? [];
    if (sha) tags.set(tag, sha);
  }
  return tags;
}

const parts = (v) => v.slice(1).split('.').map(Number);
export const newest = (versions) => [...versions].sort((a, b) => parts(a).reduce((d, n, i) => d || parts(b)[i] - n, 0))[0];

function online(actions) {
  let wrong = 0;
  for (const { repo, sha, version } of actions) {
    const tags = commitsOfTags(execFileSync('git', ['ls-remote', '--tags', `https://github.com/${repo}`], { encoding: 'utf8', timeout: 60_000 }));
    const latest = newest(tags.keys());
    if (tags.get(version) !== sha) {
      wrong += 1;
      console.error(`✗ ${repo}: ${sha} is not ${version} (that is ${tags.get(version) ?? 'no tag'})`);
    } else console.log(`✓ ${repo} ${version}${latest === version ? ', the newest' : `; newest is ${latest}: ${repo}@${tags.get(latest)} # ${latest}`}`);
  }
  return wrong;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { problems, actions } = readWorkflows();
  for (const p of problems) console.error(`✗ ${p}`);
  const wrong = problems.length + (process.argv.includes('--online') ? online(actions) : 0);
  if (!wrong) console.log('Everything the workflows bring in is pinned.');
  process.exitCode = wrong ? 1 : 0;
}
