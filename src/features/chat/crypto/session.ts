import { useSyncExternalStore } from 'react';
import { fetchMyIdentity, registerIdentity, saveBackup, type MyIdentity } from './keys.service';
import { readSeed, writeSeed } from './keyStore';
import { newRecoveryCode, openBackup, randomBytes, sealBackup, secretKeysFrom, type Bytes, type SecretKeys } from './primitives';

/** The chat keys of the person who is signed in, on this device. */
export interface Me {
  userId: string;
  identity: string;
  seed: Bytes;
  keys: SecretKeys;
}

export interface KeyState {
  /** `locked`: the account has keys, but this device does not. */
  status: 'starting' | 'ready' | 'locked' | 'failed';
  /** There is a copy that opens with the recovery code. */
  backup: boolean;
}

let state: KeyState = { status: 'starting', backup: false };
let me: Me | null = null;
let account: string | null = null;
let remote: MyIdentity | null = null;
/** Grows with every new key, so what waited for one is tried again. */
let version = 0;
const listeners = new Set<() => void>();
const resets = new Set<() => void>();

export function announceKeys(next: Partial<KeyState> = {}): void {
  state = { ...state, ...next };
  version++;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useKeyState = (): KeyState => useSyncExternalStore(subscribe, () => state);
export const useKeyVersion = (): number => useSyncExternalStore(subscribe, () => version);
export const onSessionReset = (run: () => void) => void resets.add(run);
export const currentMe = (): Me | null => me;
/** Until it is known whether this device can open the chats. */
export const keysSettled = (): Promise<void> =>
  new Promise((resolve) => {
    if (state.status !== 'starting') return resolve();
    const stop = subscribe(() => {
      if (state.status === 'starting') return;
      stop();
      resolve();
    });
  });

/** Two tabs of one browser must not both make keys. */
const alone = <T>(run: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request('craftly-chat-keys', run) as Promise<T>) : run());

function clear(): void {
  me = null;
  remote = null;
  resets.forEach((r) => r());
}

async function ready(userId: string, identity: string, seed: Bytes, keys: SecretKeys, backup: boolean): Promise<void> {
  if (account !== userId) return;
  me = { userId, identity, seed, keys };
  // Asks the browser not to throw the keys away when space runs low.
  void navigator.storage?.persist?.().catch(() => false);
  announceKeys({ status: 'ready', backup });
}

async function makeKeys(userId: string, replaces: string | null, kept: Bytes | null): Promise<void> {
  const seed = kept ?? randomBytes(32);
  const identity = crypto.randomUUID();
  const keys = await secretKeysFrom(seed);
  await registerIdentity(identity, keys.publicKeys, replaces);
  await writeSeed(userId, { identity, seed, backup: false });
  remote = { id: identity, public_keys: keys.publicKeys, backup: null };
  await ready(userId, identity, seed, keys, false);
}

/** Opens what this device keeps, without asking the server. `start` compares it with the server right after. */
async function openKept(userId: string): Promise<void> {
  const kept = await readSeed(userId);
  if (!kept?.identity || me) return;
  await ready(userId, kept.identity, kept.seed, await secretKeysFrom(kept.seed), kept.backup ?? true);
}

async function start(userId: string): Promise<void> {
  const [found, kept] = await Promise.all([fetchMyIdentity(), readSeed(userId)]);
  if (account !== userId) return;
  if (me) {
    const same = found?.id === me.identity && found.public_keys === me.keys.publicKeys;
    // The account got other keys on another device in the meantime.
    if (!same) clear();
    else {
      remote = found;
      const backup = Boolean(found.backup);
      if (kept?.backup !== backup) await writeSeed(userId, { identity: found.id, seed: me.seed, backup });
      if (state.backup !== backup) announceKeys({ backup });
      return;
    }
  }
  remote = found;
  if (!found) {
    // Kept before it is registered: if the page closes in between, the next visit uses the same seed.
    const seed = kept?.seed ?? randomBytes(32);
    if (!kept) await writeSeed(userId, { identity: '', seed });
    return makeKeys(userId, null, seed);
  }
  if (kept) {
    const keys = await secretKeysFrom(kept.seed);
    if (keys.publicKeys === found.public_keys) {
      await writeSeed(userId, { identity: found.id, seed: kept.seed, backup: Boolean(found.backup) });
      return ready(userId, found.id, kept.seed, keys, Boolean(found.backup));
    }
  }
  announceKeys({ status: 'locked', backup: Boolean(found.backup) });
}

/** Opens the keys of the signed-in person, or makes them on the first visit. */
export async function startKeys(userId: string): Promise<void> {
  if (account === userId && (state.status === 'ready' || state.status === 'locked')) return;
  if (account !== userId) {
    clear();
    account = userId;
    announceKeys({ status: 'starting', backup: false });
  }
  try {
    await openKept(userId).catch((err: unknown) => console.warn('Chat keys of this device:', err));
    await alone(() => start(userId));
  } catch (err) {
    console.warn('Chat keys:', err);
    // Another device may have been first a moment ago; the next try finds its keys.
    if (account === userId && !me) announceKeys({ status: 'failed' });
  }
}

/** The account got other keys on another device: this one asks for the recovery code. */
export async function restartKeys(): Promise<void> {
  const userId = account;
  if (!userId) return;
  stopKeys();
  await startKeys(userId);
}

export function stopKeys(): void {
  account = null;
  clear();
  announceKeys({ status: 'starting', backup: false });
}

export { newRecoveryCode };

/** Stores a copy of the keys that only this code opens. An earlier code stops working. */
export async function keepBackup(code: string): Promise<void> {
  if (!me) throw new Error('Your chats are not open on this device.');
  await saveBackup(me.identity, await sealBackup(me.seed, code, me.identity));
  await writeSeed(me.userId, { identity: me.identity, seed: me.seed, backup: true });
  announceKeys({ backup: true });
}

export async function unlockWithCode(code: string): Promise<void> {
  const userId = account;
  remote = await fetchMyIdentity();
  if (!userId || !remote?.backup) throw new Error('No recovery code was saved for this account.');
  const seed = await openBackup(remote.backup, code, remote.id).catch(() => {
    throw new Error('This code does not open your chats. Check it, or use the newest one.');
  });
  const keys = await secretKeysFrom(seed);
  if (keys.publicKeys !== remote.public_keys) throw new Error('This code belongs to other keys.');
  await writeSeed(userId, { identity: remote.id, seed, backup: true });
  await ready(userId, remote.id, seed, keys, true);
}

/** New keys. What was written before stays closed for this person. */
export async function startOver(): Promise<void> {
  const userId = account;
  if (!userId) return;
  remote = await fetchMyIdentity();
  await alone(() => makeKeys(userId, remote?.id ?? null, null));
}
