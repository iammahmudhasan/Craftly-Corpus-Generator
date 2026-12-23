import { ed25519 } from '@noble/curves/ed25519.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ml_kem768_x25519 } from '@noble/post-quantum/hybrid.js';
import { readNotes, type FileNote } from './files';
import { readExtra, type MessageExtra } from './extra';

/**
 * The cryptography of the chat, from standard parts (docs/decisions/0036). Nothing here talks to the server.
 *
 * - A person's keys: X-Wing (ML-KEM-768 with X25519) to receive keys, ML-DSA-65 with Ed25519 to sign.
 * - A conversation's key ("epoch"): 32 random bytes, locked for each person with X-Wing, signed by who made it.
 * - A message: AES-256-GCM with that key, signed by the writer.
 */
const VERSION = 'craftly-chat/1';
const KEM_PUBLIC = 1216;
const DSA_PUBLIC = 1952;
const KEM_CIPHER = 1120;
const DSA_SIGNATURE = 3309;
const IV = 12;

export type Bytes = Uint8Array<ArrayBuffer>;

export interface PublicKeys {
  kem: Bytes;
  dsa: Bytes;
  ed: Bytes;
}

export interface SecretKeys {
  publicKeys: string;
  kem: Uint8Array;
  dsa: Uint8Array;
  ed: Uint8Array;
}

const utf8 = new TextEncoder();
const own = (b: Uint8Array): Bytes => new Uint8Array(b);
export const randomBytes = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
export const fromBase64 = (text: string): Bytes => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Labels cannot run into each other: JSON keeps the borders. */
const label = (...parts: string[]): Bytes => own(utf8.encode(JSON.stringify([VERSION, ...parts])));

async function derive(secret: Uint8Array, info: Bytes): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', own(secret), 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info }, key, 256));
}

const aesKey = (raw: Uint8Array) => crypto.subtle.importKey('raw', own(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);

async function lock(key: CryptoKey, plain: Uint8Array, context: Bytes): Promise<Bytes> {
  const iv = randomBytes(IV);
  return join(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context }, key, own(plain))));
}

async function unlock(key: CryptoKey, sealed: Bytes, context: Bytes): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.slice(0, IV), additionalData: context }, key, sealed.slice(IV)));
}

const edKeys = new Map<string, Promise<CryptoKey | null>>();
/** Checks a signature with the browser's own Ed25519, some twenty times faster than ours; older browsers have none. */
async function edSigned(signature: Bytes, text: Bytes, by: Bytes): Promise<boolean> {
  const name = toBase64(by);
  let key = edKeys.get(name);
  if (!key) edKeys.set(name, (key = crypto.subtle.importKey('raw', by, 'Ed25519', false, ['verify']).catch(() => null)));
  const native = await key;
  return native ? crypto.subtle.verify('Ed25519', native, signature, text) : ed25519.verify(signature, text, by, { zip215: false });
}

// A person ----------------------------------------------------------------------------------------

/** All keys of a person come from one 32-byte seed, which is all a device or a backup has to keep. */
export async function secretKeysFrom(seed: Uint8Array): Promise<SecretKeys> {
  const [kemSeed, dsaSeed, edSeed] = await Promise.all(['kem', 'ml-dsa', 'ed25519'].map((use) => derive(seed, label('identity', use))));
  const kem = ml_kem768_x25519.keygen(kemSeed);
  const dsa = ml_dsa65.keygen(dsaSeed);
  return { publicKeys: toBase64(join(kem.publicKey, dsa.publicKey, ed25519.getPublicKey(edSeed))), kem: kem.secretKey, dsa: dsa.secretKey, ed: edSeed };
}

export function readPublicKeys(text: string): PublicKeys {
  const all = fromBase64(text);
  if (all.length !== KEM_PUBLIC + DSA_PUBLIC + 32) throw new Error('Broken chat keys');
  return { kem: all.slice(0, KEM_PUBLIC), dsa: all.slice(KEM_PUBLIC, KEM_PUBLIC + DSA_PUBLIC), ed: all.slice(KEM_PUBLIC + DSA_PUBLIC) };
}

export async function fingerprint(publicKeys: string): Promise<string> {
  return toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', fromBase64(publicKeys))));
}

/** Sixty digits two people compare; the same on both sides only when nobody swapped a key between them. */
export async function securityNumber(a: string, b: string): Promise<string[]> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-512', label('security number', ...[a, b].sort())));
  return Array.from({ length: 12 }, (_, i) => {
    const at = i * 5;
    const n = digest.slice(at, at + 5).reduce((sum, byte) => sum * 256 + byte, 0);
    return String(n % 100_000).padStart(5, '0');
  });
}

// The key of a conversation -----------------------------------------------------------------------

export const epochProof = async (key: Uint8Array, unitKey: string, epochId: string) => toBase64(await derive(key, label('proof', unitKey, epochId)));

export function signEpoch(me: SecretKeys, unitKey: string, epochId: string, proof: string): string {
  const text = label('epoch', unitKey, epochId, proof);
  return toBase64(join(ml_dsa65.sign(text, me.dsa), ed25519.sign(text, me.ed)));
}

/** Both signatures must hold, so one broken method is not enough to forge. */
export function epochSigned(by: PublicKeys, unitKey: string, epochId: string, proof: string, signature: string): boolean {
  const text = label('epoch', unitKey, epochId, proof);
  const all = fromBase64(signature);
  return all.length === DSA_SIGNATURE + 64 && ml_dsa65.verify(all.slice(0, DSA_SIGNATURE), text, by.dsa) && ed25519.verify(all.slice(DSA_SIGNATURE), text, by.ed, { zip215: false });
}

export async function sealEpochKey(key: Uint8Array, to: PublicKeys, unitKey: string, epochId: string, identity: string): Promise<string> {
  const context = label('epoch key', unitKey, epochId, identity);
  const { cipherText, sharedSecret } = ml_kem768_x25519.encapsulate(to.kem);
  return toBase64(join(cipherText, await lock(await aesKey(await derive(sharedSecret, context)), key, context)));
}

export async function openEpochKey(sealed: string, me: SecretKeys, unitKey: string, epochId: string, identity: string): Promise<Bytes> {
  const context = label('epoch key', unitKey, epochId, identity);
  const all = fromBase64(sealed);
  const shared = ml_kem768_x25519.decapsulate(all.slice(0, KEM_CIPHER), me.kem);
  return unlock(await aesKey(await derive(shared, context)), all.slice(KEM_CIPHER), context);
}

// A message ---------------------------------------------------------------------------------------

export interface MessagePlace {
  unitKey: string;
  epochId: string;
  messageId: string;
  senderId: string;
}

export interface MessageContent {
  text: string;
  replyTo: string | null;
  /** What comes with it, with the key of each file. */
  files?: FileNote[];
  /** Added later at the end of the locked list, so pages from before it still read the text. */
  extra?: MessageExtra;
  /** The keys of the writer it was signed with. */
  identity: string;
}

const PAD = 128;
const place = (p: MessagePlace) => label('message', p.unitKey, p.epochId, p.messageId, p.senderId);

export const messageKey = async (epochKey: Uint8Array) => aesKey(await derive(epochKey, label('messages')));

export async function sealMessage(key: CryptoKey, me: SecretKeys, at: MessagePlace, content: MessageContent): Promise<string> {
  const body = JSON.stringify([content.identity, content.replyTo, content.text, ...(content.files?.length || content.extra ? [content.files ?? []] : []), ...(content.extra ? [content.extra] : [])]);
  const signature = toBase64(ed25519.sign(join(place(at), utf8.encode(body)), me.ed));
  const plain = utf8.encode(JSON.stringify([signature, body]));
  // Spaces after the JSON hide the exact length.
  const padded = new Uint8Array(Math.ceil(plain.length / PAD) * PAD).fill(32);
  padded.set(plain);
  return `e1.${at.epochId}.${toBase64(await lock(key, padded, place(at)))}`;
}

const LOCKED = /^e1\.([0-9a-f-]{36})\.([A-Za-z0-9+/=]+)$/;
export const isLocked = (body: string) => body.startsWith('e1.');
export const epochOf = (body: string): string | null => LOCKED.exec(body)?.[1] ?? null;

/** Opens a message and checks who wrote it. Throws when either fails. */
export async function openMessage(key: CryptoKey, body: string, at: MessagePlace, keysOf: (identity: string) => Promise<{ userId: string; keys: PublicKeys } | null>): Promise<MessageContent> {
  const sealed = LOCKED.exec(body)?.[2];
  if (!sealed) throw new Error('Not a locked message');
  const [signature, signed] = JSON.parse(new TextDecoder().decode(await unlock(key, fromBase64(sealed), place(at)))) as [string, string];
  const [identity, replyTo, text, files, more] = JSON.parse(signed) as [string, string | null, string, unknown, unknown];
  const writer = await keysOf(identity);
  if (writer?.userId !== at.senderId || !(await edSigned(fromBase64(signature), join(place(at), utf8.encode(signed)), writer.keys.ed))) throw new Error('Not from this person');
  const notes = readNotes(files);
  const extra = readExtra(more);
  return { text, replyTo, identity, ...(notes.length ? { files: notes } : {}), ...(extra ? { extra } : {}) };
}

// The recovery code -------------------------------------------------------------------------------

/** No I, L, O or U: they are misread. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 24;

export function newRecoveryCode(): string {
  return Array.from(randomBytes(CODE_LENGTH), (b) => LETTERS[b & 31]).join('');
}
export const showCode = (code: string) => code.match(/.{1,4}/g)?.join('-') ?? '';
/** What somebody typed: spaces, dashes and small letters do not matter. */
export const readCode = (typed: string) => typed.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
export const isWholeCode = (code: string) => code.length === CODE_LENGTH && [...code].every((c) => LETTERS.includes(c));

async function codeKey(code: string, salt: Bytes): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', own(utf8.encode(code)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-512', salt, iterations: 600_000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function sealBackup(seed: Uint8Array, code: string, identity: string): Promise<string> {
  const salt = randomBytes(16);
  return toBase64(join(salt, await lock(await codeKey(code, salt), seed, label('backup', identity))));
}

export async function openBackup(sealed: string, code: string, identity: string): Promise<Bytes> {
  const all = fromBase64(sealed);
  return unlock(await codeKey(code, all.slice(0, 16)), all.slice(16), label('backup', identity));
}
