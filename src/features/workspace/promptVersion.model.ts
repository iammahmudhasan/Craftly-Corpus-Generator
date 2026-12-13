export const PROMPT_DOWNLOAD_URL = '/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md';
export const PROMPT_DOWNLOAD_FILENAME = 'Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md';
export const PROMPT_VERSION_STORAGE_KEY = 'craftly.prompt.downloadedHash.v1';

export type PromptUpdateStatusKind = 'none' | 'first_download' | 'updated';

export interface PromptUpdateState {
  activeHash: string;
  downloadedHash: string | null;
  hasUpdate: boolean;
  statusKind: PromptUpdateStatusKind;
}

/** Returns the Vite build-time SHA-256 fingerprint of the bundled R12.1 prompt. */
export function getBuiltPromptHash(): string {
  try {
    return typeof __PROMPT_VERSION_HASH__ === 'string' ? __PROMPT_VERSION_HASH__.trim() : '';
  } catch {
    return '';
  }
}

/** Computes a deterministic 12-char SHA-256 hex digest with LF-normalized line endings. */
export async function computePromptContentHash(markdownText: string): Promise<string> {
  const normalized = markdownText.replace(/\r\n/g, '\n');
  const bytes = new TextEncoder().encode(normalized);
  if (typeof globalThis.crypto?.subtle?.digest !== 'function') return '';
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 12);
}

/** Compares active prompt hash against the contributor's last downloaded hash. */
export function resolvePromptUpdateState(
  activeHash: string | null | undefined,
  downloadedHash: string | null | undefined
): PromptUpdateState {
  const cleanActive = (activeHash || '').trim();
  const cleanDownloaded = (downloadedHash || '').trim() || null;
  if (!cleanActive || cleanDownloaded === cleanActive) {
    return {
      activeHash: cleanActive,
      downloadedHash: cleanDownloaded,
      hasUpdate: false,
      statusKind: 'none',
    };
  }
  return {
    activeHash: cleanActive,
    downloadedHash: cleanDownloaded,
    hasUpdate: true,
    statusKind: cleanDownloaded ? 'updated' : 'first_download',
  };
}
