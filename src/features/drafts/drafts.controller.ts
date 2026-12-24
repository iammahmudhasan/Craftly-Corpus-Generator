import { useCallback, useEffect, useRef, useState } from 'react';
import { holdAppReload } from '../appUpdate';
import { fetchDraft, saveDraft } from './drafts.service';
import type { DraftState, TextDraft } from './drafts.types';

const WAIT_MS = 1200;
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * The draft of one text (docs/decisions/0051): read once, then saved by itself a moment after each change.
 * Until a change is on the server the page does not reload, and leaving the page sends it first.
 */
export function useTextDraft(doc: string) {
  const [draft, setDraft] = useState<TextDraft | null>(null);
  const [state, setState] = useState<DraftState>('same');
  const [error, setError] = useState<string | null>(null);
  const rev = useRef(0);
  const waiting = useRef<{ title: string | null; body: string | null } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const sending = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    let live = true;
    fetchDraft(doc).then(
      (found) => {
        if (!live) return;
        rev.current = found.rev;
        setDraft(found);
      },
      (err: unknown) => live && setError(message(err))
    );
    return () => {
      live = false;
    };
  }, [doc]);

  /** Sends what is waiting; true once everything is on the server. One save at a time. */
  const flush = useCallback((): Promise<boolean> => {
    window.clearTimeout(timer.current);
    sending.current ??= (async () => {
      try {
        while (waiting.current) {
          const next = waiting.current;
          setState('saving');
          const saved = await saveDraft(doc, next.title, next.body, rev.current);
          rev.current = saved.rev;
          if (waiting.current === next) waiting.current = null;
          setDraft(saved);
        }
        setError(null);
        setState((s) => (s === 'same' ? s : 'saved'));
        return true;
      } catch (err) {
        setError(message(err));
        setState('failed');
        return false;
      } finally {
        sending.current = null;
      }
    })();
    return sending.current;
  }, [doc]);

  const write = useCallback(
    (body: string | null, title: string | null = null) => {
      waiting.current = { title, body };
      setState('saving');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), WAIT_MS);
    },
    [flush]
  );

  const discard = useCallback(() => {
    waiting.current = { title: null, body: null };
    return flush();
  }, [flush]);

  const unsaved = state === 'saving' || state === 'failed';
  useEffect(() => {
    if (!unsaved) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    holdAppReload(true);
    window.addEventListener('beforeunload', stay);
    return () => {
      holdAppReload(false);
      window.removeEventListener('beforeunload', stay);
    };
  }, [unsaved]);
  useEffect(
    () => () => {
      if (waiting.current) void flush();
    },
    [flush]
  );

  return { draft, state, error, write, flush, discard };
}
