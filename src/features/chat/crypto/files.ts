/**
 * Files of a message (docs/decisions/0037). Each file has a key of its own, used once, which travels inside
 * the locked message. The file is locked in parts of 1 MiB with AES-256-GCM; the number of a part and
 * whether it is the last are in its nonce, so parts cannot be moved, dropped or cut off unnoticed.
 */
export type FileKind = 'image' | 'video' | 'voice' | 'file';

/** What the locked message says about a file. */
export interface FileNote {
  id: string;
  key: string;
  kind: FileKind;
  name: string;
  type: string;
  size: number;
  w?: number;
  h?: number;
  seconds?: number;
  /** A few pixels, shown until the picture is there. JPEG in Base64. */
  tiny?: string;
  /** Loudness of a voice message, one letter for each bar. */
  bars?: string;
}

const PART = 1_048_576;
const TAG = 16;
export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 100 * 1_000_000;

const nonce = (index: number, last: boolean) => {
  const iv = new Uint8Array(12);
  const view = new DataView(iv.buffer);
  view.setUint32(4, index);
  view.setUint32(8, last ? 1 : 0);
  return iv;
};
const fileKey = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function lockFile(file: Blob): Promise<{ key: string; sealed: Blob }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await fileKey(raw);
  const count = Math.max(1, Math.ceil(file.size / PART));
  const parts: Blob[] = [];
  for (let i = 0; i < count; i++) {
    const plain = await file.slice(i * PART, (i + 1) * PART).arrayBuffer();
    // As Blobs the finished parts may leave the memory of a phone.
    parts.push(new Blob([await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce(i, i === count - 1) }, key, plain)]));
  }
  return { key: btoa(String.fromCharCode(...raw)), sealed: new Blob(parts) };
}

/** Unlocks while the file is still arriving. Throws when anything in it was changed. */
export async function openFile(sealed: ReadableStream<Uint8Array>, note: Pick<FileNote, 'key' | 'size'>, type: string, onProgress: (part: number) => void = () => undefined): Promise<Blob> {
  const key = await fileKey(Uint8Array.from(atob(note.key), (c) => c.charCodeAt(0)));
  const count = Math.max(1, Math.ceil(note.size / PART));
  const parts: Blob[] = [];
  const buffer = new Uint8Array(PART + TAG);
  let filled = 0;
  const flush = async () => {
    if (parts.length >= count) throw new Error('The file is longer than it should be');
    parts.push(new Blob([await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce(parts.length, parts.length === count - 1) }, key, buffer.slice(0, filled))]));
    filled = 0;
    onProgress(parts.length / count);
  };
  const reader = sealed.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (let at = 0; at < value.length; ) {
      const take = Math.min(value.length - at, buffer.length - filled);
      buffer.set(value.subarray(at, at + take), filled);
      filled += take;
      at += take;
      if (filled === buffer.length) await flush();
    }
  }
  if (filled) await flush();
  const file = new Blob(parts, { type });
  if (parts.length !== count || file.size !== note.size) throw new Error('The file is not complete');
  return file;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const KINDS: ReadonlyArray<string> = ['image', 'video', 'voice', 'file'];
const number = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(v, max) : undefined);

/** The list as somebody else's page wrote it: only what has the right form is kept. */
export function readNotes(value: unknown): FileNote[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_FILES).flatMap((v: Record<string, unknown> | null) => {
    if (!v || !UUID.test(String(v.id)) || !BASE64.test(String(v.key)) || !KINDS.includes(String(v.kind)) || typeof v.size !== 'number' || v.size < 0) return [];
    return [{
      id: String(v.id),
      key: String(v.key),
      kind: v.kind as FileKind,
      name: String(v.name ?? 'File').replace(/[\u0000-\u001f/\\\u202a-\u202e\u2066-\u2069]/g, '_').slice(0, 160) || 'File',
      type: String(v.type ?? ''),
      size: v.size,
      w: number(v.w, 20_000),
      h: number(v.h, 20_000),
      seconds: number(v.seconds, 86_400),
      tiny: typeof v.tiny === 'string' && BASE64.test(v.tiny) ? v.tiny : undefined,
      bars: typeof v.bars === 'string' ? v.bars.slice(0, 64) : undefined,
    }];
  });
}
