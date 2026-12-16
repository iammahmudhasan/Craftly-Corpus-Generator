#!/usr/bin/env node
/**
 * Prompt release automation (see docs/decisions/0002-prompt-release-and-push.md).
 *
 * Whoever pushes a prompt change, this keeps everything consistent:
 *   sync-copies  make the root and public prompt copies identical (the copy changed in the push wins)
 *   changelog    make sure public/prompt-changelog.json has release notes for the served prompt,
 *                taken from a "Prompt-Changelog:" block in the commit message or generated from the diff
 *   check        validate the changelog and copies (never fails on missing notes; it only warns)
 *
 * Usage: node scripts/prompt-release.mjs <command> [--base <sha>] [--head <sha>]
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROMPT_NAME = 'Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md';
export const PUBLIC_PROMPT = `public/${PROMPT_NAME}`;
export const ROOT_PROMPT = PROMPT_NAME;
export const CHANGELOG_PATH = 'public/prompt-changelog.json';
export const MAX_ENTRIES = 50;
const MAX_AUTO_ITEMS = 8;

/** Same 12-char fingerprint as the website and the push dispatcher. */
export function promptHash(text) {
  return crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex').slice(0, 12);
}

// ---------------------------------------------------------------------------
// Markdown section diff
// ---------------------------------------------------------------------------

function cleanHeading(raw) {
  return raw
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

/** Splits markdown into heading -> body, ignoring headings inside fenced code. */
export function splitSections(md) {
  const sections = new Map();
  let current = '(শুরুর অংশ)';
  let body = [];
  let inFence = false;
  const flush = () => {
    let key = current;
    for (let n = 2; sections.has(key); n++) key = `${current} (${n})`;
    sections.set(key, body.join('\n').trim());
  };
  for (const line of md.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const m = !inFence && /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      flush();
      current = cleanHeading(m[2]) || '(শিরোনামহীন অংশ)';
      body = [];
    } else {
      body.push(line);
    }
  }
  flush();
  return sections;
}

export function diffSections(oldMd, newMd) {
  const before = splitSections(oldMd);
  const after = splitSections(newMd);
  const changed = [];
  const added = [];
  const removed = [];
  for (const [heading, text] of after) {
    if (!before.has(heading)) added.push(heading);
    else if (before.get(heading) !== text) changed.push(heading);
  }
  for (const heading of before.keys()) if (!after.has(heading)) removed.push(heading);
  return { changed, added, removed };
}

export function autoChangesFromDiff(diff) {
  const items = [
    ...diff.changed.map((h) => `বদলানো অংশ: ${h}`),
    ...diff.added.map((h) => `নতুন অংশ: ${h}`),
    ...diff.removed.map((h) => `বাদ দেওয়া অংশ: ${h}`),
  ];
  if (items.length === 0) return ['ছোটখাটো সংশোধন (লেখা বা ফরম্যাট)।'];
  if (items.length > MAX_AUTO_ITEMS) {
    const rest = items.length - (MAX_AUTO_ITEMS - 1);
    return [...items.slice(0, MAX_AUTO_ITEMS - 1), `আরও ${toBnDigits(String(rest))}টি অংশ বদলেছে।`];
  }
  return items;
}

// ---------------------------------------------------------------------------
// Commit-message notes:  Prompt-Changelog:\n- item\n- item
// ---------------------------------------------------------------------------

export function parseCommitNotes(message) {
  const lines = String(message ?? '').replace(/\r\n/g, '\n').split('\n');
  const items = [];
  let title = '';
  for (let i = 0; i < lines.length; i++) {
    const t = /^Prompt-Title:\s*(.+)$/i.exec(lines[i].trim());
    if (t) title = t[1].trim().slice(0, 120);
    const m = /^Prompt-Changelog:\s*(.*)$/i.exec(lines[i].trim());
    if (!m) continue;
    if (m[1].trim()) items.push(m[1].trim());
    for (let j = i + 1; j < lines.length; j++) {
      const b = /^\s*[-*•]\s+(.+)$/.exec(lines[j]);
      if (b) items.push(b[1].trim());
      else if (lines[j].trim()) break;
    }
  }
  return { title, items: items.map((s) => s.slice(0, 300)).filter(Boolean) };
}

// ---------------------------------------------------------------------------
// Changelog file
// ---------------------------------------------------------------------------

export function toBnDigits(s) {
  return s.replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
}

/** YYYY-MM-DD and a Bangla date label in Bangladesh time. */
export function dhakaDate(date = new Date()) {
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(date);
  const [y, mo, d] = iso.split('-').map(Number);
  const months = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
  return { iso, label: `${toBnDigits(String(d))} ${months[mo - 1]} ${toBnDigits(String(y))}` };
}

export function emptyChangelog() {
  return { version: 1, entries: [] };
}

/** Returns a list of problems; an empty list means the file is valid. */
export function validateChangelog(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || obj.version !== 1 || !Array.isArray(obj.entries)) {
    return ['changelog must be {"version": 1, "entries": [...]}'];
  }
  const seen = new Set();
  obj.entries.forEach((e, i) => {
    if (!e || typeof e !== 'object') return errors.push(`entries[${i}] must be an object`);
    if (!/^[0-9a-f]{12}$/.test(e.hash ?? '')) errors.push(`entries[${i}].hash must be 12 hex chars`);
    if (seen.has(e.hash)) errors.push(`entries[${i}].hash duplicates an earlier entry`);
    seen.add(e.hash);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date ?? '')) errors.push(`entries[${i}].date must be YYYY-MM-DD`);
    if (typeof e.title !== 'string' || !e.title.trim()) errors.push(`entries[${i}].title is required`);
    if (!Array.isArray(e.changes) || e.changes.length === 0 || e.changes.some((c) => typeof c !== 'string' || !c.trim())) {
      errors.push(`entries[${i}].changes must be a non-empty list of strings`);
    }
  });
  if (obj.entries.length > MAX_ENTRIES) errors.push(`at most ${MAX_ENTRIES} entries`);
  return errors;
}

export function readChangelog(file) {
  try {
    const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
    return validateChangelog(obj).length === 0 ? obj : emptyChangelog();
  } catch {
    return emptyChangelog();
  }
}

export function writeChangelog(file, obj) {
  fs.writeFileSync(file, `${JSON.stringify(obj, null, 2)}\n`);
}

/** Adds release notes for `hash` at the top unless that version already has notes. */
export function addEntry(changelog, entry) {
  if (changelog.entries.some((e) => e.hash === entry.hash)) return { changelog, added: false };
  return { changelog: { version: 1, entries: [entry, ...changelog.entries].slice(0, MAX_ENTRIES) }, added: true };
}

export function buildEntry({ hash, changes, title, source, commit, date = new Date() }) {
  const d = dhakaDate(date);
  return {
    hash,
    date: d.iso,
    title: title || `প্রম্পট আপডেট — ${d.label}`,
    changes,
    source,
    ...(commit ? { commit } : {}),
  };
}

// ---------------------------------------------------------------------------
// Git helpers (CLI only)
// ---------------------------------------------------------------------------

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function isCommit(cwd, ref) {
  if (!ref || /^0+$/.test(ref)) return false;
  try {
    git(cwd, ['cat-file', '-e', `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function showFile(cwd, ref, file) {
  try {
    return git(cwd, ['show', `${ref}:${file}`]);
  } catch {
    return null;
  }
}

function resolveBase(cwd, explicit, changelog) {
  if (isCommit(cwd, explicit)) return explicit;
  const lastCommit = changelog.entries.find((e) => e.commit && isCommit(cwd, e.commit))?.commit;
  if (lastCommit) return lastCommit;
  return isCommit(cwd, 'HEAD~1') ? 'HEAD~1' : null;
}

function changedFiles(cwd, base) {
  if (!base) return [];
  try {
    return git(cwd, ['diff', '--name-only', base, 'HEAD']).split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export function syncCopies(cwd, base) {
  const pub = path.join(cwd, PUBLIC_PROMPT);
  const root = path.join(cwd, ROOT_PROMPT);
  const pubText = fs.existsSync(pub) ? fs.readFileSync(pub, 'utf8') : null;
  const rootText = fs.existsSync(root) ? fs.readFileSync(root, 'utf8') : null;
  if (pubText === null && rootText === null) return { action: 'none', reason: 'no prompt file' };
  if (pubText === rootText) return { action: 'none', reason: 'copies identical' };
  const changed = changedFiles(cwd, isCommit(cwd, base) ? base : null);
  const rootOnly = rootText !== null && (pubText === null || (changed.includes(ROOT_PROMPT) && !changed.includes(PUBLIC_PROMPT)));
  if (rootOnly) {
    fs.mkdirSync(path.dirname(pub), { recursive: true });
    fs.writeFileSync(pub, rootText);
    return { action: 'public_from_root', reason: 'only the root copy changed' };
  }
  fs.writeFileSync(root, pubText);
  return { action: 'root_from_public', reason: changed.includes(ROOT_PROMPT) ? 'both copies changed; the served public copy wins' : 'public copy changed' };
}

export function ensureChangelog(cwd, base, head) {
  const file = path.join(cwd, CHANGELOG_PATH);
  const current = fs.readFileSync(path.join(cwd, PUBLIC_PROMPT), 'utf8');
  const hash = promptHash(current);
  const changelog = readChangelog(file);
  if (changelog.entries.some((e) => e.hash === hash)) return { hash, added: false, reason: 'notes already exist' };

  const from = resolveBase(cwd, base, changelog);
  let notes = { title: '', items: [] };
  if (from) {
    try {
      const log = git(cwd, ['log', '--format=%B%x00', `${from}..${head || 'HEAD'}`, '--', PUBLIC_PROMPT, ROOT_PROMPT]);
      for (const msg of log.split('\0')) {
        const n = parseCommitNotes(msg);
        if (!notes.title && n.title) notes.title = n.title;
        notes.items.push(...n.items);
      }
    } catch {
      // No history available: fall back to the diff below.
    }
  }
  let changes = [...new Set(notes.items)];
  let source = 'commit';
  if (changes.length === 0) {
    const previous = from ? showFile(cwd, from, PUBLIC_PROMPT) ?? showFile(cwd, from, ROOT_PROMPT) : null;
    changes = previous === null ? ['নতুন prompt প্রকাশিত হয়েছে।'] : autoChangesFromDiff(diffSections(previous, current));
    source = 'auto';
  }
  let commit = '';
  try {
    commit = git(cwd, ['rev-parse', '--short=7', head || 'HEAD']).trim();
  } catch {
    commit = '';
  }
  const entry = buildEntry({ hash, changes, title: notes.title, source, commit });
  const res = addEntry(changelog, entry);
  writeChangelog(file, res.changelog);
  return { hash, added: true, source, base: from, changes };
}

export function check(cwd) {
  const errors = [];
  const warnings = [];
  const pubText = fs.readFileSync(path.join(cwd, PUBLIC_PROMPT), 'utf8');
  const rootText = fs.existsSync(path.join(cwd, ROOT_PROMPT)) ? fs.readFileSync(path.join(cwd, ROOT_PROMPT), 'utf8') : null;
  if (rootText !== null && rootText !== pubText) warnings.push('root and public prompt copies differ (the prompt-release workflow syncs them)');
  let obj = null;
  try {
    obj = JSON.parse(fs.readFileSync(path.join(cwd, CHANGELOG_PATH), 'utf8'));
  } catch (err) {
    errors.push(`${CHANGELOG_PATH} is missing or not JSON (${err.message})`);
  }
  if (obj) errors.push(...validateChangelog(obj).map((e) => `${CHANGELOG_PATH}: ${e}`));
  const hash = promptHash(pubText);
  if (obj && Array.isArray(obj.entries) && !obj.entries.some((e) => e?.hash === hash)) {
    warnings.push(`no release notes yet for prompt ${hash} (the prompt-release workflow adds them after push)`);
  }
  return { hash, errors, warnings };
}

function argValue(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  const cwd = process.cwd();
  const base = argValue(rest, '--base');
  const head = argValue(rest, '--head');
  if (cmd === 'sync-copies') {
    console.log(JSON.stringify(syncCopies(cwd, base)));
    return 0;
  }
  if (cmd === 'changelog') {
    console.log(JSON.stringify(ensureChangelog(cwd, base, head)));
    return 0;
  }
  if (cmd === 'check') {
    const res = check(cwd);
    for (const w of res.warnings) console.warn(`warning: ${w}`);
    for (const e of res.errors) console.error(`error: ${e}`);
    return res.errors.length ? 1 : 0;
  }
  console.error('usage: node scripts/prompt-release.mjs <sync-copies|changelog|check> [--base <sha>] [--head <sha>]');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
