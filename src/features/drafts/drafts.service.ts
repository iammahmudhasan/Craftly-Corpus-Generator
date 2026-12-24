import { supabase } from '../../lib/supabase';
import type { TextDraft } from './drafts.types';

async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const fetchDraft = (doc: string) => call<TextDraft>('text_draft', { p_doc: doc });

/** `seen` is the revision this device last read; the server refuses the save when another device was faster. */
export const saveDraft = (doc: string, title: string | null, body: string | null, seen: number) =>
  call<TextDraft>('save_text_draft', { p_doc: doc, p_title: title, p_body: body, p_seen: seen });

export const fetchDraftDocs = () => call<string[]>('text_draft_docs', {});
