import type { AvatarFilterPreset } from './profile.types';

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

export const ALLOWED_AVATAR_SET = new Set<string>(ALLOWED_AVATAR_MIME_TYPES);

export const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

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
