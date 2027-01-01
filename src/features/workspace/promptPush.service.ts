/**
 * Web Push for prompt updates: the browser subscription lives in the service worker, the
 * server copy in public.push_subscriptions (via upsert_push_subscription), and the
 * prompt-push edge function sends notifications even when the site is closed.
 */
import { supabase, supabaseUrl } from '../../lib/supabase';
import { getPromptServiceWorker } from './promptNotify.service';
import { PUSH_SERVICE_REFUSED } from './notifyHelp.model';
import { askServer } from '../../lib/askServer';

const OPT_OUT_KEY = 'craftly.prompt.pushOptOut.v1';
const FUNCTION_PATH = '/functions/v1/prompt-push';

export interface PushConfig {
  enabled: boolean;
  vapidPublicKey: string | null;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window &&
    Boolean(supabaseUrl)
  );
}

function functionUrl(action: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}${FUNCTION_PATH}?action=${action}`;
}

let configPromise: Promise<PushConfig> | null = null;

export function fetchPushConfig(): Promise<PushConfig> {
  configPromise ??= (async () => {
    try {
      const res = await askServer(functionUrl('config'), { cache: 'no-store' });
      if (!res.ok) return { enabled: false, vapidPublicKey: null };
      const body = (await res.json()) as { enabled?: boolean; vapid_public_key?: string | null };
      const key = typeof body.vapid_public_key === 'string' ? body.vapid_public_key : null;
      return { enabled: Boolean(body.enabled && key), vapidPublicKey: key };
    } catch {
      return { enabled: false, vapidPublicKey: null };
    }
  })().then((cfg) => {
    if (!cfg.enabled) configPromise = null; // retry later
    return cfg;
  });
  return configPromise;
}

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function bytesToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  let bin = '';
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sameKey(sub: PushSubscription, vapidKey: Uint8Array): boolean {
  const current = sub.options?.applicationServerKey;
  if (!current) return true; // browsers that do not expose it: trust the existing subscription
  const a = new Uint8Array(current);
  return a.length === vapidKey.length && a.every((v, i) => v === vapidKey[i]);
}

export async function getBrowserSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const reg = await getPromptServiceWorker();
  try {
    return (await reg?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

const DEVICE_KEY = 'craftly.push.device';

/** Names this browser, so the server replaces its earlier registration instead of ringing twice. */
function deviceId(): string | null {
  try {
    const known = window.localStorage.getItem(DEVICE_KEY);
    if (known) return known;
    const id = crypto.randomUUID();
    window.localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return null;
  }
}

async function saveSubscription(sub: PushSubscription): Promise<void> {
  const { error } = await supabase.rpc('upsert_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: bytesToBase64Url(sub.getKey('p256dh')),
    p_auth: bytesToBase64Url(sub.getKey('auth')),
    p_user_agent: navigator.userAgent.slice(0, 300),
    p_device_id: deviceId(),
  });
  if (error) throw new Error(error.message);
}

/** Fired when this device was subscribed, by the switch or by itself, so every copy of the switch agrees. */
export const PUSH_ON_EVENT = 'craftly:push-on';

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The browser did not answer. Reload the page and try again.')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** The browser's own push service sometimes fails the first time, most often right after the permission. */
async function subscribeWithRetry(reg: ServiceWorkerRegistration, key: Uint8Array<ArrayBuffer>): Promise<PushSubscription> {
  const attempt = () => within(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), 20_000);
  try {
    return await attempt();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      return await attempt();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw new Error(PUSH_SERVICE_REFUSED);
      throw err;
    }
  }
}

let subscribing: Promise<boolean> | null = null;

/**
 * Subscribes this device (or refreshes the existing subscription) and stores it for the signed-in user.
 * The switch and the watcher may ask at the same moment; two subscriptions would ring twice.
 */
export function subscribeToPromptPush(): Promise<boolean> {
  subscribing ??= subscribeOnce().finally(() => {
    subscribing = null;
  });
  return subscribing;
}

async function subscribeOnce(): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted') return false;
  const cfg = await fetchPushConfig();
  if (!cfg.enabled || !cfg.vapidPublicKey) return false;
  if (!(await getPromptServiceWorker())) throw new Error('The browser did not start the notification service. Reload the page and try again.');
  // Subscribe needs an active worker; a broken one would keep this waiting for ever.
  const reg = await within(navigator.serviceWorker.ready, 15_000);
  const key = base64UrlToBytes(cfg.vapidPublicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe().catch(() => false);
    sub = null;
  }
  sub ??= await subscribeWithRetry(reg, key);
  await saveSubscription(sub);
  writePushOptOut(false);
  window.dispatchEvent(new Event(PUSH_ON_EVENT));
  return true;
}

export async function unsubscribeFromPromptPush(): Promise<void> {
  writePushOptOut(true);
  const sub = await getBrowserSubscription();
  if (!sub) return;
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe().catch(() => false);
}

/** Sends a test notification to every device of the signed-in user. */
export async function sendPromptPushTest(): Promise<{ ok: boolean; message: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, message: 'Please sign in again.' };
  try {
    const res = await askServer(functionUrl('test'), { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const body = (await res.json().catch(() => ({}))) as { sent?: number; error?: string };
    if (!res.ok) return { ok: false, message: body.error ?? `Could not send the test (${res.status}).` };
    return { ok: (body.sent ?? 0) > 0, message: `Test notification sent to ${body.sent ?? 0} device${body.sent === 1 ? '' : 's'}.` };
  } catch {
    return { ok: false, message: 'Network error. Please try again.' };
  }
}

export function readPushOptOut(): boolean {
  try {
    return window.localStorage.getItem(OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

function writePushOptOut(value: boolean): void {
  try {
    if (value) window.localStorage.setItem(OPT_OUT_KEY, '1');
    else window.localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    // Storage unavailable: the choice just is not remembered.
  }
}

/** One test per device: once a test reached this device, the card stops offering it. */
const TEST_DONE_KEY = 'craftly.promptPush.testDone';

export function readPushTestDone(): boolean {
  try {
    return window.localStorage.getItem(TEST_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writePushTestDone(): void {
  try {
    window.localStorage.setItem(TEST_DONE_KEY, '1');
  } catch {
    // Storage unavailable: the test is offered again next time.
  }
}
