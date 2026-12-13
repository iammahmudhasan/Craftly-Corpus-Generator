import {
  AVATAR_EXPORT_SIZE,
  AVATAR_PREVIEW_CROP_SIZE,
  EXT_BY_MIME,
  MAX_AVATAR_OUTPUT_BYTES,
  MAX_AVATAR_ZOOM,
  MIN_AVATAR_ZOOM,
} from './profile.constants';
import {
  buildCssFilterString,
  clampCropOffsets,
  computeAvatarCoverScale,
  normalizeRotationDeg,
  validateAvatarFile,
} from './profile.model';
import type { AvatarCropTransform } from './profile.types';

async function encodeAvatarCanvas(
  canvas: HTMLCanvasElement,
  preferredMime: string
): Promise<{ blob: Blob; mimeType: string }> {
  const outMime = preferredMime === 'image/png' ? 'image/png' : 'image/webp';
  const encode = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

  let encoded = await encode(outMime, 0.9);
  if (!encoded || encoded.size === 0) {
    encoded = await encode('image/jpeg', 0.9);
  }
  if (encoded && encoded.size <= MAX_AVATAR_OUTPUT_BYTES) {
    return { blob: encoded, mimeType: encoded.type || outMime };
  }
  const compressedJpeg = await encode('image/jpeg', 0.82);
  if (compressedJpeg && compressedJpeg.size <= MAX_AVATAR_OUTPUT_BYTES) {
    return { blob: compressedJpeg, mimeType: 'image/jpeg' };
  }
  throw new Error('Compressed avatar still exceeds the 2 MB limit. Try a smaller image.');
}

/**
 * Center-crops and scales static images (JPG/PNG/WebP) to at most 384x384 px
 * so avatars load fast and stay well within the 2 MiB bucket ceiling.
 */
export async function prepareAvatarUploadBlob(file: File): Promise<{
  blob: Blob;
  mimeType: string;
}> {
  const validation = validateAvatarFile(file);
  if (!validation.ok) {
    throw new Error(validation.error || 'Invalid profile image.');
  }

  const mime = String(file.type).trim().toLowerCase();
  if (
    (file.name.startsWith('avatar_edited.') || mime === 'image/gif') &&
    file.size <= MAX_AVATAR_OUTPUT_BYTES
  ) {
    return { blob: file, mimeType: mime };
  }
  if (mime === 'image/gif' && file.size > MAX_AVATAR_OUTPUT_BYTES) {
    throw new Error('GIF avatars must be 2 MB or smaller.');
  }

  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    if (file.size > MAX_AVATAR_OUTPUT_BYTES) {
      throw new Error('Image must be 2 MB or smaller.');
    }
    return { blob: file, mimeType: mime };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = Math.max(0, Math.floor((bitmap.width - side) / 2));
    const sy = Math.max(0, Math.floor((bitmap.height - side) / 2));
    const targetSize = Math.min(AVATAR_EXPORT_SIZE, side);

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (file.size > MAX_AVATAR_OUTPUT_BYTES) {
        throw new Error('Image must be 2 MB or smaller.');
      }
      return { blob: file, mimeType: mime };
    }

    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, targetSize, targetSize);
    return await encodeAvatarCanvas(canvas, mime);
  } finally {
    bitmap?.close();
  }
}

/**
 * Shared canvas renderer used by both the live crop preview and final 384x384 export,
 * guaranteeing 1:1 pixel alignment between what the user sees and what gets uploaded.
 */
export function renderAvatarToCanvas(params: {
  ctx: CanvasRenderingContext2D;
  source: CanvasImageSource;
  naturalWidth: number;
  naturalHeight: number;
  canvasSize: number;
  targetCropSize: number;
  previewCropSize: number;
  transform: AvatarCropTransform;
}): void {
  const {
    ctx,
    source,
    naturalWidth,
    naturalHeight,
    canvasSize,
    targetCropSize,
    previewCropSize,
    transform,
  } = params;

  const zoom = Math.min(MAX_AVATAR_ZOOM, Math.max(MIN_AVATAR_ZOOM, transform.zoom || 1));
  const rotation = normalizeRotationDeg(transform.rotationDeg);
  const clamped = clampCropOffsets({
    offsetX: transform.offsetX,
    offsetY: transform.offsetY,
    naturalWidth,
    naturalHeight,
    cropSize: previewCropSize,
    zoom,
    rotationDeg: rotation,
  });

  const basePreviewScale = computeAvatarCoverScale(
    naturalWidth,
    naturalHeight,
    previewCropSize,
    rotation
  );
  const ratio = previewCropSize > 0 ? targetCropSize / previewCropSize : 1;
  const drawScale = basePreviewScale * zoom * ratio;

  ctx.save();
  ctx.clearRect(0, 0, canvasSize, canvasSize);
  if ('filter' in ctx) {
    ctx.filter = buildCssFilterString(transform.filterId, transform.brightnessPct);
  }
  ctx.translate(
    canvasSize / 2 + clamped.offsetX * ratio,
    canvasSize / 2 + clamped.offsetY * ratio
  );
  ctx.rotate((rotation * Math.PI) / 180);
  if (transform.flipH) {
    ctx.scale(-1, 1);
  }
  ctx.drawImage(
    source,
    (-naturalWidth * drawScale) / 2,
    (-naturalHeight * drawScale) / 2,
    naturalWidth * drawScale,
    naturalHeight * drawScale
  );
  ctx.restore();
}

/** Renders the cropped avatar transform into a WebP/PNG/JPEG upload File. */
export async function exportCroppedAvatarFile(params: {
  source: CanvasImageSource;
  naturalWidth: number;
  naturalHeight: number;
  transform: AvatarCropTransform;
  preferredMime?: string;
  previewCropSize?: number;
  exportSize?: number;
}): Promise<File> {
  const exportSize = params.exportSize ?? AVATAR_EXPORT_SIZE;
  const previewCropSize = params.previewCropSize ?? AVATAR_PREVIEW_CROP_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = exportSize;
  canvas.height = exportSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available in this browser.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, exportSize, exportSize);

  renderAvatarToCanvas({
    ctx,
    source: params.source,
    naturalWidth: params.naturalWidth,
    naturalHeight: params.naturalHeight,
    canvasSize: exportSize,
    targetCropSize: exportSize,
    previewCropSize,
    transform: params.transform,
  });

  const preferredMime = params.preferredMime || 'image/webp';
  const { blob, mimeType } = await encodeAvatarCanvas(canvas, preferredMime);
  const ext = EXT_BY_MIME[mimeType] ?? 'webp';
  return new File([blob], `avatar_edited.${ext}`, {
    type: mimeType,
    lastModified: Date.now(),
  });
}
