import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  buildPromptPayload,
  decideDispatch,
  findChangelogEntry,
  promptHash,
  type DispatchState,
} from './release.ts';
import { sendPushToAll, type StoredSubscription, type VapidConfig } from './push.ts';

/**
 * prompt-push: Web Push for prompt updates.
 *   GET  ?action=config    public VAPID key for browsers
 *   POST ?action=test      signed-in user: test notification to their own devices
 *   POST ?action=dispatch  pg_cron (x-dispatch-secret): announce a new live prompt once
 */
const PROMPT_FILE = 'Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md';
const CHANGELOG_FILE = 'prompt-changelog.json';
const MAX_FAILURES = 5;
const FETCH_TIMEOUT_MS = 10_000;

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function vapidConfig(): VapidConfig | null {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')?.trim();
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')?.trim();
  const subject = Deno.env.get('VAPID_SUBJECT')?.trim();
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

async function fetchText(url: string): Promise<{ ok: boolean; status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store', signal: controller.signal });
    return { ok: res.ok, status: res.status, text: res.ok ? await res.text() : '' };
  } catch {
    return { ok: false, status: 0, text: '' };
  } finally {
    clearTimeout(timer);
  }
}

// deno-lint-ignore no-explicit-any
type Admin = any;

async function loadSubscriptions(admin: Admin, userId?: string): Promise<StoredSubscription[]> {
  const out: StoredSubscription[] = [];
  for (let from = 0; ; from += 1000) {
    let q = admin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth, failure_count')
      .contains('topics', ['prompt_updates'])
      .order('created_at', { ascending: true })
      .range(from, from + 999);
    if (userId) q = q.eq('user_id', userId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as StoredSubscription[]));
    if (!data || data.length < 1000) return out;
  }
}

/** Records push results: clears dead endpoints, counts failures, marks successes. */
async function applyOutcomes(
  admin: Admin,
  subs: StoredSubscription[],
  outcomes: Awaited<ReturnType<typeof sendPushToAll>>
): Promise<{ sent: number; removed: number; failed: number }> {
  const byId = new Map(subs.map((s) => [s.id, s]));
  const okIds: string[] = [];
  const removeIds: string[] = [];
  let failed = 0;
  for (const o of outcomes) {
    if (o.ok) {
      okIds.push(o.id);
      continue;
    }
    const nextFailures = (byId.get(o.id)?.failure_count ?? 0) + 1;
    if (o.gone || nextFailures >= MAX_FAILURES) {
      removeIds.push(o.id);
    } else {
      failed += 1;
      await admin
        .from('push_subscriptions')
        .update({ failure_count: nextFailures, last_error: (o.error ?? 'unknown').slice(0, 200), updated_at: new Date().toISOString() })
        .eq('id', o.id);
    }
  }
  if (okIds.length) {
    await admin
      .from('push_subscriptions')
      .update({ failure_count: 0, last_error: null, last_success_at: new Date().toISOString() })
      .in('id', okIds);
  }
  if (removeIds.length) await admin.from('push_subscriptions').delete().in('id', removeIds);
  return { sent: okIds.length, removed: removeIds.length, failed };
}

async function dispatch(admin: Admin, vapid: VapidConfig): Promise<Response> {
  const siteUrl = (Deno.env.get('PROMPT_SITE_URL') ?? '').trim().replace(/\/+$/, '');
  if (!/^https:\/\//.test(siteUrl)) return json({ error: 'PROMPT_SITE_URL is not configured' }, 500);
  const nowIso = new Date().toISOString();

  const prompt = await fetchText(`${siteUrl}/${PROMPT_FILE}`);
  if (!prompt.ok || !prompt.text.trim()) {
    const result = { kind: 'error', error: `prompt_fetch_failed_${prompt.status}` };
    await admin.from('prompt_release_state').update({ last_checked_at: nowIso, last_result: result }).eq('id', 'primary');
    return json(result, 502);
  }
  const liveHash = await promptHash(prompt.text);
  const changelog = await fetchText(`${siteUrl}/${CHANGELOG_FILE}`);
  let entry = null;
  if (changelog.ok) {
    try {
      entry = findChangelogEntry(JSON.parse(changelog.text), liveHash);
    } catch {
      entry = null;
    }
  }

  const { data: stateRow, error: stateErr } = await admin
    .from('prompt_release_state')
    .select('last_seen_hash, last_seen_at, last_notified_hash')
    .eq('id', 'primary')
    .maybeSingle();
  if (stateErr) return json({ error: stateErr.message }, 500);
  const state: DispatchState = stateRow ?? { last_seen_hash: null, last_seen_at: null, last_notified_hash: null };
  const decision = decideDispatch(state, liveHash, entry !== null, Date.now());
  const seenPatch = liveHash !== state.last_seen_hash ? { last_seen_hash: liveHash, last_seen_at: nowIso } : {};

  if (decision.kind === 'baseline') {
    const result = { kind: 'baseline', hash: liveHash };
    await admin
      .from('prompt_release_state')
      .update({ last_notified_hash: liveHash, last_notified_at: nowIso, last_seen_hash: liveHash, last_seen_at: nowIso, last_checked_at: nowIso, last_result: result })
      .eq('id', 'primary');
    return json(result);
  }
  if (decision.kind !== 'send') {
    const result = { ...decision, hash: liveHash, has_release_notes: entry !== null };
    await admin.from('prompt_release_state').update({ ...seenPatch, last_checked_at: nowIso, last_result: result }).eq('id', 'primary');
    return json(result);
  }

  const { data: claimed, error: claimErr } = await admin.rpc('claim_prompt_release_notification', { p_hash: liveHash });
  if (claimErr) return json({ error: claimErr.message }, 500);
  if (claimed !== true) return json({ kind: 'idle', hash: liveHash, reason: 'already_claimed' });

  const subs = await loadSubscriptions(admin);
  const payload = buildPromptPayload(liveHash, entry);
  const outcomes = await sendPushToAll(subs, payload, vapid);
  const counts = await applyOutcomes(admin, subs, outcomes);
  const result = { kind: 'sent', hash: liveHash, has_release_notes: entry !== null, subscribers: subs.length, ...counts };
  await admin.from('prompt_release_state').update({ ...seenPatch, last_checked_at: nowIso, last_result: result }).eq('id', 'primary');
  return json(result);
}

async function sendTest(admin: Admin, vapid: VapidConfig, req: Request): Promise<Response> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ error: 'Sign in required' }, 401);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return json({ error: 'Sign in required' }, 401);
  const subs = await loadSubscriptions(admin, data.user.id);
  if (!subs.length) return json({ error: 'No notification-enabled device for this account' }, 404);
  const outcomes = await sendPushToAll(subs, {
    title: 'Craftly test notification',
    body: 'Notifications are working. You will be alerted like this when a new prompt is released.',
    tag: 'craftly-test',
    url: '/',
  }, vapid);
  return json({ devices: subs.length, ...(await applyOutcomes(admin, subs, outcomes)) });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const action = new URL(req.url).searchParams.get('action') ?? '';
  const vapid = vapidConfig();

  if (action === 'config' && req.method === 'GET') {
    return json({ enabled: vapid !== null, vapid_public_key: vapid?.publicKey ?? null });
  }
  if (!vapid) return json({ error: 'Push is not configured (VAPID keys missing)' }, 503);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    if (action === 'dispatch' && req.method === 'POST') {
      const secret = req.headers.get('x-dispatch-secret') ?? '';
      const { data: valid } = await admin.rpc('verify_prompt_push_dispatch_secret', { p_secret: secret });
      if (valid !== true) return json({ error: 'Forbidden' }, 403);
      return await dispatch(admin, vapid);
    }
    if (action === 'test' && req.method === 'POST') return await sendTest(admin, vapid, req);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Internal error' }, 500);
  }
  return json({ error: 'Unknown action' }, 404);
});
