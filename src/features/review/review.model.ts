import { REVIEW_CRITERIA } from './review.constants';
import type { ReviewCase, ReviewExhibit, ReviewMessage, ReviewScores, ReviewVerdict } from './review.types';

type Json = Record<string, unknown>;

const asText = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v, null, 2));

/** Finds the case list in an archive: r12.1 uses `cases.jsonl`, v22 uses `CASES.jsonl`. */
export function findCasesEntry(names: Iterable<string>): string | null {
  const all = Array.from(names);
  return all.find((n) => n === 'cases.jsonl') ?? all.find((n) => n === 'CASES.jsonl') ?? all.find((n) => /(^|\/)cases\.jsonl$/i.test(n)) ?? null;
}

function normaliseMessages(raw: unknown): ReviewMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((m: Json) => ({
    role: asText(m?.role) || 'unknown',
    content: asText(m?.content),
    toolCalls: Array.isArray(m?.tool_calls)
      ? (m.tool_calls as Json[]).map((c) => ({
          name: asText(c?.name ?? (c?.function as Json)?.name),
          args: asText(c?.arguments ?? (c?.function as Json)?.arguments),
        }))
      : [],
  }));
}

function normaliseExhibits(raw: unknown, readText: (path: string) => string | null): ReviewExhibit[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((e: Json, i) => {
    const path = asText(e?.path);
    return {
      id: asText(e?.exhibit_id ?? e?.id) || `e${i + 1}`,
      title: asText(e?.title ?? e?.kind),
      path,
      text: path ? readText(path) : null,
    };
  });
}

/** Parses one JSONL line from either archive format into a ReviewCase. */
export function normaliseCase(line: string, readText: (path: string) => string | null): ReviewCase | null {
  let c: Json;
  try {
    c = JSON.parse(line) as Json;
  } catch {
    return null;
  }
  const caseId = asText(c.case_id ?? c.id).trim();
  if (!caseId) return null;
  const review = c.review as Json | undefined;
  return {
    caseId,
    task: asText(c.task ?? c.track) || 'unknown',
    language: asText(c.language) || '—',
    difficulty: asText(c.difficulty) || '—',
    messages: normaliseMessages(c.messages),
    exhibits: normaliseExhibits(c.exhibits, readText),
    answer: c.answer == null ? null : asText(c.answer),
    selfReportedVerdict: review ? asText(review.verdict) || null : null,
  };
}

/** Reads all cases from unzipped archive entries. */
export function parseArchiveCases(entries: Map<string, Uint8Array>): ReviewCase[] {
  const decoder = new TextDecoder('utf-8');
  const readText = (path: string) => {
    const bytes = entries.get(path.replace(/^\.?\//, ''));
    return bytes ? decoder.decode(bytes) : null;
  };
  const casesPath = findCasesEntry(entries.keys());
  const text = casesPath ? readText(casesPath) : null;
  if (!text) return [];
  return text
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => normaliseCase(l, readText))
    .filter((c): c is ReviewCase => c !== null);
}

/** Small deterministic PRNG so a given archive always yields the same sample. */
function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** Picks `count` distinct random cases, stable for the same seed. */
export function pickSampleCases<T>(cases: readonly T[], count: number, seed: string): T[] {
  const rand = seededRandom(seed);
  const pool = [...cases];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(0, Math.min(count, pool.length)));
}

export function emptyScores(): Partial<ReviewScores> {
  return {};
}

export function isCompleteScores(scores: Partial<ReviewScores>): scores is ReviewScores {
  return REVIEW_CRITERIA.every((c) => Number.isInteger(scores[c.id]) && scores[c.id]! >= 1 && scores[c.id]! <= 5);
}

export function overallScore(scores: Partial<ReviewScores>): number | null {
  if (!isCompleteScores(scores)) return null;
  const sum = REVIEW_CRITERIA.reduce((acc, c) => acc + scores[c.id], 0);
  return Math.round((sum / REVIEW_CRITERIA.length) * 100) / 100;
}

/** Same rule the database enforces: a non-approved verdict needs a written reason. */
export function reviewFormError(
  scores: Partial<ReviewScores>,
  verdict: ReviewVerdict | null,
  notes: string
): string | null {
  if (!isCompleteScores(scores)) return 'Score every criterion from 1 to 5.';
  if (!verdict) return 'Choose a verdict.';
  if (verdict !== 'approved' && !notes.trim()) return 'Explain what is wrong so the contributor can fix it.';
  return null;
}

/** Maps database error codes to readable messages. */
export function describeReviewError(message: string): string {
  if (message.includes('admin_only')) return 'Only admins can review cases.';
  if (message.includes('cannot_review_own_archive')) return 'You cannot review your own archive.';
  if (message.includes('notes_required')) return 'Explain what is wrong so the contributor can fix it.';
  if (message.includes('archive_not_found')) return 'This archive was deleted or moved to trash.';
  if (message.includes('invalid_score')) return 'Score every criterion from 1 to 5.';
  return message;
}
