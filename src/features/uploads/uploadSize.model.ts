import { MAX_CORPUS_ZIP_BYTES, MIN_CORPUS_ZIP_BYTES } from './uploads.constants';

const kb = (bytes: number) => bytes / 1024;

/** The accepted range as text, for labels: `200–800 KB`. */
export const CORPUS_SIZE_RANGE_LABEL = `${kb(MIN_CORPUS_ZIP_BYTES)}–${kb(MAX_CORPUS_ZIP_BYTES)} KB`;

/**
 * Why a corpus ZIP of this size is refused, or null when it fits (ADR 0017).
 * Same text as corpus-upload/upload_size.ts and private.corpus_size_refusal.
 */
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
