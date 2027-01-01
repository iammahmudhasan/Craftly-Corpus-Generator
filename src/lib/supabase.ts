import { createClient } from '@supabase/supabase-js';
import { limitedFetch } from './askServer';
import { repeatWhenConfirmed } from './confirmIdentity';
import { isSession, watchSessionEnd } from './sessionEnd';
import { endOldSharedTab, sessionStore } from './sharedComputer';
import {
  createClockAwareAuthStorage,
  createClockCalibratedFetch,
  readStoredClockOffsetSec,
  writeStoredClockOffsetSec,
} from './sessionClock';

// Read from import.meta.env with fallback check
const envUrl = import.meta.env.VITE_SUPABASE_URL;
const envAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Check if credentials are placeholders or actually configured
export const isSupabaseConfigured = Boolean(
  envUrl &&
  envAnonKey &&
  envUrl !== 'https://your-project-id.supabase.co' &&
  envAnonKey !== 'your-anon-key-here' &&
  envUrl.startsWith('https://')
);

// Fallback dummy URL and key to prevent createClient from throwing on initialization if env is missing
const fallbackUrl = isSupabaseConfigured ? envUrl : 'https://placeholder.supabase.co';
const fallbackKey = isSupabaseConfigured ? envAnonKey : 'placeholder-key';

export const supabaseUrl = envUrl || '';
/** Public by design: row rules decide what it may read. */
export const supabaseAnonKey = envAnonKey || '';

const browserStorage =
  typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
    ? window.localStorage
    : null;

let cachedClockOffsetSec: number | null = readStoredClockOffsetSec(browserStorage);

if (browserStorage) endOldSharedTab();
const clockAwareStorage = browserStorage
  ? createClockAwareAuthStorage(sessionStore, () => cachedClockOffsetSec)
  : undefined;

const clockCalibratedFetch = createClockCalibratedFetch(limitedFetch, (offsetSec) => {
  cachedClockOffsetSec = offsetSec;
  writeStoredClockOffsetSec(browserStorage, offsetSec);
});

/** Only this device: the server has already ended the session, and the others keep theirs. */
const leave = (sessionId: unknown) => {
  // Not inside the request that was refused: the client may hold its lock.
  setTimeout(() => {
    void supabase.auth
      .getSession()
      .then(({ data }) => (isSession(data.session?.access_token, sessionId) ? supabase.auth.signOut({ scope: 'local' }) : null))
      .catch(() => undefined);
  }, 0);
};

export const supabase = createClient(fallbackUrl, fallbackKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    ...(clockAwareStorage ? { storage: clockAwareStorage } : {}),
  },
  global: {
    fetch: repeatWhenConfirmed(watchSessionEnd(clockCalibratedFetch, leave)),
  },
});

export const BUCKET_NAME = 'corpus-archives';

// Helper to format bytes into readable KB/MB/GB
export function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}
