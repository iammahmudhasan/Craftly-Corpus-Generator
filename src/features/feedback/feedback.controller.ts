import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_SHOTS } from './feedback.constants';
import { emptyDraft } from './feedback.model';
import { fetchReports, sendReport } from './feedback.service';
import type { Draft, ReportKind, ReportRow, Shot } from './feedback.types';
import { prepareShot } from './shots';

const DRAFT_KEY = 'craftly_report_draft';
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function useReports() {
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setRows(await fetchReports());
      setError(null);
    } catch (err) {
      setError(message(err));
    }
  }, []);
  useEffect(() => {
    void reload();
    const onReturn = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [reload]);
  return { rows, error, reload };
}

function savedDraft(): Draft {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as Draft | null;
    if (saved && (saved.kind === 'bug_report' || saved.kind === 'feature_request')) return { ...emptyDraft(saved.kind), ...saved };
  } catch {
    // An unreadable draft is no draft.
  }
  return emptyDraft('bug_report');
}

/** What is being written. The text survives a reload of the tab; the pictures do not. */
export function useDraft(onSent: () => Promise<void>) {
  const [draft, setDraft] = useState<Draft>(savedDraft);
  const [shots, setShots] = useState<Shot[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shotsRef = useRef(shots);
  shotsRef.current = shots;

  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Private mode: the draft lives as long as the page.
    }
  }, [draft]);
  useEffect(() => () => shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url)), []);

  const addFiles = async (files: File[]) => {
    setError(null);
    const free = MAX_SHOTS - shotsRef.current.length;
    if (files.length > free) setError(`Up to ${MAX_SHOTS} screenshots fit. ${files.length - free} left out.`);
    for (const file of files.slice(0, free)) {
      try {
        const shot = await prepareShot(file);
        setShots((prev) => (prev.length < MAX_SHOTS ? [...prev, shot] : prev));
      } catch (err) {
        setError(message(err));
      }
    }
  };
  const removeShot = (id: string) => {
    const shot = shots.find((s) => s.id === id);
    if (shot) URL.revokeObjectURL(shot.url);
    setShots((prev) => prev.filter((s) => s.id !== id));
  };
  const send = async (): Promise<boolean> => {
    setSending(true);
    setError(null);
    try {
      await sendReport(draft, shots);
      shots.forEach((s) => URL.revokeObjectURL(s.url));
      setShots([]);
      setDraft(emptyDraft(draft.kind));
      await onSent();
      return true;
    } catch (err) {
      setError(message(err));
      return false;
    } finally {
      setSending(false);
    }
  };
  const setKind = (kind: ReportKind) => {
    setError(null);
    setDraft((d) => ({ ...d, kind, priority: 'medium' }));
  };
  return { draft, setDraft, setKind, shots, addFiles, removeShot, sending, error, send };
}

export type DraftController = ReturnType<typeof useDraft>;
