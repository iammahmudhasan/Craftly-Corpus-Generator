import { useEffect, useState } from 'react';
import { keepSeen, lastSeen } from '../../lib/lastSeen';
import { LANG_KEY } from './handbooks.constants';
import { parseHandbook } from './handbooks.model';
import { fetchMyPosition, loadHandbookText } from './handbooks.service';
import type { Handbook, HandbookLang, MyPosition } from './handbooks.types';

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
  const [book, setBook] = useState<{ id: string; book: Handbook } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = `${key}.${lang}`;
  useEffect(() => {
    if (!key) return;
    let live = true;
    setError(null);
    loadHandbookText(key, lang).then(
      (text) => live && setBook({ id, book: parseHandbook(text) }),
      (err: unknown) => live && setError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      live = false;
    };
  }, [key, lang, id]);
  return { book: book?.id === id ? book.book : null, error };
}
