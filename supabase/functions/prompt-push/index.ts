import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  buildPromptPayload,
  decideDispatch,
  findChangelogEntry,
  promptHash,
  type DispatchState,
} from './release.ts';
import { sendPushToAll, type VapidConfig } from './push.ts';
import { applyOutcomes, loadSubscriptions, type Admin } from './subscriptions.ts';
import { recordInbox } from './inbox.ts';
import { handleHealth } from './health_handler.ts';
import { handleMeetingNotice } from './meeting_notice.ts';
import { handleCallNotice, handleCallRang } from './call_notice.ts';
import { handleChatNotice } from './chat_notice.ts';
import { handleSignupNotice } from './signup_notice.ts';
import { handleDeviceNotice } from './device_notice.ts';
import { handleReviewReport } from './review_report_handler.ts';
import { withEdgeErrorLog } from '../_shared/edge_errors.ts';
import { sessionAssuranceLevel } from '../_shared/session_aal.ts';

/**
 * prompt-push: Web Push for prompt updates.
 *   GET  ?action=config    public VAPID key for browsers
 *   POST ?action=test      signed-in user: test notification to their own devices
 *   POST ?action=test_user  (x-dispatch-secret, {user_id, label}): the same test, sent from the server at a chosen time
 *   POST ?action=dispatch  pg_cron (x-dispatch-secret): announce a new live prompt once
 *   POST ?action=health    pg_cron (x-dispatch-secret): hourly ops watchdog, alerts admin devices
 *   POST ?action=review_report  pg_cron (x-dispatch-secret): weekly review progress to admin devices
 *   POST ?action=signup_notice  pg_cron (x-dispatch-secret): new sign-ups waiting for approval, to admin devices
 *   POST ?action=chat_notice  database (x-dispatch-secret): new messages of private chats and groups, to the people in them
 *   POST ?action=call_rang&token=  a phone that got the push of a call: it rings
 *   POST ?action=call_notice  database (x-dispatch-secret, {call, kind}): rings, or says that a call was missed
 *   POST ?action=meeting_notice  database (x-dispatch-secret, {meeting, kind, users}): an invitation, or that a meeting begins
 */
const PROMPT_FILE = 'Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md';
const CHANGELOG_FILE = 'prompt-changelog.json';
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
  // Every account gets the prompt update in its inbox, with or without a push device.
  const inbox = await recordInbox(admin, null, { kind: 'prompt_update', title: payload.title, body: payload.body, url: payload.url, tag: payload.tag });
  const outcomes = await sendPushToAll(subs, payload, vapid);
  const counts = await applyOutcomes(admin, subs, outcomes);
  const result = { kind: 'sent', hash: liveHash, has_release_notes: entry !== null, subscribers: subs.length, inbox, ...counts };
  await admin.from('prompt_release_state').update({ ...seenPatch, last_checked_at: nowIso, last_result: result }).eq('id', 'primary');
  return json(result);
}

async function sendTest(admin: Admin, vapid: VapidConfig, req: Request): Promise<Response> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ error: 'Sign in required' }, 401);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user || sessionAssuranceLevel(token) !== 'aal2') return json({ error: 'Sign in required' }, 401);
  return await sendTestTo(admin, vapid, data.user.id);
}

/** `label` (a time, a number) keeps scheduled tests apart on the phone; without it a new test replaces the last. */
async function sendTestTo(admin: Admin, vapid: VapidConfig, userId: string, label = ''): Promise<Response> {
  const subs = await loadSubscriptions(admin, userId);
  if (!subs.length) return json({ error: 'No notification-enabled device for this account' }, 404);
  const outcomes = await sendPushToAll(subs, {
    title: label ? `Craftly test ${label}` : 'Craftly test notification',
    body: 'Notifications are working on this device. Every Craftly alert meant for you will arrive like this.',
    tag: label ? `craftly-test-${label}` : 'craftly-test',
    url: '/',
  }, vapid);
  return json({ devices: subs.length, ...(await applyOutcomes(admin, subs, outcomes)) });
}

Deno.serve(withEdgeErrorLog('prompt-push', async (req: Request) => {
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

  if (action === 'call_rang' && req.method === 'POST') {
    await handleCallRang(admin, new URL(req.url).searchParams.get('token') ?? '');
    return json({ ok: true });
  }

  try {
    if ((action === 'device_notice' || action === 'test_user' || action === 'dispatch' || action === 'health' || action === 'review_report' || action === 'signup_notice' || action === 'chat_notice' || action === 'call_notice' || action === 'meeting_notice') && req.method === 'POST') {
      const secret = req.headers.get('x-dispatch-secret') ?? '';
      const { data: valid } = await admin.rpc('verify_prompt_push_dispatch_secret', { p_secret: secret });
      if (valid !== true) return json({ error: 'Forbidden' }, 403);
      if (action === 'dispatch') return await dispatch(admin, vapid);
      if (action === 'test_user') {
        const body = await req.json().catch(() => ({}));
        if (!/^[0-9a-f-]{36}$/.test(String(body?.user_id ?? ''))) return json({ error: 'user_id is required' }, 400);
        return await sendTestTo(admin, vapid, body.user_id, String(body?.label ?? '').slice(0, 20));
      }
      if (action === 'call_notice') return json(await handleCallNotice(admin, vapid, await req.json().catch(() => ({}))));
      if (action === 'meeting_notice') return json(await handleMeetingNotice(admin, vapid, await req.json().catch(() => ({}))));
      if (action === 'chat_notice') return json(await handleChatNotice(admin, vapid));
      if (action === 'signup_notice') return json(await handleSignupNotice(admin, vapid));
      if (action === 'device_notice') return json(await handleDeviceNotice(admin, vapid));
      return json(action === 'health' ? await handleHealth(admin, vapid) : await handleReviewReport(admin, vapid));
    }
    if (action === 'test' && req.method === 'POST') return await sendTest(admin, vapid, req);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Internal error' }, 500);
  }
  return json({ error: 'Unknown action' }, 404);
}));
