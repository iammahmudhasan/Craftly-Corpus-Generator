import type { ArchiveFormat, ContributorTierId, TrainingPolicy } from './training.types';

/** Same defaults as private.training_policy(). */
export const DEFAULT_TRAINING_POLICY: TrainingPolicy = {
  min_overall: 3.5,
  unreviewed_tiers: ['new', 'standard', 'trusted'],
  exclude_flagged: true,
  formats: ['r12'],
  tier_weights: { trusted: 1, standard: 0.8, new: 0.6, at_risk: 0.3 },
};

export const TIERS: readonly { id: ContributorTierId; label: string; hint: string }[] = [
  { id: 'trusted', label: 'Trusted', hint: 'Average 4.2+ and almost never rejected' },
  { id: 'standard', label: 'Standard', hint: 'Reviewed, no warning signs' },
  { id: 'new', label: 'New', hint: 'Fewer than 10 reviewed cases' },
  { id: 'at_risk', label: 'At risk', hint: 'Average below 3 or often rejected' },
];

export const FORMATS: readonly { id: ArchiveFormat; label: string; hint: string }[] = [
  { id: 'r12', label: 'r12.1', hint: 'Current format, validated at upload' },
  { id: 'legacy', label: 'Legacy v22', hint: 'Older archives before Dec 11' },
];

export const REASON_LABELS: Record<string, string> = {
  format_excluded: 'Format not selected',
  awaiting_server_check: 'Waiting for the server check',
  held_for_quality: 'Held back for quality',
  flagged_archive: 'Flagged by review',
  tier_excluded: 'Member tier not selected',
  rejected: 'Rejected',
  needs_fix: 'Needs fix',
  needs_fix_gate: 'Needs fix (batch gate)',
  templated_copy: 'Copy of an earlier case',
  disputed: 'Disputed (not adjudicated)',
  below_min_overall: 'Below minimum score',
};

/** Rows fetched per request when downloading a manifest. */
export const MANIFEST_PAGE_SIZE = 1000;

/** Wait this long after a policy change before asking the server for a new preview. */
export const PREVIEW_DEBOUNCE_MS = 400;
