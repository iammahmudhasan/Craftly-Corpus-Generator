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
  // Preserve animated GIFs directly (just enforce output size ceiling)
  if (mime === 'image/gif') {
    if (file.size > MAX_AVATAR_OUTPUT_BYTES) {
      throw new Error('GIF avatars must be 2 MB or smaller.');
    }
    return { blob: file, mimeType: 'image/gif' };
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

    const outMime = mime === 'image/png' ? 'image/png' : 'image/webp';
    const encode = (type: string, quality: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

    let encoded = await encode(outMime, 0.88);
    if (!encoded || encoded.size === 0) {
      encoded = await encode('image/jpeg', 0.88);
    }
    if (encoded && encoded.size <= MAX_AVATAR_OUTPUT_BYTES) {
      return { blob: encoded, mimeType: encoded.type || outMime };
    }
    // Fallback stronger JPEG compression if PNG still exceeds 2 MB
    const compressedJpeg = await encode('image/jpeg', 0.8);
    if (compressedJpeg && compressedJpeg.size <= MAX_AVATAR_OUTPUT_BYTES) {
      return { blob: compressedJpeg, mimeType: 'image/jpeg' };
    }
    throw new Error('Compressed avatar still exceeds the 2 MB limit. Try a smaller image.');
  } finally {
    bitmap?.close();
  }
}
