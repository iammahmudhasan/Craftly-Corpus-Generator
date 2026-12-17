export type ContributorTierId = 'new' | 'standard' | 'trusted' | 'at_risk';
export type ArchiveFormat = 'r12' | 'legacy';

/** Mirrors private.training_policy() in SQL (the only place the rule is applied). */
export interface TrainingPolicy {
  min_overall: number;
  unreviewed_tiers: ContributorTierId[];
  exclude_flagged: boolean;
  formats: ArchiveFormat[];
  tier_weights: Record<ContributorTierId, number>;
}

export interface IncludedExcluded {
  included: number;
  excluded: number;
}

/** training_selection_preview() / training_exports.summary */
export interface TrainingSummary {
  policy: TrainingPolicy;
  archives_total: number;
  archives_included: number;
  archives_excluded: Record<string, number>;
  cases_estimated: number;
  archives_unknown_case_count: number;
  cases_human_approved: number;
  cases_dropped_by_review: Record<string, number>;
  by_tier: Partial<Record<ContributorTierId, IncludedExcluded>>;
  by_format: Partial<Record<ArchiveFormat, IncludedExcluded>>;
}

export interface TrainingExport {
  id: string;
  name: string;
  policy: TrainingPolicy;
  summary: TrainingSummary;
  archive_count: number;
  created_at: string;
}

export interface TrainingExportCase {
  case_id: string;
  include: boolean;
  weight: number;
  reason: string;
}

export interface TrainingExportItem {
  corpus_seq: number;
  sha256: string | null;
  format: ArchiveFormat;
  tier: ContributorTierId;
  unreviewed_weight: number;
  cases: TrainingExportCase[];
}
