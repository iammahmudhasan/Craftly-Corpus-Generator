import { useEffect, useSyncExternalStore } from 'react';
import { openFile, type FileNote } from '../crypto/files';
import { onSessionReset } from '../crypto/session';
import { forgetLink, openLink } from './files.service';

/** Locked copies on this device, so an opened photo is there at once next time. Useless without the message's key. */
const CACHE = 'craftly-chat-files';
const CACHE_MAX_BYTES = 20_000_000;
const CACHE_MAX_FILES = 250;
/** Unlocked files that are off the screen but still in memory. */
const IDLE_MAX = 40;

export interface FileState {
  url: string | null;
  /** From 0 to 1 while it is loading. */
  progress: number | null;
  error: string | null;
}
interface Entry extends FileState {
  users: number;
  file?: Blob;
}

const NOTHING: FileState = { url: null, progress: null, error: null };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const set = (id: string, next: Partial<Entry>) => {
  entries.set(id, { ...NOTHING, users: 0, ...entries.get(id), ...next });
  listeners.forEach((l) => l());
};
onSessionReset(() => {
  entries.forEach((e) => e.url && URL.revokeObjectURL(e.url));
  entries.clear();
});

const place = (id: string) => `/chat-files/${id}`;
const openCache = () => (typeof caches === 'undefined' ? Promise.resolve(null) : caches.open(CACHE).catch(() => null));

export async function keepSealed(id: string, sealed: Blob): Promise<void> {
  if (sealed.size > CACHE_MAX_BYTES) return;
  try {
    const cache = await openCache();
    if (!cache) return;
    await cache.put(place(id), new Response(sealed));
    const all = await cache.keys();
    await Promise.all(all.slice(0, Math.max(0, all.length - CACHE_MAX_FILES)).map((k) => cache.delete(k)));
  } catch {
    // No room on the device: the file is fetched again next time.
  }
}

/** The file just sent from this page needs no download. */
export const putOpened = (id: string, file: Blob) => set(id, { url: URL.createObjectURL(file), file, progress: null, error: null });

/** Only these are ever given to the browser as what they are; everything else is saved as plain data. */
const SHOWN = /^(image\/(jpeg|png|webp|gif)|video\/[\w.+-]+|audio\/[\w.+-]+)(;|$)/;
const typeOf = (note: FileNote) => (note.kind !== 'file' && SHOWN.test(note.type) ? note.type : 'application/octet-stream');

async function sealedStream(id: string): Promise<{ stream: ReadableStream<Uint8Array>; kept: boolean }> {
  const cache = await openCache();
  const kept = await cache?.match(place(id)).catch(() => undefined);
  if (kept?.body) return { stream: kept.body, kept: true };
  for (let turn = 0; ; turn++) {
    const res = await fetch(await openLink(id)).catch(() => null);
    if (res?.ok && res.body) return { stream: res.body, kept: false };
    forgetLink(id);
    if (turn === 2) throw new Error(res?.status === 404 ? 'This file is no longer here.' : 'No connection.');
    await new Promise((r) => setTimeout(r, 700 * (turn + 1)));
  }
}

export async function loadFile(note: FileNote): Promise<void> {
  const now = entries.get(note.id);
  if (now?.url || (now && now.progress !== null)) return;
  set(note.id, { progress: 0, error: null });
  try {
    const { stream, kept } = await sealedStream(note.id);
    const [forUs, forLater] = !kept && note.size < CACHE_MAX_BYTES ? stream.tee() : [stream, null];
    const later = forLater ? new Response(forLater).blob() : null;
    later?.catch(() => undefined);
    const file = await openFile(forUs, note, typeOf(note), (progress) => set(note.id, { progress }));
    set(note.id, { url: URL.createObjectURL(file), file, progress: null });
    if (later) void later.then((sealed) => keepSealed(note.id, sealed), () => undefined);
  } catch (err) {
    // A damaged copy must not stay.
    void openCache().then((c) => c?.delete(place(note.id)));
    set(note.id, { progress: null, error: err instanceof DOMException ? 'This file was changed on the way and cannot be opened.' : err instanceof Error ? err.message : 'Not loaded' });
  }
}

function release(id: string): void {
  const entry = entries.get(id);
  if (!entry) return;
  entries.delete(id);
  // Last in the row again: the ones not used for longest go first.
  entries.set(id, { ...entry, users: entry.users - 1 });
  const idle = [...entries].filter(([, e]) => e.users <= 0 && e.url);
  for (const [old, e] of idle.slice(0, Math.max(0, idle.length - IDLE_MAX))) {
    URL.revokeObjectURL(e.url as string);
    entries.delete(old);
  }
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** A file on the screen; with `wanted` it is fetched right away. */
export function useChatFile(note: FileNote, wanted: boolean): FileState {
  const state = useSyncExternalStore(subscribe, () => entries.get(note.id) ?? NOTHING);
  useEffect(() => {
    const entry = entries.get(note.id);
    entries.set(note.id, { ...NOTHING, ...entry, users: (entry?.users ?? 0) + 1 });
    return () => release(note.id);
  }, [note.id]);
  useEffect(() => {
    if (wanted) void loadFile(note);
  }, [note, wanted]);
  return state;
}

/** The unlocked file itself, to lock it again for another chat. */
export async function openedFile(note: FileNote): Promise<Blob> {
  await loadFile(note);
  const entry = entries.get(note.id);
  if (!entry?.file) throw new Error(entry?.error ?? 'The file is still loading. Try again in a moment.');
  return entry.file;
}

export async function saveFile(note: FileNote): Promise<void> {
  await loadFile(note);
  const url = entries.get(note.id)?.url;
  if (!url) return;
  const a = document.createElement('a');
  a.href = url;
  a.download = note.name;
  a.click();
}
