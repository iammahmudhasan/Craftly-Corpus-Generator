import { supabase } from '../../lib/supabase';
import { fail } from './review.service';
import { readExemplarContent } from './reviewCoaching.model';
import type { ReviewCase } from './review.types';
import type { CaseExemplar, DefectTrends, ExemplarCandidate } from './reviewCoaching.types';

export async function fetchDefectTrends(weeks = 12): Promise<DefectTrends> {
  const { data, error } = await supabase.rpc('defect_trends', { p_weeks: weeks });
  if (error) fail(error.message);
  return data as DefectTrends;
}

export async function fetchExemplarCandidates(): Promise<ExemplarCandidate[]> {
  const { data, error } = await supabase.rpc('list_exemplar_candidates');
  if (error) fail(error.message);
  return ((data ?? []) as ExemplarCandidate[]).map((c) => ({ ...c, final_overall: Number(c.final_overall) }));
}

export async function featureExemplar(uploadId: string, content: ReviewCase, note: string): Promise<void> {
  const { error } = await supabase.rpc('feature_exemplar', {
    p_upload_id: uploadId,
    p_case_id: content.caseId,
    p_content: content,
    p_note: note.trim() || null,
  });
  if (error) fail(error.message);
}

export async function setExemplarActive(id: string, active: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_exemplar_active', { p_id: id, p_active: active });
  if (error) fail(error.message);
}

/** Exemplars for everyone; admins also get inactive ones. */
export async function fetchCaseExemplars(task?: string): Promise<CaseExemplar[]> {
  const { data, error } = await supabase.rpc('list_case_exemplars', { p_task: task ?? null });
  if (error) fail(error.message);
  return ((data ?? []) as CaseExemplar[]).map((e) => ({ ...e, overall: Number(e.overall), content: readExemplarContent(e.content) }));
}
