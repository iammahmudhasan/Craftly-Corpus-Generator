// The accepted size of one corpus ZIP (docs/decisions/0017-upload-size-range.md).
// Same numbers and text as src/features/uploads/uploadSize.model.ts and
// private.corpus_size_refusal; scripts/lib/upload-size.checks.mjs compares them.

export const MIN_CORPUS_ZIP_BYTES = 204_800; // 200 KB
export const MAX_CORPUS_ZIP_BYTES = 819_200; // 800 KB

const kb = (bytes: number) => bytes / 1024;

/** Why a corpus ZIP of this size is refused, or null when it fits. */
export function corpusSizeRefusal(
  bytes: number,
  minBytes: number = MIN_CORPUS_ZIP_BYTES,
  maxBytes: number = MAX_CORPUS_ZIP_BYTES
): string | null {
  if (bytes >= minBytes && bytes <= maxBytes) return null;
  const head = `Archive is ${kb(bytes).toFixed(1)} KB; a corpus ZIP must be ${kb(minBytes)}–${kb(maxBytes)} KB.`;
  return bytes < minBytes
    ? `${head} Put about 60 cases with their full real source pages in one ZIP; never pad or repeat text.`
    : `${head} Split the cases into two ZIPs.`;
}

/** The refusal as an error body and status: 422 when too small, 413 when too large. */
export function corpusSizeError(
  bytes: number,
  maxBytes: number = MAX_CORPUS_ZIP_BYTES
): { httpStatus: number; body: { code: string; error: string; training_authorized: false } } | null {
  const error = corpusSizeRefusal(bytes, MIN_CORPUS_ZIP_BYTES, maxBytes);
  if (!error) return null;
  const small = bytes < MIN_CORPUS_ZIP_BYTES;
  return {
    httpStatus: small ? 422 : 413,
    body: { code: small ? 'upload_too_small' : 'upload_too_large', error, training_authorized: false },
  };
}
