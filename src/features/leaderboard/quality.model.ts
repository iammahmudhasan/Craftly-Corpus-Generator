import type { MemberQuality, QualityLabel, QualitySort, ScoredMember } from './quality.types';

/** What the 100 points are made of (docs/decisions/0063). */
export const SCORE_PARTS = { original: 50, checked: 30, clean: 20 } as const;
/** The upload gate refuses an archive at a fifth; the same share calls a member's work augmented. */
const AUGMENTED_FROM = 20;
const PARTLY_FROM = 5;
const FEW_CASES = 300;

const percent = (part: number, whole: number) => (whole > 0 ? (100 * part) / whole : null);

export function labelFor(augmentedPct: number | null): QualityLabel {
  if (augmentedPct === null) return 'unknown';
  if (augmentedPct >= AUGMENTED_FROM) return 'augmented';
  return augmentedPct >= PARTLY_FROM ? 'partly' : 'original';
}

export function scoreMember(m: MemberQuality): ScoredMember {
  const augmentedPct = percent(m.repeated, m.compared);
  const share = (part: number) => Math.min(1, Math.max(0, m.cases > 0 ? part / m.cases : 0));
  const parts =
    augmentedPct === null
      ? null
      : {
          original: SCORE_PARTS.original * (1 - augmentedPct / 100),
          checked: SCORE_PARTS.checked * share(m.checked - m.failed),
          clean: SCORE_PARTS.clean * (1 - share(m.flagged)),
        };
  return {
    ...m,
    parts,
    score: parts && Math.round(parts.original + parts.checked + parts.clean),
    augmentedPct,
    weekPct: percent(m.week_repeated, m.week_compared),
    label: labelFor(augmentedPct),
    fewCases: m.cases < FEW_CASES,
  };
}

/** People with too few cases to judge stand below the others when sorted by score. */
export function sortMembers(members: ScoredMember[], by: QualitySort): ScoredMember[] {
  const value = (m: ScoredMember) =>
    by === 'archives' ? m.archives : by === 'augmented' ? m.augmentedPct ?? -1 : (m.score ?? -1) - (m.fewCases ? 1000 : 0);
  return [...members].sort((a, b) => value(b) - value(a) || b.cases - a.cases || a.name.localeCompare(b.name));
}

export const formatPct = (value: number | null) =>
  value === null ? '–' : `${value > 0 && value < 10 ? value.toFixed(1) : Math.round(value)}%`;
