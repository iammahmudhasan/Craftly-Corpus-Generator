// The review record of a case, repaired on upload (docs/decisions/0047). Shared with the edge copy
// (r12_review_record.ts) and mirrored in static-suite/r12_review_record.py.

/** Says honestly that a program looked at the case and no person has yet; corpus_check.py finish writes the same. */
export const AUTO_CHECK_REVIEWER = 'craftly-auto-check';

const filled = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';
const asciiDigits = (s: string): string =>
  s.replace(/[\u09E6-\u09EF]/g, (ch) => String(ch.charCodeAt(0) - 0x09e6));

/**
 * Writes the auto-check record where nobody reviewed the case, and Bangla digits of a date in English.
 * A verdict other than "approved" and a named reviewer without a date are left for the gate to refuse:
 * those are statements of a person that no program may change.
 */
export function repairReviewRecord(c: Record<string, unknown>, today: string): boolean {
  const raw = c.review;
  const rev = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (raw === undefined || raw === null || (rev && !filled(rev.reviewer) && (!filled(rev.verdict) || rev.verdict === 'approved'))) {
    c.review = { reviewer: AUTO_CHECK_REVIEWER, date: today, verdict: 'approved' };
    return true;
  }
  if (rev && typeof rev.date === 'string' && asciiDigits(rev.date) !== rev.date) {
    rev.date = asciiDigits(rev.date);
    return true;
  }
  return false;
}
