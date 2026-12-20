import { HIGHLIGHT_QUOTE_MAX, HIGHLIGHTS_MAX } from './review.constants';
import { checkCaseQuotes } from './review.quotes';
import { REVIEW_CRITERIA } from './review.rubric';
import type {
  GateFlagRow,
  ReviewAssignmentRef,
  ReviewCase,
  ReviewErrorTag,
  ReviewExhibit,
  ReviewHighlight,
  ReviewItem,
  ReviewMessage,
  ReviewScores,
  ReviewVerdict,
} from './review.types';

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
    quoteChecks: checkCaseQuotes(c, readText),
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

export function isCompleteScores(scores: Partial<ReviewScores>): scores is ReviewScores {
  return REVIEW_CRITERIA.every((c) => Number.isInteger(scores[c.id]) && scores[c.id]! >= 1 && scores[c.id]! <= 5);
}

export function overallScore(scores: Partial<ReviewScores>): number | null {
  if (!isCompleteScores(scores)) return null;
  const sum = REVIEW_CRITERIA.reduce((acc, c) => acc + scores[c.id], 0);
  return Math.round((sum / REVIEW_CRITERIA.length) * 100) / 100;
}

/** Same rules the database enforces: six scores, a verdict, and a reason plus a defect tag unless approved. */
export function reviewFormError(
  scores: Partial<ReviewScores>,
  verdict: ReviewVerdict | null,
  notes: string,
  errorTags: readonly ReviewErrorTag[] = []
): string | null {
  if (!isCompleteScores(scores)) return 'Score every criterion from 1 to 5.';
  if (!verdict) return 'Choose a verdict.';
  if (verdict !== 'approved' && errorTags.length === 0) return 'Pick at least one defect tag.';
  if (verdict !== 'approved' && !notes.trim()) return 'Explain what is wrong so the contributor can fix it.';
  return null;
}

/**
 * Pairs claimed assignments with the cases read from the archive.
 * Returns null when any claimed case is missing from the archive.
 */
export function matchAssignments(assignments: readonly ReviewAssignmentRef[], cases: readonly ReviewCase[]): ReviewItem[] | null {
  const byId = new Map(cases.map((c) => [c.caseId, c]));
  const items: ReviewItem[] = [];
  for (const a of assignments) {
    const reviewCase = byId.get(a.case_id);
    if (!reviewCase) return null;
    items.push({ assignmentId: a.assignment_id, reviewCase });
  }
  return items;
}

/** Attaches each case's open batch-gate flags ("rule: detail"). */
export function withGateFlags(items: readonly ReviewItem[], flags: readonly GateFlagRow[]): ReviewItem[] {
  const byCase = new Map<string, string[]>();
  for (const f of flags) byCase.set(f.case_id, [...(byCase.get(f.case_id) ?? []), f.detail ? `${f.rule}: ${f.detail}` : f.rule]);
  return items.map((it) => (byCase.has(it.reviewCase.caseId) ? { ...it, gateFlags: byCase.get(it.reviewCase.caseId) } : it));
}

/** Why the case cannot be approved, or null: a broken quote or an open batch-gate flag. */
export function approvalBlockReason(item: ReviewItem): string | null {
  const broken = (item.reviewCase.quoteChecks ?? []).filter((q) => !q.ok).length;
  if (broken > 0) return `${broken} quote${broken === 1 ? ' is' : 's are'} not in the cited source. Mark it needs fix.`;
  if (item.gateFlags?.length) return 'The batch gate flagged this case. Mark it needs fix.';
  return null;
}

/** Adds a flagged passage, ignoring empty or duplicate selections and the 20-item cap. */
export function addHighlight(list: readonly ReviewHighlight[], messageIndex: number, quote: string): ReviewHighlight[] {
  const clean = quote.trim().slice(0, HIGHLIGHT_QUOTE_MAX);
  if (!clean || list.length >= HIGHLIGHTS_MAX) return [...list];
  if (list.some((h) => h.message_index === messageIndex && h.quote === clean)) return [...list];
  return [...list, { message_index: messageIndex, quote: clean, note: '' }];
}

export interface TextSegment {
  text: string;
  /** Index into the highlight list, or -1 for plain text. */
  mark: number;
}

/** Splits text so each highlighted quote (first occurrence, no overlaps) can be rendered as a mark. */
export function segmentByHighlights(
  text: string,
  highlights: readonly ReviewHighlight[],
  messageIndex: number
): TextSegment[] {
  const ranges: { start: number; end: number; mark: number }[] = [];
  highlights.forEach((h, mark) => {
    if (h.message_index !== messageIndex) return;
    const start = text.indexOf(h.quote);
    if (start < 0) return;
    const end = start + h.quote.length;
    if (ranges.some((r) => start < r.end && end > r.start)) return;
    ranges.push({ start, end, mark });
  });
  ranges.sort((a, b) => a.start - b.start);
  const out: TextSegment[] = [];
  let pos = 0;
  for (const r of ranges) {
    if (r.start > pos) out.push({ text: text.slice(pos, r.start), mark: -1 });
    out.push({ text: text.slice(r.start, r.end), mark: r.mark });
    pos = r.end;
  }
  if (pos < text.length || out.length === 0) out.push({ text: text.slice(pos), mark: -1 });
  return out;
}

const ERROR_MESSAGES: readonly [string, string][] = [
  ['admin_only', 'Only admins can review cases.'],
  ['cannot_review_own_archive', 'You cannot review your own archive.'],
  ['notes_required', 'Explain what is wrong so the contributor can fix it.'],
  ['error_tags_required', 'Pick at least one defect tag.'],
  ['invalid_error_tag', 'One of the defect tags is not recognised.'],
  ['invalid_highlights', 'A flagged passage is too long or malformed.'],
  ['assignment_not_yours', 'This case is no longer assigned to you (the claim may have expired).'],
  ['archive_taken', 'Another admin just took this archive.'],
  ['archive_not_found', 'This archive was deleted or moved to trash.'],
  ['not_disputed', 'This case is no longer disputed.'],
  ['invalid_overall', 'The overall score must be between 1 and 5.'],
  ['invalid_score', 'Score every criterion from 1 to 5.'],
  ['not_exemplar_quality', 'Only approved cases scoring 4.5 or more can be featured.'],
  ['invalid_exemplar_content', 'The case content could not be saved as an exemplar.'],
  ['exemplar_too_large', 'This case is too large to feature.'],
  ['gate_flagged_case', 'The batch gate found this case broken (a quote that is not in its source). Mark it needs fix.'],
];

/** Maps database error codes to readable messages. */
export function describeReviewError(message: string): string {
  return ERROR_MESSAGES.find(([code]) => message.includes(code))?.[1] ?? message;
}
