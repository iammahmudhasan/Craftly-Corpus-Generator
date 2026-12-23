/** Pure prompt-release logic for the prompt-push dispatcher (no I/O). */

export interface ChangelogEntry {
  hash: string;
  date: string;
  title: string;
  changes: string[];
}

export interface DispatchState {
  last_seen_hash: string | null;
  last_seen_at: string | null;
  last_notified_hash: string | null;
}

export type DispatchDecision =
  | { kind: 'baseline' }
  | { kind: 'idle' }
  | { kind: 'pending'; reason: 'new_hash' | 'awaiting_release_notes' }
  | { kind: 'send' };

/** How long a new prompt may wait for its release notes before it is announced without them. */
export const RELEASE_NOTES_GRACE_MS = 15 * 60 * 1000;
export const PROMPT_TAG_PREFIX = 'craftly-prompt-';

/** Same 12-char fingerprint the website computes (SHA-256 of the LF-normalized text). */
export async function promptHash(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text.replace(/\r\n/g, '\n'));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 12);
}

/** Finds the release notes for one prompt version in prompt-changelog.json (tolerates bad input). */
export function findChangelogEntry(json: unknown, hash: string): ChangelogEntry | null {
  const entries = json && typeof json === 'object' ? (json as { entries?: unknown }).entries : null;
  if (!Array.isArray(entries)) return null;
  for (const raw of entries) {
    if (!raw || typeof raw !== 'object') continue;
    const e = raw as Record<string, unknown>;
    if (e.hash !== hash || typeof e.title !== 'string') continue;
    const changes = Array.isArray(e.changes) ? e.changes.filter((c): c is string => typeof c === 'string' && !!c.trim()) : [];
    return { hash, date: typeof e.date === 'string' ? e.date : '', title: e.title, changes };
  }
  return null;
}

/**
 * Decides what one dispatcher run does. The first run only records a baseline so
 * enabling the feature never announces an old prompt. A new version is announced
 * once its release notes are published, or after a grace period without them.
 */
export function decideDispatch(
  state: DispatchState,
  liveHash: string,
  hasNotes: boolean,
  nowMs: number
): DispatchDecision {
  if (!state.last_notified_hash) return { kind: 'baseline' };
  if (liveHash === state.last_notified_hash) return { kind: 'idle' };
  if (liveHash !== state.last_seen_hash) {
    return hasNotes ? { kind: 'send' } : { kind: 'pending', reason: 'new_hash' };
  }
  if (hasNotes) return { kind: 'send' };
  const seenAt = state.last_seen_at ? Date.parse(state.last_seen_at) : NaN;
  if (Number.isFinite(seenAt) && nowMs - seenAt < RELEASE_NOTES_GRACE_MS) {
    return { kind: 'pending', reason: 'awaiting_release_notes' };
  }
  return { kind: 'send' };
}

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  hash: string;
}

/* The same words are in src/features/workspace/promptChangelog.model.ts; prompt-release.checks.mjs compares them. */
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

/** Notification text for a prompt version; falls back to a generic message without notes. */
export function buildPromptPayload(hash: string, entry: ChangelogEntry | null): PushPayload {
  const first = entry?.changes[0];
  return {
    title: 'New prompt to download',
    body: first
      ? `Use it for your next batch. What is new: ${plainNote(first)}`
      : 'A new training prompt is ready. Use it for your next batch.',
    tag: `${PROMPT_TAG_PREFIX}${hash}`,
    url: '/',
    hash,
  };
}
