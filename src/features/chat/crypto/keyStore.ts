import type { Bytes } from './primitives';

/**
 * What this device keeps: the person's seed, opened conversation keys and whom it has met (IndexedDB).
 * Secrets are locked with a key the browser does not hand out, not even to this page.
 */
const DB = 'craftly-chat-keys';
const STORES = ['device', 'seeds', 'epochs', 'people'] as const;
type Store = (typeof STORES)[number];

interface Locked {
  iv: Bytes;
  data: ArrayBuffer;
}

export interface SeedRecord {
  /** Empty until the server has the public keys. */
  identity: string;
  seed: Bytes;
  /** Whether a copy for the recovery code was saved, as far as this device has heard. */
  backup?: boolean;
}

/** The keys this device knows a person by. `changedAt` is set when they came back with others. */
export interface KnownPerson {
  identity: string;
  print: string;
  changedAt: number | null;
}

let opening: Promise<IDBDatabase> | null = null;
const settle = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Storage failed'));
  });

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => STORES.forEach((s) => request.result.createObjectStore(s));
    request.onsuccess = () => {
      request.result.onclose = () => (opening = null);
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error('Storage failed'));
  }).catch((err: unknown) => {
    opening = null;
    throw err;
  });
  return opening;
}

const read = async <T>(store: Store, key: string): Promise<T | undefined> => settle((await open()).transaction(store).objectStore(store).get(key) as IDBRequest<T | undefined>);

async function write(store: Store, key: string, value: unknown): Promise<void> {
  const tx = (await open()).transaction(store, 'readwrite');
  tx.objectStore(store).put(value, key);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Storage failed'));
  });
}

let deviceKey: Promise<CryptoKey> | null = null;
function wrapper(): Promise<CryptoKey> {
  deviceKey ??= (async () => {
    const fresh = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    // Two tabs may get here together: "add" lets the first one win, and both read that one.
    const tx = (await open()).transaction('device', 'readwrite');
    const store = tx.objectStore('device');
    const found = await settle(store.get('key') as IDBRequest<CryptoKey | undefined>);
    if (found) return found;
    await settle(store.add(fresh, 'key'));
    return fresh;
  })().catch((err: unknown) => {
    deviceKey = null;
    throw err;
  });
  return deviceKey;
}

async function hide(secret: Bytes): Promise<Locked> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await wrapper(), secret) };
}
const show = async (locked: Locked): Promise<Bytes> => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: locked.iv }, await wrapper(), locked.data));

export async function readSeed(userId: string): Promise<SeedRecord | null> {
  const found = await read<{ identity: string; seed: Locked; backup?: boolean }>('seeds', userId);
  return found ? { identity: found.identity, seed: await show(found.seed), backup: found.backup } : null;
}
export const writeSeed = async (userId: string, record: SeedRecord) => write('seeds', userId, { ...record, seed: await hide(record.seed) });

/** After a shared computer: everything this device keeps of one person's chats. */
export async function forgetKeys(userId: string): Promise<void> {
  const identity = (await read<{ identity: string }>('seeds', userId))?.identity;
  const tx = (await open()).transaction(STORES, 'readwrite');
  const under = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}\uffff`);
  tx.objectStore('seeds').delete(userId);
  tx.objectStore('people').delete(under(`${userId}|`));
  if (identity) tx.objectStore('epochs').delete(under(`${identity}|`));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Storage failed'));
  });
}

/** Keys are kept for each identity, so two people on one browser never share them. */
export async function readEpochKeys(identity: string, unitKey: string): Promise<Map<string, Bytes>> {
  const found = (await read<Record<string, Locked>>('epochs', `${identity}|${unitKey}`)) ?? {};
  return new Map(await Promise.all(Object.entries(found).map(async ([id, key]) => [id, await show(key)] as const)));
}
export async function writeEpochKeys(identity: string, unitKey: string, keys: ReadonlyMap<string, Bytes>): Promise<void> {
  const entries = await Promise.all([...keys].map(async ([id, key]) => [id, await hide(key)] as const));
  await write('epochs', `${identity}|${unitKey}`, Object.fromEntries(entries));
}

/** Public keys as the server gave them. Those of an identity never change, so they are asked for once. */
export interface KeptIdentity {
  id: string;
  user_id: string;
  public_keys: string;
}
export async function readIdentities(ids: string[]): Promise<KeptIdentity[]> {
  const store = (await open()).transaction('people').objectStore('people');
  const found = await Promise.all(ids.map((id) => settle(store.get(`identity|${id}`) as IDBRequest<KeptIdentity | undefined>)));
  return found.filter((f) => f !== undefined);
}
export async function writeIdentities(rows: ReadonlyArray<KeptIdentity>): Promise<void> {
  const store = (await open()).transaction('people', 'readwrite').objectStore('people');
  await Promise.all(rows.map(({ id, user_id, public_keys }) => settle(store.put({ id, user_id, public_keys }, `identity|${id}`))));
}

export const readPerson = async (me: string, userId: string) => (await read<KnownPerson>('people', `${me}|${userId}`)) ?? null;
export const writePerson = (me: string, userId: string, person: KnownPerson) => write('people', `${me}|${userId}`, person);
