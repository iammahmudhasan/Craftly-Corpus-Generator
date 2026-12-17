import { REASON_LABELS } from './training.constants';
import type { TrainingExport, TrainingExportItem, TrainingPolicy } from './training.types';

export function describeReason(reason: string): string {
  return REASON_LABELS[reason] ?? reason.replace(/_/g, ' ');
}

/** Toggles a value in a list, keeping the original order of the rest. */
export function toggleIn<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** Client-side mirror of the SQL validation, so the form can explain a problem before saving. */
export function policyError(policy: TrainingPolicy): string | null {
  if (!(policy.min_overall >= 1 && policy.min_overall <= 5)) return 'Minimum score must be between 1 and 5.';
  if (policy.formats.length === 0) return 'Choose at least one archive format.';
  if (Object.values(policy.tier_weights).some((w) => !(w >= 0 && w <= 1))) return 'Weights must be between 0 and 1.';
  return null;
}

/**
 * The manifest file the training scripts read (static-suite/r12_quality_manifest.py):
 * the same shape as merged CLI pages, without signed URLs.
 */
export function buildManifestDocument(exp: TrainingExport, items: readonly TrainingExportItem[]) {
  return {
    export: { id: exp.id, name: exp.name, created_at: exp.created_at, policy: exp.policy, archive_count: exp.archive_count },
    items: [...items].sort((a, b) => a.corpus_seq - b.corpus_seq),
  };
}

export function manifestFilename(exp: Pick<TrainingExport, 'name' | 'created_at'>): string {
  const slug = exp.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'export';
  return `training-manifest-${exp.created_at.slice(0, 10)}-${slug}.json`;
}

export function describeTrainingError(message: string): string {
  if (message.includes('admin_only')) return 'Only admins can manage training sets.';
  if (message.includes('name_required')) return 'Give the export a name.';
  if (message.includes('invalid_policy')) return 'The policy has an invalid value.';
  return message;
}
