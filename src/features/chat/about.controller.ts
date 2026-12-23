import { useEffect, useState, useSyncExternalStore } from 'react';
import { chatIdOf } from './chat.model';
import { fetchChatAbout, setChatAbout, type AboutKind } from './chat.service';
import type { ChatEntry } from './chat.types';
import { lockText, unlockRow } from './crypto/keyring';
import { onSessionReset, useKeyState } from './crypto/session';
import { withKey } from './crypto/withKey';

/** Group pictures that are open on this page, by the note they are locked in. */
const photos = new Map<string, string>();
const asked = new Set<string>();
const listeners = new Set<() => void>();
onSessionReset(() => {
  photos.clear();
  asked.clear();
});
const PHOTO = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const EDGE = 256;

async function readAbout(key: string): Promise<Partial<Record<AboutKind, string>>> {
  const rows = await fetchChatAbout(chatIdOf(key));
  const open: Partial<Record<AboutKind, string>> = {};
  for (const kind of ['text', 'photo'] as const) {
    const row = rows[kind];
    const reading = row ? await unlockRow({ id: row.note, unit_key: key, sender_id: row.by, body: row.body }) : null;
    if (!row || reading?.state !== 'open') continue;
    if (kind === 'text') open.text = reading.text;
    else if (PHOTO.test(reading.text)) {
      open.photo = reading.text;
      photos.set(row.note, reading.text);
      listeners.forEach((l) => l());
    }
  }
  return open;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** The picture of a group, once this device has unlocked it. */
export function useGroupPhoto(chat: Pick<ChatEntry, 'key' | 'photo'>): string | null {
  const { status } = useKeyState();
  const note = chat.photo ?? '';
  const url = useSyncExternalStore(subscribe, () => photos.get(note) ?? null);
  useEffect(() => {
    if (!note || url || status !== 'ready' || asked.has(note)) return;
    asked.add(note);
    // Without its key yet it is asked for again later.
    readAbout(chat.key).then((a) => a.photo ?? window.setTimeout(() => asked.delete(note), 60_000), () => asked.delete(note));
  }, [note, url, status, chat.key]);
  return url;
}

export function useGroupText(key: string, on: boolean): { text: string | null; reload: () => void } {
  const { status } = useKeyState();
  const [text, setText] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!on || status !== 'ready') return;
    let live = true;
    readAbout(key).then((a) => live && setText(a.text ?? ''), () => undefined);
    return () => {
      live = false;
    };
  }, [key, on, status, turn]);
  return { text, reload: () => setTurn((n) => n + 1) };
}

/** Locks the picture or the description for the people in the group; null takes it away. */
export async function saveAbout(key: string, kind: AboutKind, value: string | null): Promise<void> {
  const note = crypto.randomUUID();
  await withKey(async (fresh) => setChatAbout(chatIdOf(key), kind, note, value === null ? null : await lockText(key, note, value, null, [], fresh)));
}

/** A square from the middle of a picture, small enough to travel with the group. */
export async function squarePhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This picture cannot be opened. Choose a JPG or PNG.');
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = EDGE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the picture.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, EDGE, EDGE);
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, EDGE, EDGE);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.8);
}
