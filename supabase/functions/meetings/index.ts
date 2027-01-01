import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { withEdgeErrorLog } from '../_shared/edge_errors.ts';
import { nearDatabase } from '../_shared/near_database.ts';
import { relay, STUN } from '../_shared/relay.ts';
import { sfu, SfuError } from './sfu.ts';

/**
 * meetings: connects a page in a meeting with Cloudflare's media server (docs/decisions/0041). Every request names the
 * meeting and the page; the database says whether it is in and what it may take. Session ids never leave the server.
 *   POST ?action=ice      addresses to connect with
 *   POST ?action=publish  {kind: mic|cam|screen, sdp, tracks: [{mid, sound}]}  a new connection that sends
 *   POST ?action=receive  a new connection that receives
 *   POST ?action=pull     {tracks: [{device, kind, rid}]}  take what others send; answers with an offer
 *   POST ?action=answer   {sdp}  the page's answer to that offer
 *   POST ?action=layers   {tracks: [{mid, rid}]}  another size of a picture
 *   POST ?action=drop     {mids}  no longer take these
 */
const headers: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

const UUID = /^[0-9a-f-]{36}$/;
const MID = /^[A-Za-z0-9_-]{1,16}$/;
const RID = /^[abc]$/;
const MAX_TRACKS = 64;
const AUTH = { auth: { persistSession: false, autoRefreshToken: false } };

/** `sound` is what goes with a screen. */
type Kind = 'mic' | 'cam' | 'screen' | 'sound';
interface Allowed {
  user: string;
  recv: string | null;
  may_share: boolean;
  people: Record<string, { mic: string | null; cam: string | null; screen: string | null }>;
}
// deno-lint-ignore no-explicit-any
type Body = any;

const simulcast = (rid: unknown) => ({ preferredRid: RID.test(String(rid)) ? String(rid) : 'c', priorityOrdering: 'asciibetical', ridNotAvailable: 'asciibetical' });
const listOf = (value: unknown): Body[] => (Array.isArray(value) ? value.slice(0, MAX_TRACKS) : []);
const sdpOf = (value: unknown): string => {
  if (typeof value !== 'string' || value.length > 400_000 || !value.startsWith('v=0')) throw new SfuError('sdp is required', 400);
  return value;
};

async function publish(admin: Body, allowed: Allowed, body: Body) {
  const kind = String(body.kind);
  if (!['mic', 'cam', 'screen'].includes(kind)) throw new SfuError('Unknown kind', 400);
  if (kind === 'screen' && !allowed.may_share) throw new SfuError('Only hosts share their screen in this meeting', 403);
  const tracks = listOf(body.tracks).slice(0, 2).filter((t) => MID.test(String(t?.mid)));
  const sdp = sdpOf(body.sdp);
  const { sessionId } = await sfu('POST', 'new');
  const answer = await sfu('POST', `${sessionId}/tracks/new`, {
    sessionDescription: { type: 'offer', sdp },
    tracks: tracks.map((t) => ({ location: 'local', mid: t.mid, trackName: kind === 'screen' && t.sound ? 'sound' : kind })),
  });
  const bad = answer.tracks?.find((t) => t.errorCode);
  if (bad || !answer.sessionDescription) throw new SfuError(bad?.errorDescription ?? 'The media server gave no answer', 409);
  const { data, error } = await admin.rpc('set_meeting_media', { p_meeting: body.meeting, p_user: allowed.user, p_device: body.device, p_kind: kind, p_session: sessionId, p_sound: kind === 'screen' && tracks.some((t) => t.sound) });
  if (error) throw new Error(error.message);
  if (data === null) throw new SfuError('You are not in this meeting', 403);
  return { sdp: answer.sessionDescription.sdp, v: data };
}

async function pull(allowed: Allowed, body: Body) {
  if (!allowed.recv) throw new SfuError('Connect first', 409);
  const wanted: { device: string; kind: Kind; session: string; rid: unknown }[] = [];
  for (const t of listOf(body.tracks)) {
    // Only what somebody in this meeting sends now.
    const from = allowed.people[String(t?.device)];
    const session = t?.kind === 'sound' ? from?.screen : from?.[t?.kind as 'mic' | 'cam' | 'screen'];
    if (session) wanted.push({ device: t.device, kind: t.kind, session, rid: t.rid });
  }
  if (!wanted.length) return { tracks: [] };
  const answer = await sfu('POST', `${allowed.recv}/tracks/new`, {
    tracks: wanted.map((w) => ({ location: 'remote', sessionId: w.session, trackName: w.kind, ...(w.kind === 'cam' ? { simulcast: simulcast(w.rid) } : {}) })),
  });
  // Answers come in the order of the questions, but the names decide.
  const tracks = wanted.map((w, i) => {
    const same = (t?: { sessionId?: string; trackName?: string }) => t?.sessionId === w.session && t?.trackName === w.kind;
    const found = same(answer.tracks?.[i]) ? answer.tracks?.[i] : answer.tracks?.find(same);
    return { device: w.device, kind: w.kind, mid: found?.errorCode ? null : (found?.mid ?? null) };
  });
  return { tracks, offer: answer.requiresImmediateRenegotiation ? answer.sessionDescription?.sdp : null };
}

Deno.serve(nearDatabase('meetings', withEdgeErrorLog('meetings', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return json({ error: 'Unknown action' }, 404);
  const authorization = req.headers.get('authorization') ?? '';
  if (!/^Bearer .+/i.test(authorization)) return json({ error: 'Sign in required' }, 401);
  const body = await req.json().catch(() => null);
  if (!UUID.test(String(body?.meeting)) || !UUID.test(String(body?.device))) return json({ error: 'meeting and device are required' }, 400);
  const url = Deno.env.get('SUPABASE_URL')!;
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { ...AUTH, global: { headers: { Authorization: authorization } } });
  const { data, error } = await asCaller.rpc('meeting_media', { p_meeting: body.meeting, p_device: body.device });
  if (error || !data) return json({ error: 'You are not in this meeting' }, 403);
  const allowed = data as Allowed;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, AUTH);
  try {
    switch (new URL(req.url).searchParams.get('action')) {
      case 'ice': {
        const servers = await relay().catch((err) => {
          console.error('TURN:', err instanceof Error ? err.message : err);
          return null;
        });
        return json({ servers: servers ?? [STUN] });
      }
      case 'publish':
        return json(await publish(admin, allowed, body));
      case 'receive': {
        const { sessionId } = await sfu('POST', 'new');
        const { error: failed } = await admin.rpc('set_meeting_media', { p_meeting: body.meeting, p_user: allowed.user, p_device: body.device, p_kind: 'recv', p_session: sessionId });
        if (failed) throw new Error(failed.message);
        return json({ ok: true });
      }
      case 'pull':
        return json(await pull(allowed, body));
      case 'answer':
        if (!allowed.recv) throw new SfuError('Connect first', 409);
        await sfu('PUT', `${allowed.recv}/renegotiate`, { sessionDescription: { type: 'answer', sdp: sdpOf(body.sdp) } });
        return json({ ok: true });
      case 'layers': {
        const tracks = listOf(body.tracks).filter((t) => MID.test(String(t?.mid)));
        if (allowed.recv && tracks.length) await sfu('PUT', `${allowed.recv}/tracks/update`, { tracks: tracks.map((t) => ({ mid: t.mid, simulcast: simulcast(t.rid) })) });
        return json({ ok: true });
      }
      case 'drop': {
        const mids = listOf(body.mids).map(String).filter((m) => MID.test(m));
        if (allowed.recv && mids.length) await sfu('PUT', `${allowed.recv}/tracks/close`, { tracks: mids.map((mid) => ({ mid })), force: true });
        return json({ ok: true });
      }
      default:
        return json({ error: 'Unknown action' }, 404);
    }
  } catch (err) {
    if (err instanceof SfuError) return json({ error: err.message }, err.status);
    throw err;
  }
})));
