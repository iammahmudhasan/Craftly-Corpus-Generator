import { useEffect, useState } from 'react';
import { CHANGELOG_REFRESH_MS } from './promptRelease.constants';
import { findReleaseNote, type PromptReleaseNote } from './promptChangelog.model';
import { fetchPromptChangelog } from './promptChangelog.service';

export interface PromptReleaseHistory {
  /** All published release notes, newest first. */
  notes: PromptReleaseNote[];
  /** Notes for the prompt being served, or null while they are not published yet. */
  current: PromptReleaseNote | null;
}

/**
 * Release history for the served prompt. Notes can land a few minutes after the prompt
 * (the prompt-release workflow writes them), so this keeps checking until they appear.
 */
export function usePromptReleaseHistory(activeHash: string): PromptReleaseHistory {
  const [notes, setNotes] = useState<PromptReleaseNote[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    const load = async () => {
      const list = await fetchPromptChangelog(controller.signal);
      if (controller.signal.aborted) return;
      setNotes(list);
      if (activeHash && !findReleaseNote(list, activeHash)) timer = window.setTimeout(load, CHANGELOG_REFRESH_MS);
    };
    void load();
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [activeHash]);
  return { notes, current: findReleaseNote(notes, activeHash) };
}

/** Release notes for one prompt version only (used for notifications). */
export function usePromptReleaseNote(activeHash: string): PromptReleaseNote | null {
  const { current } = usePromptReleaseHistory(activeHash);
  return activeHash ? current : null;
}
