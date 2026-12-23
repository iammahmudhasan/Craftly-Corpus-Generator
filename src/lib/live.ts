/**
 * The live line of the workspace: the database says what changed, on private topics (live_signals migration,
 * docs/decisions/0042). One connection a page carries all of them. Everything that listens also asks by
 * itself, seldom while the line is up and often while it is down (lib/poll).
 */
import { useEffect } from 'react';
import { supabase } from './supabase';

type What = Record<string, unknown>;
type Channel = ReturnType<typeof supabase.channel>;

/** What a person's own line says. `back`: it was down and is up again, so something may have been missed. */
const OWN = ['call', 'typing', 'meet', 'chat', 'seen', 'keys', 'signup', 'inbox'] as const;
export type Signal = (typeof OWN)[number] | 'back';

const listeners = new Map<Signal, Set<(what: What) => void>>();
let live = false;

export const isLive = (): boolean => live;

export function onSignal(signal: Signal, run: (what: What) => void): () => void {
  const all = listeners.get(signal) ?? new Set();
  listeners.set(signal, all.add(run));
  return () => void all.delete(run);
}
const say = (signal: Signal, what: What) => [...(listeners.get(signal) ?? [])].forEach((run) => run(what));

/** The same topic cannot be joined while the page is still leaving it. */
const leaving = new Map<string, Promise<unknown>>();

function join(topic: string, listen: (channel: Channel) => Channel, onLive: (live: boolean) => void): () => void {
  let channel: Channel | null = null;
  let stopped = false;
  void Promise.resolve(leaving.get(topic)).then(() => {
    if (stopped) return;
    channel = listen(supabase.channel(topic, { config: { private: true } })).subscribe((status) => !stopped && onLive(status === 'SUBSCRIBED'));
  });
  return () => {
    stopped = true;
    if (!channel) return;
    const left = supabase.removeChannel(channel).catch(() => undefined);
    leaving.set(topic, left);
    void left.then(() => leaving.get(topic) === left && leaving.delete(topic));
  };
}

/** Held once by the open workspace, on every page. */
export function useOwnLine(userId: string | null): void {
  useEffect(() => {
    if (!userId) return;
    let before = false;
    const stop = join(
      `calls:${userId}`,
      (channel) => OWN.reduce((c, event) => c.on('broadcast', { event }, (message) => say(event, (message.payload ?? {}) as What)), channel),
      (now) => {
        const back = now && !live && before;
        live = now;
        before ||= now;
        if (back) say('back', {});
      }
    );
    return () => {
      live = false;
      stop();
    };
  }, [userId]);
}

/** What happens in one chat while it is open. */
export function joinRoom(unitKey: string, on: { message: (what: What) => void; mark: (what: What) => void; state: () => void; live: (live: boolean) => void }): () => void {
  return join(
    `room:${unitKey}`,
    (channel) =>
      channel
        .on('broadcast', { event: 'message' }, (m) => on.message((m.payload ?? {}) as What))
        .on('broadcast', { event: 'mark' }, (m) => on.mark((m.payload ?? {}) as What))
        .on('broadcast', { event: 'state' }, () => on.state()),
    on.live
  );
}
