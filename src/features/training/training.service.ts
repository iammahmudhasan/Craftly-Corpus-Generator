import { supabase } from '../../lib/supabase';
import { MANIFEST_PAGE_SIZE } from './training.constants';
import { describeTrainingError } from './training.model';
import type { TrainingExport, TrainingExportItem, TrainingPolicy, TrainingSummary } from './training.types';

const fail = (message: string): never => {
  throw new Error(describeTrainingError(message));
};

export async function previewTrainingSelection(policy: TrainingPolicy): Promise<TrainingSummary> {
  const { data, error } = await supabase.rpc('training_selection_preview', { p_policy: policy });
  if (error) fail(error.message);
  return data as TrainingSummary;
}

/** Freezes the current decision for a policy; returns the export id. */
export async function createTrainingExport(name: string, policy: TrainingPolicy): Promise<string> {
  const { data, error } = await supabase.rpc('create_training_export', { p_name: name.trim(), p_policy: policy });
  if (error) fail(error.message);
  return data as string;
}

export async function listTrainingExports(): Promise<TrainingExport[]> {
  const { data, error } = await supabase
    .from('training_exports')
    .select('id, name, policy, summary, archive_count, created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) fail(error.message);
  return (data ?? []) as TrainingExport[];
}

/** Every archive of a frozen export, in serial order. */
export async function fetchTrainingExportItems(exportId: string): Promise<TrainingExportItem[]> {
  const all: TrainingExportItem[] = [];
  for (let from = 0; ; from += MANIFEST_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('training_export_items')
      .select('corpus_seq, sha256, format, tier, unreviewed_weight, cases')
      .eq('export_id', exportId)
      .order('corpus_seq', { ascending: true })
      .range(from, from + MANIFEST_PAGE_SIZE - 1);
    if (error) fail(error.message);
    const rows = (data ?? []) as TrainingExportItem[];
    all.push(...rows.map((r) => ({ ...r, unreviewed_weight: Number(r.unreviewed_weight) })));
    if (rows.length < MANIFEST_PAGE_SIZE) return all;
  }
}
