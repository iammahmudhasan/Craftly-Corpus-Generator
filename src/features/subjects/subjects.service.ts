import { supabase } from '../../lib/supabase';
import type { SubjectBoard } from './subjects.types';

export async function fetchSubjectBoard(): Promise<SubjectBoard> {
  const { data, error } = await supabase.rpc('corpus_subject_board');
  if (error) throw new Error(error.message);
  return data as SubjectBoard;
}

/** Without a person: for the caller. */
export async function chooseSubject(subject: string, userId?: string): Promise<void> {
  const { error } = await supabase.rpc('choose_corpus_subject', { p_subject: subject, p_user: userId ?? null });
  if (error) throw new Error(error.message);
}
