import { useCallback, useEffect, useState } from 'react';
import { keepSeen, lastSeen } from '../../lib/lastSeen';
import { fetchDraftDocs, useTextDraft } from '../drafts';
import { LANG_KEY } from './handbooks.constants';
import { asPart, changedParts, draftDoc, parseHandbook, partText, replacePart, tooShort } from './handbooks.model';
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

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Which books have a draft waiting ("key.lang"); only the Chairman and the CEOs get any. */
export function useHandbookDrafts(seesAll: boolean) {
  const [drafts, setDrafts] = useState<ReadonlySet<string>>(new Set());
  const refresh = useCallback(() => {
    if (!seesAll) return;
    fetchDraftDocs().then((docs) => setDrafts(new Set(docs.filter((d) => d.startsWith('handbook:')))), () => undefined);
  }, [seesAll]);
  useEffect(() => refresh(), [refresh]);
  /** Published: gone at once, without waiting for the answer. */
  const published = (doc: string) => setDrafts((now) => new Set([...now].filter((d) => d !== doc)));
  return { drafts, refresh, published };
}

/**
 * Writing in a book. The draft holds the whole book and is saved by itself; members keep reading the
 * published text until `publish` (docs/decisions/0050 and 0051).
 */
export function useHandbookEditor(key: string, lang: HandbookLang, part: number, source: HandbookSource, onPublished: (next: HandbookSource) => void) {
  const { draft, state, error: draftError, write, flush, discard } = useTextDraft(draftDoc(key, lang));
  const [whole, setWhole] = useState<string | null>(null);
  const [versions, setVersions] = useState<HandbookVersion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const now = whole ?? draft?.body ?? source.text;
  const ready = draft !== null;
  // The box follows the book when it opens, when the part changes and when an older text is brought back.
  const [shown, setShown] = useState('');
  if (ready && shown !== String(part)) {
    setShown(String(part));
    setText(partText(now, part));
  }
  useEffect(() => {
    let live = true;
    fetchHandbookHistory(key, lang).then((list) => live && setVersions(list), (err: unknown) => live && setError(message(err)));
    return () => {
      live = false;
    };
  }, [key, lang]);
  const change = (next: string) => {
    setText(next);
    const book = replacePart(now, part, asPart(next));
    setWhole(book);
    write(book);
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  /** Puts this part of an older version into the draft. */
  const bringBack = (id: number) =>
    run(async () => change(partText(versions.find((v) => v.id === id)?.body ?? (await originalHandbook(key, lang)), part)));
  const publish = () =>
    run(async () => {
      if (await flush()) onPublished(await saveHandbook(key, lang, now, source.seen));
    });
  const throwAway = async (): Promise<boolean> => {
    setBusy(true);
    const done = await discard();
    setBusy(false);
    return done;
  };
  return {
    ready,
    text,
    change,
    versions,
    busy,
    state,
    error: error ?? draftError,
    bringBack,
    publish,
    throwAway,
    close: flush,
    /** Parts that differ from what members read. */
    changed: ready ? changedParts(source.text, now) : [],
    short: tooShort(now),
  };
}
