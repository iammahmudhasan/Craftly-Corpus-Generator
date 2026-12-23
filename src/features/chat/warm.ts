import { chatKeyFromHash, mergeLatest } from './chat.model';
import { readUnitChatCache, writeUnitChatCache } from '../../lib/workspaceChat';
import { isLive, onSignal } from '../../lib/live';
import { fetchLatestMessages } from './chat.service';
import { onPush } from './chatUnread.controller';
import { openFirst } from './crypto/keyring';

/**
 * A new message is fetched and opened as soon as this device hears of it, before somebody opens the chat
 * (docs/decisions/0043). The device keeps it as locked as it came.
 */
const running = new Map<string, { again: boolean }>();

async function warmChat(key: string): Promise<void> {
  const busy = running.get(key);
  if (busy) return void (busy.again = true);
  const turn = { again: false };
  running.set(key, turn);
  try {
    do {
      turn.again = false;
      const rows = await fetchLatestMessages(key, readUnitChatCache(key));
      if (!rows?.length) return;
      await openFirst(rows);
      writeUnitChatCache(key, mergeLatest(readUnitChatCache(key), rows));
    } while (turn.again);
  } catch {
    // The chat fetches it when it is opened.
  } finally {
    running.delete(key);
  }
}

const inFront = (key: string) => document.visibilityState === 'visible' && isLive() && chatKeyFromHash(window.location.hash) === key;

/** Held by the open workspace, on every page. */
export function keepChatsWarm(): () => void {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const warm = (key: string, withinMs: number) => {
    // The open chat hears of it by itself.
    if (inFront(key) || timers.has(key)) return;
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        void warmChat(key);
      }, withinMs)
    );
  };
  const stops = [
    onPush((url) => {
      const key = chatKeyFromHash(url.slice(1));
      if (key) warm(key, 0);
    }),
    // Spread out: a message in a group reaches many pages in the same moment.
    onSignal('chat', ({ key }) => typeof key === 'string' && warm(key, 100 + Math.random() * 600)),
  ];
  return () => {
    stops.forEach((end) => end());
    timers.forEach((t) => clearTimeout(t));
  };
}
