import type { StorageLike } from './sessionClock';

/**
 * "Shared computer" on the sign-in page (docs/decisions/0075): the sign-in is kept in this tab only and is gone
 * with it, and what the workspace keeps on the device for this person is taken away afterwards.
 */
const HERE = 'craftly.shared';
const USED = 'craftly.shared.used';
const PEOPLE = 'craftly.shared.people';
/** A browser that opens its old tabs again would bring the sign-in back. Not after this long. */
const AWAY_MS = 30 * 60_000;
const SESSION = /^sb-.+-auth-token$/;

const tab = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};
const device = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
const sessionKey = (store: Storage | null) => Object.keys(store ?? {}).find((key) => SESSION.test(key));

export const isShared = (): boolean => tab()?.getItem(HERE) === '1';

/** Chosen before each sign-in. */
export function setShared(on: boolean): void {
  if (on) tab()?.setItem(HERE, '1');
  else [HERE, USED].forEach((key) => tab()?.removeItem(key));
}

/** Where the sign-in is kept. */
export const sessionStore: StorageLike = {
  getItem: (key) => {
    if (!isShared()) return device()?.getItem(key) ?? null;
    tab()?.setItem(USED, String(Date.now()));
    return tab()?.getItem(key) ?? null;
  },
  setItem: (key, value) => (isShared() ? tab() : device())?.setItem(key, value),
  removeItem: (key) => (isShared() ? tab() : device())?.removeItem(key),
};

export const hasSession = (): boolean => sessionKey(isShared() ? tab() : device()) !== undefined;

function keptUserId(): string | null {
  const store = isShared() ? tab() : device();
  const key = sessionKey(store);
  try {
    return (JSON.parse((key && store?.getItem(key)) || 'null') as { user?: { id?: string } } | null)?.user?.id ?? null;
  } catch {
    return null;
  }
}

/** Tabs tell each other who signed in. With a shared computer that is not always the person of this tab. */
export const isOfOtherTab = (userId: string): boolean => (isShared() ? tab() : device()) !== null && keptUserId() !== userId;

/** Once, before anything reads the sign-in: a tab that came back after a long time starts signed out. */
export function endOldSharedTab(now = Date.now()): void {
  if (!isShared() || now - Number(tab()?.getItem(USED) ?? 0) < AWAY_MS) return;
  const key = sessionKey(tab());
  if (key) tab()?.removeItem(key);
  setShared(false);
}

const people = (): string[] => {
  try {
    const ids: unknown = JSON.parse(device()?.getItem(PEOPLE) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
};
const lockOf = (userId: string) => `craftly-shared-${userId}`;

/** Remembers that this person used a shared computer, and shows other tabs that they are still here. Returns what ends that. */
export function stayShared(userId: string): () => Promise<unknown> {
  if (!isShared()) return () => Promise.resolve();
  device()?.setItem(PEOPLE, JSON.stringify([...new Set([...people(), userId])]));
  let go = () => {};
  const held = navigator.locks?.request(lockOf(userId), { mode: 'shared' }, () => new Promise<void>((resolve) => (go = resolve)));
  return () => {
    go();
    return Promise.resolve(held);
  };
}

/** Takes away what is left of people who used this computer as a shared one and have gone. */
export async function forgetShared(forget: (userId: string) => Promise<void>): Promise<void> {
  const mine = isShared() ? keptUserId() : null;
  for (const userId of people().filter((id) => id !== mine)) {
    const clean = async () => {
      await forget(userId);
      const left = people().filter((id) => id !== userId);
      if (left.length) device()?.setItem(PEOPLE, JSON.stringify(left));
      else device()?.removeItem(PEOPLE);
    };
    // The lock is free once no tab of theirs is open.
    if (navigator.locks) await navigator.locks.request(lockOf(userId), { ifAvailable: true }, (lock) => (lock ? clean() : undefined));
    else await clean();
  }
}
