/**
 * Release notes for prompt versions, read from public/prompt-changelog.json.
 * Notes are keyed by the prompt's 12-char content hash, so they can never describe the wrong prompt.
 */
export interface PromptReleaseNote {
  hash: string;
  date: string;
  title: string;
  changes: readonly string[];
  /** 'manual' | 'commit' | 'auto' (generated from the prompt diff) */
  source: string;
}

const HASH_RE = /^[0-9a-f]{12}$/;
const MAX_ITEMS = 20;

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** Parses the changelog defensively; malformed entries are skipped instead of breaking the page. */
export function parsePromptChangelog(raw: unknown): PromptReleaseNote[] {
  if (!raw || typeof raw !== 'object') return [];
  const entries = (raw as { entries?: unknown }).entries;
  if (!Array.isArray(entries)) return [];
  const out: PromptReleaseNote[] = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    const r = e as Record<string, unknown>;
    const hash = cleanText(r.hash, 12);
    if (!HASH_RE.test(hash)) continue;
    const changes = Array.isArray(r.changes)
      ? r.changes.map((c) => cleanText(c, 300)).filter(Boolean).slice(0, MAX_ITEMS)
      : [];
    if (changes.length === 0) continue;
    out.push({
      hash,
      date: cleanText(r.date, 10),
      title: cleanText(r.title, 120) || 'Prompt update',
      changes,
      source: cleanText(r.source, 20) || 'manual',
    });
  }
  return out;
}

export function findReleaseNote(notes: readonly PromptReleaseNote[], hash: string): PromptReleaseNote | null {
  if (!hash) return null;
  return notes.find((n) => n.hash === hash) ?? null;
}

/** A release note as somebody reads it on a phone: without the section it is about and code marks, and only whole sentences. */
export function plainNote(change: string, most = 140): string {
  const text = change.replace(/`/g, '').replace(/^(?:New section )?[A-Z]\d+(?:\.\d+)?(?: point \d+)?:\s*/, '').replace(/\s+/g, ' ').trim();
  const line = text.charAt(0).toUpperCase() + text.slice(1);
  if (line.length <= most) return line;
  const ends = [...line.matchAll(/[.!?](?= )/g)].map((m) => m.index + 1).filter((i) => i <= most);
  if (ends.length) return line.slice(0, ends[ends.length - 1]);
  const cut = line.slice(0, most - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:.]+$/, '')}…`;
}

/** One-line notification text for a prompt version, with or without notes. */
export function releaseNotificationText(note: PromptReleaseNote | null): { title: string; body: string } {
  const body = note ? `Use it for your next batch. What is new: ${plainNote(note.changes[0])}` : 'A new training prompt is ready. Use it for your next batch.';
  return { title: 'New prompt to download', body };
}
