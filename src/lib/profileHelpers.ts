// Pure Node-safe re-export barrel; implementation lives in src/features/profile/
export {
  ALLOWED_AVATAR_MIME_TYPES,
  AVATAR_BUCKET_NAME,
  AVATAR_EXPORT_SIZE,
  AVATAR_FILTER_PRESETS,
  AVATAR_PREVIEW_CROP_SIZE,
  AVATAR_PREVIEW_STAGE_SIZE,
  MAX_AVATAR_INPUT_BYTES,
  MAX_AVATAR_OUTPUT_BYTES,
  MAX_AVATAR_ZOOM,
  MAX_DISPLAY_NAME_LENGTH,
  MIN_AVATAR_ZOOM,
} from '../features/profile/profile.constants';
export {
  buildAvatarStoragePath,
  buildCssFilterString,
  clampCropOffsets,
  computeAvatarCoverScale,
  extractAvatarStoragePath,
  getEffectiveImageDimensions,
  normalizeDisplayName,
  normalizeRotationDeg,
  validateAvatarFile,
} from '../features/profile/profile.model';
export {
  exportCroppedAvatarFile,
  prepareAvatarUploadBlob,
  renderAvatarToCanvas,
} from '../features/profile/profile.service';
export type { AvatarCropTransform, AvatarFilterPreset } from '../features/profile/profile.types';
