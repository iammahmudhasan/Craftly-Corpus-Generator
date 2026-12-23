import { fetchKeyring, fetchKeysWanted, giveEpochKeys, startEpoch, type Keyring } from './keys.service';
import { readEpochKeys, writeEpochKeys } from './keyStore';
import { identityOf, loadIdentities, meet } from './people';
import type { FileNote } from './files';
import type { MessageExtra } from './extra';
import { epochOf, epochProof, epochSigned, isLocked, messageKey, openEpochKey, openMessage, randomBytes, sealEpochKey, sealMessage, signEpoch, type Bytes } from './primitives';
import { announceKeys, currentMe, keysSettled, onSessionReset, restartKeys, type Me } from './session';

/** A conversation gets a new key after a week, unless very many people are in it. */
const EPOCH_MS = 7 * 86_400_000;
const LARGE = 300;
const RING_FRESH_MS = 8_000;
/** Notes of a call follow each other within seconds and are for one person who is in it now. */
const NOTE_FRESH_MS = 120_000;

interface Ring {
  keys: Map<string, Bytes>;
  answer: Keyring;
  at: number;
}

const rings = new Map<string, Ring>();
const loading = new Map<string, Promise<Ring>>();
/** The opened keys of each conversation that this device keeps. */
const held = new Map<string, Promise<Map<string, Bytes>>>();
const messageKeys = new Map<string, Promise<CryptoKey>>();
onSessionReset(() => {
  rings.clear();
  loading.clear();
  held.clear();
  messageKeys.clear();
  readings.clear();
  opening.clear();
});

function self(): Me {
  const me = currentMe();
  if (!me) throw new Error('Your chats are not open on this device.');
  return me;
}

function heldKeys(me: Me, unitKey: string): Promise<Map<string, Bytes>> {
  let keys = held.get(unitKey);
  if (!keys) held.set(unitKey, (keys = readEpochKeys(me.identity, unitKey).catch(() => new Map<string, Bytes>())));
  return keys;
}

async function readRing(me: Me, unitKey: string): Promise<Ring> {
  const keys = await heldKeys(me, unitKey);
  const answer = await fetchKeyring(unitKey, [...keys.keys()]);
  if (answer.me !== me.identity) {
    void restartKeys();
    throw new Error('Your chat keys were replaced on another device.');
  }
  await loadIdentities(answer.epochs.map((e) => e.made_by));
  let added = 0;
  for (const e of answer.epochs) {
    try {
      const maker = await identityOf(e.made_by);
      const key = await openEpochKey(e.sealed, me.keys, unitKey, e.id, me.identity);
      if (!maker || (await epochProof(key, unitKey, e.id)) !== e.proof || !epochSigned(maker.keys, unitKey, e.id, e.proof, e.signature)) throw new Error('not signed by its maker');
      keys.set(e.id, key);
      added++;
    } catch (err) {
      console.warn('Chat key refused:', e.id, err);
    }
  }
  const ring: Ring = { keys, answer, at: Date.now() };
  if (currentMe() !== me) return ring;
  const before = rings.get(unitKey)?.answer.people;
  rings.set(unitKey, ring);
  if (added) await writeEpochKeys(me.identity, unitKey, keys);
  // Somebody new, or somebody with other keys: what the page says about them changes too.
  const known = new Set(before?.map((p) => p.identity));
  if (added || (before && answer.people.some((p) => !known.has(p.identity)))) announceKeys();
  return ring;
}

/** The keys of a conversation, not older than `maxAge`. Asked for twice at once, it is read once. */
export async function loadRing(unitKey: string, maxAge = RING_FRESH_MS): Promise<Ring> {
  const me = self();
  const have = rings.get(unitKey);
  if (have && Date.now() - have.at < maxAge) return have;
  let run = loading.get(unitKey);
  if (!run) {
    run = readRing(me, unitKey).finally(() => loading.delete(unitKey));
    loading.set(unitKey, run);
  }
  return run;
}

const seal = async (key: Bytes, unitKey: string, epoch: string, ids: string[]) => {
  await loadIdentities(ids);
  const out = [];
  for (const id of ids) out.push({ identity: id, sealed: await sealEpochKey(key, (await meet(id)).identity.keys, unitKey, epoch, id) });
  return out;
};

/** Whether the last key may lock a new message: everyone who has it is still here, and so is who made it. */
export function keyStillGood(answer: Pick<Keyring, 'last' | 'people' | 'holders'>, has: (epoch: string) => boolean, now = Date.now()): boolean {
  const { last, people, holders } = answer;
  if (!last || !has(last.id)) return false;
  const here = new Set(people.map((p) => p.identity));
  return here.has(last.made_by) && holders.every((h) => here.has(h)) && (people.length > LARGE || now - Date.parse(last.created_at) < EPOCH_MS);
}

/** The key for a new message: the current one, or a new one after somebody left or a week passed. */
async function sendingKey(unitKey: string, fresh: boolean, maxAge = RING_FRESH_MS): Promise<{ epochId: string; key: Bytes }> {
  const me = self();
  for (let turn = 0; turn < 4; turn++) {
    const ring = await loadRing(unitKey, fresh || turn ? 0 : maxAge);
    const { last, people, holders } = ring.answer;
    if (last && keyStillGood(ring.answer, (id) => ring.keys.has(id))) {
      const key = ring.keys.get(last.id) as Bytes;
      await meet(last.made_by);
      const without = people.map((p) => p.identity).filter((id) => !holders.includes(id));
      if (without.length) {
        await giveEpochKeys(last.id, await seal(key, unitKey, last.id, without));
        holders.push(...without);
      }
      return { epochId: last.id, key };
    }
    const epochId = crypto.randomUUID();
    const key = randomBytes(32);
    const proof = await epochProof(key, unitKey, epochId);
    const everyone = people.map((p) => p.identity);
    if (await startEpoch(unitKey, epochId, last?.id ?? null, proof, signEpoch(me.keys, unitKey, epochId, proof), await seal(key, unitKey, epochId, everyone))) {
      ring.keys.set(epochId, key);
      ring.answer = { ...ring.answer, last: { id: epochId, made_by: me.identity, created_at: new Date().toISOString() }, holders: everyone };
      await writeEpochKeys(me.identity, unitKey, ring.keys);
      return { epochId, key };
    }
  }
  throw new Error('The chat is changing right now. Try again.');
}

function keyOf(epochId: string, raw: Bytes): Promise<CryptoKey> {
  let key = messageKeys.get(epochId);
  if (!key) messageKeys.set(epochId, (key = messageKey(raw)));
  return key;
}

// Messages ----------------------------------------------------------------------------------------

export interface LockedRow {
  id: string;
  unit_key: string;
  sender_id: string;
  body: string;
}

export type Reading =
  | { state: 'open'; text: string; replyTo: string | null; files?: FileNote[]; extra?: MessageExtra }
  /** The key has not reached this device yet. */
  | { state: 'waiting' }
  /** Changed on the way, or not from the person it names. */
  | { state: 'refused' };

const readings = new Map<string, { body: string; reading: Reading }>();

/** What is already unlocked; null while it is not. */
export function peek(row: LockedRow): Reading | null {
  if (!isLocked(row.body)) return { state: 'open', text: row.body, replyTo: null };
  const found = readings.get(row.id);
  return found?.body === row.body ? found.reading : null;
}

/** Grows when more can be read. Many at once are told once. */
let readable = 0;
let telling: ReturnType<typeof setTimeout> | null = null;
const readers = new Set<() => void>();
export const readableVersion = () => readable;
export const onReadable = (run: () => void) => {
  readers.add(run);
  return () => void readers.delete(run);
};
function keep(id: string, body: string, reading: Reading): Reading {
  const before = readings.get(id);
  readings.set(id, { body, reading });
  if (before?.body !== body || before.reading.state !== reading.state)
    telling ??= setTimeout(() => {
      telling = null;
      readable++;
      readers.forEach((run) => run());
    }, 0);
  return reading;
}

const opening = new Map<string, Promise<Reading>>();
export function unlockRow(row: LockedRow): Promise<Reading> {
  const done = peek(row);
  if (done && done.state !== 'waiting') return Promise.resolve(done);
  const at = `${row.id}|${row.body}`;
  let run = opening.get(at);
  if (!run) opening.set(at, (run = openRow(row).finally(() => opening.delete(at))));
  return run;
}

const isClosed = (row: LockedRow & { is_event?: boolean; deleted_at?: string | null }) => !row.is_event && !row.deleted_at && !['open', 'refused'].includes(peek(row)?.state ?? '');
export const closedRows = <T extends LockedRow>(rows: ReadonlyArray<T>): T[] => rows.filter(isClosed);
/** The newest first, in parts, so a long chat does not hold the page up. */
export async function unlockRows(rows: ReadonlyArray<LockedRow>): Promise<PromiseSettledResult<Reading>[]> {
  const out: PromiseSettledResult<Reading>[] = [];
  for (let end = rows.length; end > 0; end -= 40) {
    out.push(...(await Promise.allSettled(rows.slice(Math.max(0, end - 40), end).map(unlockRow))));
    if (end > 40) await new Promise((go) => setTimeout(go, 0));
  }
  return out;
}

/** Before rows are shown: opens them, so nobody sees a locked one for a moment. A slow connection holds them up only so long. */
export async function openFirst(rows: ReadonlyArray<LockedRow>, most = 2_000): Promise<void> {
  const closed = closedRows(rows);
  if (!closed.length) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([keysSettled().then(() => (currentMe() ? unlockRows(closed) : undefined)), new Promise((go) => (timer = setTimeout(go, most)))]);
  clearTimeout(timer);
}

async function openRow(row: LockedRow): Promise<Reading> {
  const epochId = epochOf(row.body);
  if (!epochId) return { state: 'refused' };
  // The server is asked only for a key this device does not have yet.
  const raw = (await heldKeys(self(), row.unit_key)).get(epochId) ?? (await loadRing(row.unit_key, 4_000)).keys.get(epochId);
  let reading: Reading = { state: 'waiting' };
  if (raw) {
    let lost = false;
    const writer = (id: string) =>
      identityOf(id).catch((err: unknown) => {
        lost = true;
        throw err;
      });
    try {
      const at = { unitKey: row.unit_key, epochId, messageId: row.id, senderId: row.sender_id };
      const content = await openMessage(await keyOf(epochId, raw), row.body, at, writer);
      reading = { state: 'open', text: content.text, replyTo: content.replyTo, files: content.files, extra: content.extra };
    } catch (err) {
      // A lost connection is not a broken message.
      if (lost) throw err;
      reading = { state: 'refused' };
    }
  }
  return keep(row.id, row.body, reading);
}

/** Locks a text for everyone in the conversation. `fresh` after the server refused the last key. */
export async function lockText(unitKey: string, messageId: string, text: string, replyTo: string | null, files: FileNote[] = [], fresh = false, extra?: MessageExtra): Promise<string> {
  const me = self();
  const { epochId, key } = await sendingKey(unitKey, fresh);
  const at = { unitKey, epochId, messageId, senderId: me.userId };
  const body = await sealMessage(await keyOf(epochId, key), me.keys, at, { text, replyTo, files, extra, identity: me.identity });
  keep(messageId, body, { state: 'open', text, replyTo, files, extra });
  return body;
}

/** A short note from one page to another, such as in a call: locked and signed like a message, but not kept. */
export async function lockNote(unitKey: string, noteId: string, text: string): Promise<string> {
  const me = self();
  const { epochId, key } = await sendingKey(unitKey, false, NOTE_FRESH_MS);
  return sealMessage(await keyOf(epochId, key), me.keys, { unitKey, epochId, messageId: noteId, senderId: me.userId }, { text, replyTo: null, identity: me.identity });
}
export async function openNote(row: LockedRow): Promise<string> {
  const epochId = epochOf(row.body);
  if (!epochId) throw new Error('Not a locked note');
  const raw = (await loadRing(row.unit_key, rings.get(row.unit_key)?.keys.has(epochId) ? Infinity : 0)).keys.get(epochId);
  if (!raw) throw new Error('No key for this note');
  return (await openMessage(await keyOf(epochId, raw), row.body, { unitKey: row.unit_key, epochId, messageId: row.id, senderId: row.sender_id }, identityOf)).text;
}

// Handing keys on ---------------------------------------------------------------------------------

let lastHelp = 0;

async function giveKeys(): Promise<void> {
  const wanted = await fetchKeysWanted();
  const byEpoch = new Map<string, typeof wanted>();
  for (const w of wanted) byEpoch.set(w.epoch, [...(byEpoch.get(w.epoch) ?? []), w]);
  for (const [epoch, list] of byEpoch) {
    const { unit_key: unitKey, created_at: createdAt } = list[0];
    const key = (await loadRing(unitKey, rings.get(unitKey)?.keys.has(epoch) ? Infinity : 0)).keys.get(epoch);
    if (!key) continue;
    const ids: string[] = [];
    await loadIdentities(list.map((w) => w.identity));
    for (const w of list) {
      // Somebody whose keys changed gets nothing from before the change, whatever the server says.
      const { person } = await meet(w.identity);
      if (!person.changedAt || Date.parse(createdAt) >= person.changedAt) ids.push(w.identity);
    }
    if (!ids.length) continue;
    await giveEpochKeys(epoch, await seal(key, unitKey, epoch, ids));
    await loadRing(unitKey, 0);
  }
}

/** Gives the keys this device has to people who came later, or who opened the workspace for the first time. */
export async function helpWaiting(minGapMs = 15_000): Promise<void> {
  if (!currentMe() || Date.now() - lastHelp < minGapMs) return;
  lastHelp = Date.now();
  try {
    await giveKeys();
  } catch (err) {
    // A try that got lost does not count: the next one may come at once.
    lastHelp = 0;
    throw err;
  }
}
