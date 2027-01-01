import { DEVICE } from '../meetings.service';
import { inside, room, show } from './roomStore';
import type { Live } from './live.types';

const LEVEL_MS = 250;
const LOUD = 0.02;

/** Notices who speaks, from what this page hears. Nobody else is asked. */
export function listenTo(mine: Live, still: () => boolean): number {
  const heard = new Map<string, number>();
  return window.setInterval(() => void listen(mine, heard, still), LEVEL_MS);
}

async function listen(mine: Live, heard: Map<string, number>, still: () => boolean): Promise<void> {
  if (!still() || !room) return;
  const levels = mine.receiver.levels();
  if (room.mic) levels.set(DEVICE, (await mine.senders.get('mic')?.level()) ?? 0);
  if (!still() || !room) return;
  const now = Date.now();
  levels.forEach((level, device) => level > LOUD && heard.set(device, now));
  const on = new Set(inside(room.people).filter((p) => p.mic).map((p) => p.device));
  // A breath between two words does not switch the mark off.
  const speaking = [...heard].filter(([device, at]) => now - at < 700 && on.has(device)).map(([device]) => device).sort((a, b) => (levels.get(b) ?? 0) - (levels.get(a) ?? 0));
  const speaker = speaking.find((d) => d !== DEVICE) ?? room.speaker;
  const kept = room.speaker && speaking.includes(room.speaker) ? room.speaker : speaker;
  if (kept !== room.speaker || speaking.join() !== room.speaking.join()) show({ speaking, speaker: kept });
}

/** The screen of a phone does not go dark during a meeting. */
export function stayAwake(): () => void {
  let lock: { release(): Promise<void> } | null = null;
  let over = false;
  const ask = async () => {
    if (over || document.visibilityState !== 'visible') return;
    lock = (await (navigator as { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').catch(() => null)) ?? null;
  };
  void ask();
  document.addEventListener('visibilitychange', ask);
  return () => {
    over = true;
    document.removeEventListener('visibilitychange', ask);
    void lock?.release().catch(() => undefined);
  };
}
