import { supabase } from '../../lib/supabase';
import type { HandbookLang, MyPosition } from './handbooks.types';

/** The caller's own position and the internship next to it; NULL while they wait for one. */
export async function fetchMyPosition(): Promise<MyPosition | null> {
  const { data, error } = await supabase.rpc('my_position');
  if (error) throw new Error(error.message);
  return (data as MyPosition | null) ?? null;
}

// The books are files of the website, loaded only when somebody opens one.
const FILES = import.meta.glob('./content/*.md', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;

export async function loadHandbookText(key: string, lang: HandbookLang): Promise<string> {
  const load = FILES[`./content/${key}.${lang}.md`];
  if (!load) throw new Error('This book is not written yet.');
  return load();
}
