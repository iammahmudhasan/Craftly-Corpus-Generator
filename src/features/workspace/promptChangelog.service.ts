import { PROMPT_CHANGELOG_URL } from './promptRelease.constants';
import { parsePromptChangelog, type PromptReleaseNote } from './promptChangelog.model';

/** Fetches the served changelog; any failure yields an empty list (the page then shows generic steps). */
export async function fetchPromptChangelog(signal?: AbortSignal): Promise<PromptReleaseNote[]> {
  try {
    const res = await fetch(`${PROMPT_CHANGELOG_URL}?t=${Date.now()}`, { cache: 'no-store', signal });
    if (!res.ok) return [];
    return parsePromptChangelog(await res.json());
  } catch {
    return [];
  }
}
