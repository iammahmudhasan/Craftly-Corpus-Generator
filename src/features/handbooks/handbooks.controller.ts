import { useCallback, useEffect, useState } from 'react';
import { keepSeen, lastSeen } from '../../lib/lastSeen';
import { holdAppReload } from '../appUpdate';
import { LANG_KEY } from './handbooks.constants';
import { parseHandbook, partText, replacePart } from './handbooks.model';
import { fetchHandbookHistory, fetchMyPosition, loadHandbook, originalHandbook, saveHandbook } from './handbooks.service';
import type { Handbook, HandbookLang, HandbookSource, HandbookVersion, MyPosition } from './handbooks.types';

export function useMyPosition() {
  const [mine, setMine] = useState<MyPosition | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetchMyPosition().then(
      (p) => live && setMine(p),
      (err: unknown) => live && (setMine(null), setError(err instanceof Error ? err.message : String(err))),
    );
    return () => {
      live = false;
    };
  }, []);
  return { mine, error };
}

export function useHandbookLang(userId: string) {
  const [lang, setLangState] = useState<HandbookLang>(() => lastSeen<HandbookLang>(LANG_KEY, userId) ?? 'bn');
  const setLang = (next: HandbookLang) => {
    keepSeen(LANG_KEY, userId, next);
    setLangState(next);
  };
  return { lang, setLang };
}

export function useHandbook(key: string | null, lang: HandbookLang) {
  const [loaded, setLoaded] = useState<{ id: string; source: HandbookSource; book: Handbook } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = `${key}.${lang}`;
  const take = useCallback((source: HandbookSource) => setLoaded({ id, source, book: parseHandbook(source.text) }), [id]);
  useEffect(() => {
    if (!key) return;
    let live = true;
    setError(null);
    loadHandbook(key, lang).then(
      (source) => live && take(source),
      (err: unknown) => live && setError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      live = false;
    };
  }, [key, lang, take]);
  const now = loaded?.id === id ? loaded : null;
  return { book: now?.book ?? null, source: now?.source ?? null, error, take };
}

/** Writing in one part of a book: the text, the older versions and saving. */
export function useHandbookEditor(key: string, lang: HandbookLang, part: number, source: HandbookSource, onSaved: (next: HandbookSource) => void) {
  const [start] = useState(() => partText(source.text, part));
  const [text, setText] = useState(start);
  const [versions, setVersions] = useState<HandbookVersion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = text !== start;
  useEffect(() => {
    let live = true;
    fetchHandbookHistory(key, lang).then((list) => live && setVersions(list), (err: unknown) => live && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      live = false;
    };
  }, [key, lang]);
  // A new version of the website must not reload the page over an unsaved text.
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    holdAppReload(true);
    window.addEventListener('beforeunload', stay);
    return () => {
      holdAppReload(false);
      window.removeEventListener('beforeunload', stay);
    };
  }, [dirty]);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  /** Puts this part of an older version into the box; it counts only once it is saved. */
  const bringBack = (id: number) =>
    run(async () => {
      const body = versions.find((v) => v.id === id)?.body ?? (await originalHandbook(key, lang));
      setText(partText(body, part));
    });
  const save = () => run(async () => onSaved(await saveHandbook(key, lang, replacePart(source.text, part, text), source.seen)));
  return { text, setText, dirty, versions, busy, error, bringBack, save };
}
