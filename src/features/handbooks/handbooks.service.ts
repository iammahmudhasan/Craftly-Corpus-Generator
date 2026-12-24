import { supabase } from '../../lib/supabase';
import { currentSource } from './handbooks.model';
import type { HandbookChange, HandbookLang, HandbookSource, HandbookVersion, MyPosition } from './handbooks.types';

/** The caller's own position and the internship next to it; NULL while they wait for one. */
export async function fetchMyPosition(): Promise<MyPosition | null> {
  const { data, error } = await supabase.rpc('my_position');
  if (error) throw new Error(error.message);
  return (data as MyPosition | null) ?? null;
}

// The books are files of the website, loaded only when somebody opens one.
const FILES = import.meta.glob('./content/*.md', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;

async function loadFile(key: string, lang: HandbookLang): Promise<string> {
  const load = FILES[`./content/${key}.${lang}.md`];
  if (!load) throw new Error('This book is not written yet.');
  return load();
}

/** The book as it is now: the file, with the newest change made on the website on top (docs/decisions/0050). */
export async function loadHandbook(key: string, lang: HandbookLang): Promise<HandbookSource> {
  const [file, change] = await Promise.all([loadFile(key, lang), supabase.rpc('handbook_change', { p_key: key, p_lang: lang })]);
  if (change.error) throw new Error(change.error.message);
  return currentSource(file, change.data as HandbookChange | null);
}

/** Saves a new version; `null` goes back to the file. Nothing older is lost. */
export async function saveHandbook(key: string, lang: HandbookLang, body: string | null, seen: number): Promise<HandbookSource> {
  const { data, error } = await supabase.rpc('save_handbook', { p_key: key, p_lang: lang, p_body: body, p_seen: seen });
  if (error) throw new Error(error.message);
  return currentSource(await loadFile(key, lang), data as HandbookChange);
}

export async function fetchHandbookHistory(key: string, lang: HandbookLang): Promise<HandbookVersion[]> {
  const { data, error } = await supabase.rpc('handbook_history', { p_key: key, p_lang: lang });
  if (error) throw new Error(error.message);
  return (data as HandbookVersion[] | null) ?? [];
}

export const originalHandbook = loadFile;
