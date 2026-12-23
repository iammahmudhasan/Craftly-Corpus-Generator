import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { UnitChatMessage } from '../../lib/workspaceChat';
import { holdAppReload } from '../appUpdate';
import { insertUnitChatMessage } from './chat.service';
import type { OutgoingMessage } from './chat.types';
import type { FileNote } from './crypto/files';
import { lockText } from './crypto/keyring';
import { onSessionReset } from './crypto/session';
import { withKey } from './crypto/withKey';
import { sendFiles, type ReadyFile } from './files/prepare';
import { isLost, WAITS_MS } from './outbox.model';

/** An answer that takes longer is asked for again. The id of the message keeps it from being saved twice. */
const ATTEMPT_MS = 15_000;

/**
 * Messages on their way out. They live outside the open chat, so one that is still leaving, or could not
 * leave, is there again when its chat is opened again.
 */
const boxes = new Map<string, OutgoingMessage[]>();
/** Files of messages that are still leaving; a second try does not send them again. */
const loads = new Map<string, { files: ReadyFile[]; stop: AbortController; sent?: FileNote[] }>();
const lines = new Map<string, Promise<unknown>>();
const listeners = new Set<() => void>();
const saved = new Set<(row: UnitChatMessage) => void>();
const NONE: OutgoingMessage[] = [];

/** A new release does not reload the page over a message that has not left. */
let holding = false;
const tell = () => {
  const waiting = [...boxes.values()].some((box) => box.length > 0);
  if (waiting !== holding) holdAppReload((holding = waiting));
  listeners.forEach((l) => l());
};
const change = (key: string, update: (box: OutgoingMessage[]) => OutgoingMessage[]) => {
  boxes.set(key, update(boxes.get(key) ?? NONE));
  tell();
};
onSessionReset(() => {
  loads.forEach((l) => l.stop.abort());
  [boxes, loads, lines].forEach((m) => m.clear());
  tell();
});

/** Until the time is over, or the connection is back. */
const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    const go = () => {
      clearTimeout(timer);
      window.removeEventListener('online', go);
      resolve();
    };
    const timer = setTimeout(go, ms);
    window.addEventListener('online', go);
  });
const inTime = <T,>(work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error('network timeout')), ATTEMPT_MS)))]).finally(() => clearTimeout(timer));
};

/** Tries again by itself while only the connection is missing. */
async function insist<T>(message: OutgoingMessage, work: () => Promise<T>): Promise<T> {
  for (let turn = 0; ; turn++) {
    try {
      return await inTime(work());
    } catch (err) {
      if (!isLost(err) || turn >= WAITS_MS.length || !boxes.get(message.unit_key)?.some((m) => m.id === message.id)) throw err;
      await pause(WAITS_MS[turn]);
    }
  }
}

/** One after another: the second message must not overtake the first on a slow network. */
function inLine<T>(key: string, work: () => Promise<T>): Promise<T> {
  const turn = (lines.get(key) ?? Promise.resolve()).catch(() => undefined).then(work);
  lines.set(key, turn);
  return turn;
}

async function deliver(message: OutgoingMessage): Promise<void> {
  const key = message.unit_key;
  change(key, (box) => [...box.filter((m) => m.id !== message.id), { ...message, failed: undefined }]);
  const load = loads.get(message.id);
  try {
    if (load && !load.sent) {
      if (load.stop.signal.aborted) load.stop = new AbortController();
      load.sent = await sendFiles(key, load.files, (progress) => change(key, (box) => box.map((m) => (m.id === message.id ? { ...m, progress } : m))), load.stop.signal);
    }
    const notes = load?.sent ?? [];
    const mentions = message.extra?.mentions?.map((m) => m.id) ?? [];
    const row = await inLine(key, () =>
      insist(message, () =>
        withKey(async (fresh) => insertUnitChatMessage({ ...message, body: await lockText(key, message.id, message.body, message.reply_to_id, notes, fresh, message.extra) }, notes.map((n) => n.id), mentions))
      )
    );
    saved.forEach((onSaved) => onSaved(row));
    loads.delete(message.id);
    change(key, (box) => box.filter((m) => m.id !== message.id));
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    if (load && (err as { code?: string }).code === 'CH002') load.sent = undefined;
    const failed = err instanceof Error ? err.message : 'Not sent';
    change(key, (box) => box.map((m) => (m.id === message.id ? { ...m, failed } : m)));
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useOutbox(chatKey: string, onSaved: (row: UnitChatMessage) => void) {
  const outbox = useSyncExternalStore(subscribe, () => boxes.get(chatKey) ?? NONE);
  const tell = useRef(onSaved);
  tell.current = onSaved;
  useEffect(() => {
    const run = (row: UnitChatMessage) => row.unit_key === chatKey && tell.current(row);
    saved.add(run);
    return () => void saved.delete(run);
  }, [chatKey]);
  const put = useCallback((message: OutgoingMessage, files: ReadyFile[]) => {
    if (files.length) loads.set(message.id, { files, stop: new AbortController() });
    void deliver(message);
  }, []);
  const discard = (id: string) => {
    loads.get(id)?.stop.abort();
    loads.delete(id);
    change(chatKey, (box) => box.filter((m) => m.id !== id));
  };
  return { outbox, put, retry: (message: OutgoingMessage) => void deliver(message), discard };
}
