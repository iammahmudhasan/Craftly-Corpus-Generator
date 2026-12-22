import { createClient } from '@supabase/supabase-js';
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

const clockAwareStorage = browserStorage
  ? createClockAwareAuthStorage(browserStorage, () => cachedClockOffsetSec)
  : undefined;

const baseFetch: typeof fetch = (...args) => globalThis.fetch(...args);

const clockCalibratedFetch = createClockCalibratedFetch(baseFetch, (offsetSec) => {
  cachedClockOffsetSec = offsetSec;
  writeStoredClockOffsetSec(browserStorage, offsetSec);
});

export const supabase = createClient(fallbackUrl, fallbackKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    ...(clockAwareStorage ? { storage: clockAwareStorage } : {}),
  },
  global: {
    fetch: clockCalibratedFetch,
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
