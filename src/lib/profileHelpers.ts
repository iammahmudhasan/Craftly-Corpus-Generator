export const AVATAR_BUCKET_NAME = 'profile-avatars';
export const MAX_AVATAR_OUTPUT_BYTES = 2 * 1024 * 1024; // 2 MiB (matches Supabase bucket ceiling)
export const MAX_AVATAR_INPUT_BYTES = 10 * 1024 * 1024; // 10 MiB raw input before client-side resize
export const MAX_DISPLAY_NAME_LENGTH = 80;
export const ALLOWED_AVATAR_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

const ALLOWED_AVATAR_SET = new Set<string>(ALLOWED_AVATAR_MIME_TYPES);

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export function normalizeDisplayName(raw: string): {
  value: string;
  error: string | null;
} {
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { value: '', error: 'Display name cannot be empty.' };
  }
  if (cleaned.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      value: cleaned.slice(0, MAX_DISPLAY_NAME_LENGTH),
      error: `Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`,
    };
  }
  return { value: cleaned, error: null };
}

export function validateAvatarFile(file: { type: string; size: number }): {
  ok: boolean;
  error?: string;
} {
  const mime = String(file.type || '').trim().toLowerCase();
  if (!ALLOWED_AVATAR_SET.has(mime)) {
    return {
      ok: false,
      error: 'Profile picture must be a JPG, PNG, WebP, or GIF image.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'Selected image file is empty.' };
  }
  if (file.size > MAX_AVATAR_INPUT_BYTES) {
    return {
      ok: false,
      error: 'Selected image is too large (maximum 10 MB before compression).',
    };
  }
  return { ok: true };
}

export function buildAvatarStoragePath(
  userId: string,
  mimeType: string,
  now: number = Date.now(),
  suffix?: string
): string {
  const normalizedMime = String(mimeType || '').trim().toLowerCase();
  const ext = EXT_BY_MIME[normalizedMime] ?? 'jpg';
  const rand =
    suffix ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10));
  return `${userId}/avatar_${now}_${rand}.${ext}`;
}

/**
 * Extracts the bucket-relative object path from a Supabase Storage public or signed URL
 * belonging to `profile-avatars`, rejecting path traversal.
 */
export function extractAvatarStoragePath(avatarUrl: string | null | undefined): string | null {
  if (!avatarUrl || typeof avatarUrl !== 'string') return null;
  const trimmed = avatarUrl.trim();
  if (!trimmed) return null;
  const markers = [
    `/storage/v1/object/public/${AVATAR_BUCKET_NAME}/`,
    `/storage/v1/object/sign/${AVATAR_BUCKET_NAME}/`,
    `/storage/v1/object/authenticated/${AVATAR_BUCKET_NAME}/`,
  ];
  for (const marker of markers) {
    const idx = trimmed.indexOf(marker);
    if (idx === -1) continue;
    const rawTail = trimmed.slice(idx + marker.length).split('?')[0].split('#')[0];
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawTail);
    } catch {
      return null;
    }
    if (!decoded || /(^|\/)\.\.(\/|$)/.test(decoded) || decoded.startsWith('/')) {
      return null;
    }
    return decoded;
  }
  return null;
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
  // Preserve already-cropped avatars or animated GIFs directly within the size ceiling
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
    const targetSize = Math.min(384, side);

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

export type AvatarFilterPreset = 'original' | 'crisp' | 'warm' | 'bw' | 'vivid';

export const AVATAR_FILTER_PRESETS: {
  id: AvatarFilterPreset;
  label: string;
  cssFilter: string;
}[] = [
  { id: 'original', label: 'Original', cssFilter: 'none' },
  { id: 'crisp', label: 'Crisp', cssFilter: 'contrast(1.12) brightness(1.03) saturate(1.06)' },
  { id: 'vivid', label: 'Vivid', cssFilter: 'contrast(1.08) saturate(1.28) brightness(1.02)' },
  { id: 'warm', label: 'Warm', cssFilter: 'sepia(0.18) saturate(1.15) brightness(1.04)' },
  { id: 'bw', label: 'B&W', cssFilter: 'grayscale(1) contrast(1.12)' },
];

export const AVATAR_PREVIEW_STAGE_SIZE = 260;
export const AVATAR_PREVIEW_CROP_SIZE = 224;
export const AVATAR_EXPORT_SIZE = 384;
export const MIN_AVATAR_ZOOM = 1;
export const MAX_AVATAR_ZOOM = 3;

export interface AvatarCropTransform {
  offsetX: number;
  offsetY: number;
  zoom: number;
  rotationDeg: number; // 0 | 90 | 180 | 270
  flipH: boolean;
  filterId: AvatarFilterPreset;
  brightnessPct?: number; // 80..120 (default 100)
}

export function normalizeRotationDeg(deg: number): number {
  const m = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return m;
}

export function getEffectiveImageDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotationDeg: number
): { width: number; height: number } {
  const norm = normalizeRotationDeg(rotationDeg);
  if (norm === 90 || norm === 270) {
    return { width: naturalHeight, height: naturalWidth };
  }
  return { width: naturalWidth, height: naturalHeight };
}

export function computeAvatarCoverScale(
  naturalWidth: number,
  naturalHeight: number,
  cropSize: number,
  rotationDeg: number
): number {
  const eff = getEffectiveImageDimensions(naturalWidth, naturalHeight, rotationDeg);
  if (eff.width <= 0 || eff.height <= 0 || cropSize <= 0) return 1;
  return Math.max(cropSize / eff.width, cropSize / eff.height);
}

/**
 * Clamps pan offsets so the rotated & zoomed image always covers the entire crop area.
 */
export function clampCropOffsets(params: {
  offsetX: number;
  offsetY: number;
  naturalWidth: number;
  naturalHeight: number;
  cropSize: number;
  zoom: number;
  rotationDeg: number;
}): { offsetX: number; offsetY: number; maxOffsetX: number; maxOffsetY: number } {
  const zoom = Math.min(MAX_AVATAR_ZOOM, Math.max(MIN_AVATAR_ZOOM, params.zoom || 1));
  const eff = getEffectiveImageDimensions(
    params.naturalWidth,
    params.naturalHeight,
    params.rotationDeg
  );
  const baseScale = computeAvatarCoverScale(
    params.naturalWidth,
    params.naturalHeight,
    params.cropSize,
    params.rotationDeg
  );
  const dispW = eff.width * baseScale * zoom;
  const dispH = eff.height * baseScale * zoom;
  const maxOffsetX = Math.max(0, (dispW - params.cropSize) / 2);
  const maxOffsetY = Math.max(0, (dispH - params.cropSize) / 2);

  return {
    offsetX: Math.min(maxOffsetX, Math.max(-maxOffsetX, params.offsetX)),
    offsetY: Math.min(maxOffsetY, Math.max(-maxOffsetY, params.offsetY)),
    maxOffsetX,
    maxOffsetY,
  };
}

export function buildCssFilterString(
  filterId: AvatarFilterPreset,
  brightnessPct: number = 100
): string {
  const preset = AVATAR_FILTER_PRESETS.find((p) => p.id === filterId)?.cssFilter ?? 'none';
  const clampedBrightness = Math.min(130, Math.max(70, Math.round(brightnessPct || 100)));
  const brightnessPart = clampedBrightness === 100 ? '' : `brightness(${(clampedBrightness / 100).toFixed(2)})`;
  if (preset === 'none' && !brightnessPart) return 'none';
  if (preset === 'none') return brightnessPart;
  return brightnessPart ? `${preset} ${brightnessPart}` : preset;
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

  // Paint neutral white backing first in case source PNG has transparency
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
