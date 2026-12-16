import { useEffect, useState } from 'react';
import { CHANGELOG_REFRESH_MS } from './promptRelease.constants';
import { findReleaseNote, type PromptReleaseNote } from './promptChangelog.model';
import { fetchPromptChangelog } from './promptChangelog.service';

/**
 * Release notes for the prompt being served. Notes can land a few minutes after the prompt
 * (the prompt-release workflow writes them), so this keeps checking until they appear.
 */
export function usePromptReleaseNote(activeHash: string): PromptReleaseNote | null {
  const [note, setNote] = useState<PromptReleaseNote | null>(null);
  useEffect(() => {
    if (!activeHash) {
      setNote(null);
      return;
    }
    const controller = new AbortController();
    let timer: number | undefined;
    const load = async () => {
      const found = findReleaseNote(await fetchPromptChangelog(controller.signal), activeHash);
      if (controller.signal.aborted) return;
      setNote(found);
      if (!found) timer = window.setTimeout(load, CHANGELOG_REFRESH_MS);
    };
    void load();
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [activeHash]);
  return note;
}
