import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PROMPT_DOWNLOAD_URL,
  PROMPT_VERSION_STORAGE_KEY,
  PromptUpdateStatusKind,
  computePromptContentHash,
  getBuiltPromptHash,
  resolvePromptUpdateState,
} from './promptVersion.model';

const PROMPT_SYNC_EVENT = 'craftly:prompt-downloaded';
const LIVE_CHECK_THROTTLE_MS = 2 * 60 * 1000;
const LIVE_CHECK_INTERVAL_MS = 5 * 60 * 1000;

function readStoredDownloadedHash(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(PROMPT_VERSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredDownloadedHash(hash: string): void {
  try {
    if (typeof window === 'undefined' || !hash) return;
    window.localStorage.setItem(PROMPT_VERSION_STORAGE_KEY, hash);
  } catch {
    // Ignore storage quota or private-browsing blocks cleanly.
  }
}

export interface PromptUpdateHookResult {
  hasUpdate: boolean;
  statusKind: PromptUpdateStatusKind;
  activeHash: string;
  shortVersionTag: string;
  markPromptDownloaded: () => void;
}

/** Tracks whether the contributor has the latest deployed Prompt R12.1 (.md). */
export function usePromptUpdateStatus(): PromptUpdateHookResult {
  const [activeHash, setActiveHash] = useState<string>(() => getBuiltPromptHash());
  const [downloadedHash, setDownloadedHash] = useState<string | null>(() => readStoredDownloadedHash());
  const lastFetchAtRef = useRef<number>(0);

  const checkLivePromptHash = useCallback(async (force = false) => {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    const now = Date.now();
    if (!force && now - lastFetchAtRef.current < LIVE_CHECK_THROTTLE_MS) return;
    lastFetchAtRef.current = now;
    try {
      const res = await fetch(PROMPT_DOWNLOAD_URL, { cache: 'no-store' });
      if (!res.ok) return;
      const text = await res.text();
      if (!text.trim()) return;
      const liveHash = await computePromptContentHash(text);
      if (liveHash) {
        setActiveHash((prev) => (prev === liveHash ? prev : liveHash));
      }
    } catch {
      // Offline or transient failure: fall back safely to the bundled build hash.
    }
  }, []);

  useEffect(() => {
    void checkLivePromptHash(true);
    const handleSync = () => setDownloadedHash(readStoredDownloadedHash());
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === PROMPT_VERSION_STORAGE_KEY) {
        handleSync();
      }
    };
    const handleFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void checkLivePromptHash(false);
    };

    window.addEventListener(PROMPT_SYNC_EVENT, handleSync);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);
    const intervalId = window.setInterval(() => {
      void checkLivePromptHash(false);
    }, LIVE_CHECK_INTERVAL_MS);

    return () => {
      window.removeEventListener(PROMPT_SYNC_EVENT, handleSync);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
      window.clearInterval(intervalId);
    };
  }, [checkLivePromptHash]);

  const markPromptDownloaded = useCallback(() => {
    const hashToSave = activeHash || getBuiltPromptHash();
    if (!hashToSave) return;
    writeStoredDownloadedHash(hashToSave);
    setDownloadedHash(hashToSave);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PROMPT_SYNC_EVENT));
    }
  }, [activeHash]);

  const state = resolvePromptUpdateState(activeHash, downloadedHash);
  return {
    hasUpdate: state.hasUpdate,
    statusKind: state.statusKind,
    activeHash: state.activeHash,
    shortVersionTag: state.activeHash ? state.activeHash.slice(0, 7) : '',
    markPromptDownloaded,
  };
}
