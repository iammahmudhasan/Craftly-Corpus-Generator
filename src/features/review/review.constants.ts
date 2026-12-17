import type { ContributorTier, ReviewErrorTag, ReviewVerdict } from './review.types';

export const REVIEW_VERDICTS: readonly { id: ReviewVerdict; label: string; tone: string }[] = [
  { id: 'approved', label: 'Approve', tone: 'emerald' },
  { id: 'needs_fix', label: 'Needs fix', tone: 'amber' },
  { id: 'rejected', label: 'Reject', tone: 'rose' },
] as const;

export const VERDICT_LABELS: Record<ReviewVerdict, { label: string; className: string }> = {
  approved: { label: 'Approved', className: 'bg-emerald-50 text-emerald-700' },
  needs_fix: { label: 'Needs fix', className: 'bg-amber-50 text-amber-800' },
  rejected: { label: 'Rejected', className: 'bg-rose-50 text-rose-700' },
};

/** Defect tags, grouped for the picker. Ids mirror private.case_review_error_tags(). */
export const ERROR_TAG_GROUPS: readonly { label: string; tags: readonly { id: ReviewErrorTag; label: string }[] }[] = [
  {
    label: 'Correctness',
    tags: [
      { id: 'wrong_answer', label: 'Wrong answer' },
      { id: 'calculation_error', label: 'Calculation error' },
      { id: 'incomplete', label: 'Incomplete' },
    ],
  },
  {
    label: 'Grounding',
    tags: [
      { id: 'ungrounded_claim', label: 'Ungrounded claim' },
      { id: 'wrong_citation', label: 'Wrong citation' },
      { id: 'hallucinated_source', label: 'Invented source' },
    ],
  },
  {
    label: 'Language & style',
    tags: [
      { id: 'unnatural_prompt', label: 'Unnatural user turn' },
      { id: 'robotic_response', label: 'Robotic reply' },
      { id: 'translationese', label: 'Translationese' },
      { id: 'language_errors', label: 'Spelling / grammar' },
      { id: 'formatting', label: 'Formatting' },
    ],
  },
  {
    label: 'Value & safety',
    tags: [
      { id: 'too_easy', label: 'Too easy' },
      { id: 'templated', label: 'Templated / repetitive' },
      { id: 'unsafe', label: 'Unsafe' },
      { id: 'over_refusal', label: 'Needless refusal' },
      { id: 'pii', label: 'Personal data' },
    ],
  },
];

export const ERROR_TAG_LABELS: Record<ReviewErrorTag, string> = Object.fromEntries(
  ERROR_TAG_GROUPS.flatMap((g) => g.tags.map((t) => [t.id, t.label]))
) as Record<ReviewErrorTag, string>;

export const TIER_LABELS: Record<ContributorTier, { label: string; className: string }> = {
  new: { label: 'New', className: 'bg-zinc-100 text-zinc-700' },
  standard: { label: 'Standard', className: 'bg-sky-50 text-sky-700' },
  trusted: { label: 'Trusted', className: 'bg-emerald-50 text-emerald-700' },
  at_risk: { label: 'At risk', className: 'bg-rose-50 text-rose-700' },
};

/** Long exhibits are cut in the viewer; reviewers can expand them. */
export const EXHIBIT_PREVIEW_CHARS = 1800;

export const REVIEW_NOTES_MAX = 2000;
export const HIGHLIGHT_QUOTE_MAX = 500;
export const HIGHLIGHT_NOTE_MAX = 500;
export const HIGHLIGHTS_MAX = 20;

/** Reviews faster than this are counted as "fast" in reviewer quality (same as SQL). */
export const FAST_REVIEW_SECONDS = 20;

/** Claimed cases expire after this long (same as SQL). */
export const CLAIM_MINUTES = 45;

/** Minimum final score for a featured exemplar (same as private.exemplar_min_overall()). */
export const EXEMPLAR_MIN_OVERALL = 4.5;

/** Exhibits in an exemplar snapshot are cut to this many characters. */
export const EXEMPLAR_EXHIBIT_CHARS = 6000;
