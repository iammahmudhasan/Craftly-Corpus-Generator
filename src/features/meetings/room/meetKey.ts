import { currentMe, epochProof, epochSigned, identityOf, loadIdentities, meet, messageKey, openEpochKey, openMessage, randomBytes, sealEpochKey, sealMessage, signEpoch, type Bytes } from '../../chat';
import { DEVICE, putKey } from '../meetings.service';
import type { MeetKey, MeetPerson } from '../meetings.types';

export const unitOf = (meeting: string) => `meet:${meeting}`;
/** The one byte that travels with a frame. */
export const indexOf = (seq: number) => seq & 255;

export interface OpenKey {
  id: string;
  seq: number;
  raw: Bytes;
  /** For the chat of the meeting. */
  notes: CryptoKey;
  devices: string[];
  proof: string;
}

const myself = () => {
  const me = currentMe();
  if (!me) throw new Error('Your chat keys are not open on this device.');
  return me;
};

/** Opens the key of the moment, and checks that a person of the company made it. */
export async function openKey(meeting: string, key: MeetKey): Promise<OpenKey> {
  const me = myself();
  if (!key.sealed) throw new Error('This key is not for this page.');
  const raw = await openEpochKey(key.sealed, me.keys, unitOf(meeting), key.id, me.identity);
  const { identity } = await meet(key.made_by);
  if ((await epochProof(raw, unitOf(meeting), key.id)) !== key.proof || !epochSigned(identity.keys, unitOf(meeting), key.id, key.proof, key.signature)) throw new Error('The key of the meeting is not signed by its maker.');
  return { id: key.id, seq: key.seq, raw, notes: await messageKey(raw), devices: key.devices, proof: key.proof };
}

/** Makes a new key for exactly these people. False when somebody was faster or the people changed. */
export async function makeKey(meeting: string, people: MeetPerson[], after: string | null): Promise<boolean> {
  const me = myself();
  const unit = unitOf(meeting);
  const id = crypto.randomUUID();
  const raw = randomBytes(32);
  await loadIdentities(people.flatMap((p) => p.identity ?? []));
  const parts: Record<string, { device: string; sealed: string }> = {};
  for (const p of people) {
    if (!p.identity || !p.device) return false;
    const { identity } = await meet(p.identity);
    if (identity.userId !== p.user_id) throw new Error('A key belongs to another person.');
    parts[p.user_id] = { device: p.device, sealed: await sealEpochKey(raw, identity.keys, unit, id, p.identity) };
  }
  const proof = await epochProof(raw, unit, id);
  return putKey(meeting, { id, after, proof, signature: signEpoch(me.keys, unit, id, proof), parts });
}

/**
 * Who has to make the next key, and how long to wait for them: a person who comes makes it at once; when somebody left,
 * whoever is in the meeting longest does. The others take over one after the other if that page does not.
 */
export function keyTurn(people: MeetPerson[], devices: string[], self = DEVICE): number | null {
  const inside = people.filter((p) => p.state === 'in' && p.device);
  const same = inside.length === devices.length && inside.every((p) => devices.includes(p.device as string));
  if (same || !inside.some((p) => p.device === self)) return null;
  if (!devices.includes(self)) return 0;
  const older = inside.filter((p) => devices.includes(p.device as string)).sort((a, b) => a.joined_at.localeCompare(b.joined_at));
  const rank = older.findIndex((p) => p.device === self);
  const somebodyNew = inside.some((p) => !devices.includes(p.device as string));
  return (somebodyNew ? 2_500 : 300) + rank * 1_500;
}

/** Thirty digits that are the same on every page when nobody is in between. */
export async function safetyDigits(key: OpenKey): Promise<string[]> {
  const hash = new DataView(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`craftly-meet/1 ${key.id} ${key.proof}`)));
  return Array.from({ length: 6 }, (_, i) => String(hash.getUint32(i * 4) % 100_000).padStart(5, '0'));
}

export async function lockNote(meeting: string, key: OpenKey, noteId: string, text: string): Promise<string> {
  const me = myself();
  return sealMessage(key.notes, me.keys, { unitKey: unitOf(meeting), epochId: key.id, messageId: noteId, senderId: me.userId }, { text, replyTo: null, identity: me.identity });
}
export async function openNote(meeting: string, key: OpenKey, noteId: string, from: string, body: string): Promise<string> {
  return (await openMessage(key.notes, body, { unitKey: unitOf(meeting), epochId: key.id, messageId: noteId, senderId: from }, identityOf)).text;
}
