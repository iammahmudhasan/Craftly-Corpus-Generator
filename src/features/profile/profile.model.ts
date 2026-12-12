import {
  ALLOWED_AVATAR_SET,
  AVATAR_BUCKET_NAME,
  AVATAR_FILTER_PRESETS,
  EXT_BY_MIME,
  MAX_AVATAR_INPUT_BYTES,
  MAX_AVATAR_ZOOM,
  MAX_DISPLAY_NAME_LENGTH,
  MIN_AVATAR_ZOOM,
} from './profile.constants';
import type { AvatarFilterPreset } from './profile.types';

/** Normalizes and validates a user's display name for profile updates. */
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

/** Validates MIME type, non-empty size, and maximum input limit for avatar uploads. */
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

/** Constructs the deterministic bucket-relative storage path for an avatar upload. */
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

/** Snaps any angle to one of {0, 90, 180, 270}. */
export function normalizeRotationDeg(deg: number): number {
  return ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
}

/** Returns image dimensions adjusted for right-angle rotations. */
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

/** Computes minimum scale factor so the rotated image covers the square crop box. */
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

/** Composes the CSS filter string from a named preset and brightness percentage. */
export function buildCssFilterString(
  filterId: AvatarFilterPreset,
  brightnessPct: number = 100
): string {
  const preset = AVATAR_FILTER_PRESETS.find((p) => p.id === filterId)?.cssFilter ?? 'none';
  const clampedBrightness = Math.min(130, Math.max(70, Math.round(brightnessPct || 100)));
  const brightnessPart =
    clampedBrightness === 100 ? '' : `brightness(${(clampedBrightness / 100).toFixed(2)})`;
  if (preset === 'none' && !brightnessPart) return 'none';
  if (preset === 'none') return brightnessPart;
  return brightnessPart ? `${preset} ${brightnessPart}` : preset;
}
