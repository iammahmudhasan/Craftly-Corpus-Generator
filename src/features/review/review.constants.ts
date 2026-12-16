import type { ContributorTier, ReviewCriterion, ReviewVerdict } from './review.types';

export const REVIEW_CRITERIA: readonly { id: ReviewCriterion; label: string; hint: string }[] = [
  { id: 'correctness', label: 'Correctness', hint: 'Is the final answer and every step right?' },
  { id: 'grounding', label: 'Grounding', hint: 'Are claims and numbers backed by the exhibits or tool output?' },
  { id: 'naturalness', label: 'Naturalness', hint: 'Does it read like a real user and a careful assistant?' },
  { id: 'language', label: 'Language quality', hint: 'Fluent, natural Bangla/English — no translationese or typos.' },
  { id: 'difficulty', label: 'Difficulty', hint: 'Does it genuinely challenge a strong model?' },
  { id: 'usefulness', label: 'Training value', hint: 'Would training on this make the model better?' },
] as const;

export const REVIEW_VERDICTS: readonly { id: ReviewVerdict; label: string; tone: string }[] = [
  { id: 'approved', label: 'Approve', tone: 'emerald' },
  { id: 'needs_fix', label: 'Needs fix', tone: 'amber' },
  { id: 'rejected', label: 'Reject', tone: 'rose' },
] as const;

export const TIER_LABELS: Record<ContributorTier, { label: string; className: string }> = {
  new: { label: 'New', className: 'bg-zinc-100 text-zinc-700' },
  standard: { label: 'Standard', className: 'bg-sky-50 text-sky-700' },
  trusted: { label: 'Trusted', className: 'bg-emerald-50 text-emerald-700' },
  at_risk: { label: 'At risk', className: 'bg-rose-50 text-rose-700' },
};

/** Long exhibits are cut in the viewer; reviewers can expand them. */
export const EXHIBIT_PREVIEW_CHARS = 1800;

export const REVIEW_NOTES_MAX = 2000;
