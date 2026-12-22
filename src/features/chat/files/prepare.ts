import { lockFile, MAX_FILE_BYTES, type FileNote } from '../crypto/files';
import { keepSealed, putOpened } from './fileStore';
import { putFile, uploadLinks } from './files.service';

/** A chosen file, ready to be locked. Until it is sent its note has an id only this page knows, and no key. */
export interface ReadyFile {
  note: FileNote;
  blob: Blob;
}

const MAX_EDGE = 2048;
const TINY_EDGE = 20;
const AT_ONCE = 3;

function draw(source: CanvasImageSource, w: number, h: number, edge: number): HTMLCanvasElement {
  const scale = Math.min(1, edge / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}
const tinyOf = (source: CanvasImageSource, w: number, h: number) => draw(source, w, h, TINY_EDGE).toDataURL('image/jpeg', 0.5).split(',')[1];

function ready(blob: Blob, note: Pick<FileNote, 'kind' | 'name'> & Partial<FileNote>): ReadyFile {
  const id = crypto.randomUUID();
  putOpened(id, blob);
  return { blob, note: { key: '', type: blob.type, size: blob.size, ...note, name: note.name.slice(-120), id } };
}

/** Drawn again as a JPEG: small, and without the place and device a photo carries. */
async function picture(file: File): Promise<ReadyFile> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  const tiny = tinyOf(bitmap, width, height);
  if (file.type === 'image/gif') {
    bitmap.close();
    return ready(file, { kind: 'image', name: file.name, w: width, h: height, tiny });
  }
  const canvas = draw(bitmap, width, height, MAX_EDGE);
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
  if (!blob) throw new Error('Not drawn');
  return ready(blob, { kind: 'image', name: `${file.name.replace(/\.[^.]*$/, '') || 'Photo'}.jpg`, w: canvas.width, h: canvas.height, tiny });
}

/** The size, the length and a first look at a video; without them it is still sent. */
function video(file: File): Promise<ReadyFile> {
  return new Promise((done) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement('video');
    const finish = () => {
      clearTimeout(timer);
      let look: Partial<FileNote> = {};
      try {
        if (el.videoWidth) look = { w: el.videoWidth, h: el.videoHeight, seconds: Number.isFinite(el.duration) ? el.duration : undefined, tiny: tinyOf(el, el.videoWidth, el.videoHeight) };
      } catch {
        // A frame that cannot be drawn is no reason to refuse the video.
      }
      el.removeAttribute('src');
      URL.revokeObjectURL(url);
      done(ready(file, { kind: look.w ? 'video' : 'file', name: file.name, ...look }));
    };
    const timer = setTimeout(finish, 5_000);
    el.muted = true;
    el.playsInline = true;
    el.preload = 'auto';
    el.onloadeddata = () => {
      el.onseeked = finish;
      el.currentTime = Math.min(0.5, (el.duration || 1) / 2);
    };
    el.onerror = finish;
    el.src = url;
  });
}

export async function prepareFile(file: File): Promise<ReadyFile> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 100 MB.`);
  if (file.size === 0) throw new Error(`${file.name} is empty.`);
  if (file.type.startsWith('image/') && file.type !== 'image/svg+xml') {
    // A format this browser cannot read goes as it is.
    const drawn = await picture(file).catch(() => null);
    if (drawn) return drawn;
  }
  if (file.type.startsWith('video/')) return video(file);
  return ready(file, { kind: 'file', name: file.name });
}

export const voiceFile = (blob: Blob, seconds: number, bars: string): ReadyFile => ready(blob, { kind: 'voice', name: blob.type.includes('mp4') ? 'Voice message.m4a' : 'Voice message.webm', seconds, bars });

/** Locks the files, sends them, and gives the notes for the message. */
export async function sendFiles(unitKey: string, files: ReadyFile[], onProgress: (part: number) => void, signal: AbortSignal): Promise<FileNote[]> {
  const locked: { key: string; sealed: Blob }[] = [];
  for (const f of files) {
    signal.throwIfAborted();
    locked.push(await lockFile(f.blob));
  }
  const links = await uploadLinks(unitKey, locked.map((l) => l.sealed.size));
  const total = locked.reduce((n, l) => n + l.sealed.size, 0);
  const sent = locked.map(() => 0);
  let next = 0;
  const work = async () => {
    while (next < files.length) {
      const i = next++;
      await putFile(links[i].url, locked[i].sealed, (bytes) => {
        sent[i] = bytes;
        onProgress(Math.min(1, sent.reduce((a, b) => a + b, 0) / total));
      }, signal);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, files.length) }, work));
  return files.map((f, i) => {
    putOpened(links[i].id, f.blob);
    void keepSealed(links[i].id, locked[i].sealed);
    return { ...f.note, id: links[i].id, key: locked[i].key };
  });
}
