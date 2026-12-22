import type { Shot } from './feedback.types';

const MAX_EDGE = 2200;
const MAX_BYTES = 1_900_000;

const toJpeg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));

/** Redraws a picture as a JPEG that fits. This also removes what a photo says about place and device. */
export async function prepareShot(file: File): Promise<Shot> {
  const unreadable = new Error(`${file.name || 'This file'} is not a picture that can be read here.`);
  if (!file.type.startsWith('image/')) throw unreadable;
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) throw unreadable;
  const scale = Math.min(1, MAX_EDGE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw unreadable;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  for (const quality of [0.88, 0.7, 0.5]) {
    const blob = await toJpeg(canvas, quality);
    if (blob && blob.size <= MAX_BYTES) return { id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) };
  }
  throw new Error(`${file.name || 'This picture'} is too large.`);
}
