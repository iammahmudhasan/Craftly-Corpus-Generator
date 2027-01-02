import webpush from 'npm:web-push@3.6.7';

export interface VapidConfig {
  subject: string;
  publicKey: string;
  privateKey: string;
}

export interface StoredSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  failure_count: number;
}

export interface PushOutcome {
  id: string;
  ok: boolean;
  status: number;
  /** The push service says this subscription no longer exists. */
  gone: boolean;
  error?: string;
}

const PUSH_TIMEOUT_MS = 10_000;
/** The same list as private.is_push_service (docs/decisions/0077): this server calls the address a browser gave it. */
const PUSH_SERVICE = /^https:\/\/([a-z0-9-]+\.)+(googleapis\.com|google\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)(:443)?\/\S*$/;

export const isPushService = (endpoint: string): boolean => endpoint.length <= 2048 && PUSH_SERVICE.test(endpoint);

/** Encrypts the payload (RFC 8291, aes128gcm), signs VAPID, and posts it to the push service. */
export async function sendPush(sub: StoredSubscription, payload: unknown, vapid: VapidConfig, ttl = 3 * 24 * 60 * 60): Promise<PushOutcome> {
  if (!isPushService(sub.endpoint)) return { id: sub.id, ok: false, status: 0, gone: true, error: 'not_a_push_service' };
  let details: { endpoint: string; method: string; headers: Record<string, string | number>; body: Uint8Array };
  try {
    details = webpush.generateRequestDetails(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      // 'high' reaches a sleeping Android phone at once; with 'normal' FCM holds the message
      // until the phone wakes or Chrome is opened. Kept three days for a phone that is off.
      { vapidDetails: vapid, TTL: ttl, urgency: 'high', contentEncoding: 'aes128gcm' }
    );
  } catch (err) {
    // Malformed keys can never succeed: treat as gone so the row is cleaned up.
    return { id: sub.id, ok: false, status: 0, gone: true, error: err instanceof Error ? err.message : 'encrypt_failed' };
  }
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(details.headers)) headers[k] = String(v);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS);
  try {
    const res = await fetch(details.endpoint, { method: 'POST', headers, body: new Uint8Array(details.body), redirect: 'manual', signal: controller.signal });
    await res.body?.cancel();
    return {
      id: sub.id,
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      gone: res.status === 404 || res.status === 410,
      error: res.ok ? undefined : `push_service_${res.status}`,
    };
  } catch (err) {
    return { id: sub.id, ok: false, status: 0, gone: false, error: err instanceof Error ? err.message : 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}

/** Sends to many subscriptions with bounded concurrency. */
export async function sendPushToAll(
  subs: StoredSubscription[],
  payload: unknown,
  vapid: VapidConfig,
  concurrency = 10
): Promise<PushOutcome[]> {
  const out: PushOutcome[] = [];
  let next = 0;
  const worker = async () => {
    while (next < subs.length) {
      const sub = subs[next++];
      out.push(await sendPush(sub, payload, vapid));
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, subs.length) }, worker));
  return out;
}
