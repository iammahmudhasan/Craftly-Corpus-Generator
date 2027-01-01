import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { withEdgeErrorLog } from '../_shared/edge_errors.ts';
import { nearDatabase } from '../_shared/near_database.ts';
import { r2Configured, r2Delete, r2SignedPut, r2SignedUrl } from '../_shared/r2_store.ts';

/**
 * chat-files: links for the locked files of a chat (docs/decisions/0037). The database decides, asked with
 * the caller's own session; files go straight between the browser and R2, and stay locked all the way.
 *   POST ?action=upload  {unit_key, sizes}  one upload link for each file
 *   POST ?action=open    {ids}              download links for the files the caller may see
 *   POST ?action=sweep   pg_cron (x-dispatch-secret): deletes from R2 what left the chats
 *   POST ?action=check   (x-dispatch-secret): stores, reads and deletes a small object through such links
 */
const UPLOAD_SECONDS = 900;
const OPEN_SECONDS = 900;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const objectKey = (id: string) => `chat/${id}`;

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

// deno-lint-ignore no-explicit-any
type Client = any;
const url = () => Deno.env.get('SUPABASE_URL')!;
const quiet = { auth: { persistSession: false, autoRefreshToken: false } };

/** Refusals of the database become answers a person can read; anything else is a fault. */
function refused(error: { code?: string; message: string }): Response {
  const status = error.code === '42501' || error.code === 'PGRST301' || error.code === 'PGRST303' ? 403 : error.code === '22023' ? 400 : error.code === '54000' ? 429 : 500;
  return json({ error: error.message }, status);
}

async function upload(asCaller: Client, body: Record<string, unknown>): Promise<Response> {
  const sizes = Array.isArray(body.sizes) ? body.sizes.map(Number) : [];
  if (typeof body.unit_key !== 'string' || !sizes.length || sizes.some((s) => !Number.isSafeInteger(s))) return json({ error: 'unit_key and sizes are required' }, 400);
  const { data, error } = await asCaller.rpc('start_chat_files', { p_unit_key: body.unit_key, p_sizes: sizes });
  if (error) return refused(error);
  const ids = data as string[];
  return json({ files: await Promise.all(ids.map(async (id, i) => ({ id, url: await r2SignedPut(objectKey(id), sizes[i], UPLOAD_SECONDS) }))) });
}

async function open(asCaller: Client, body: Record<string, unknown>): Promise<Response> {
  const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string' && UUID.test(id)).slice(0, 50) : [];
  if (!ids.length) return json({ error: 'ids are required' }, 400);
  const { data, error } = await asCaller.rpc('open_chat_files', { p_ids: ids });
  if (error) return refused(error);
  return json({ files: await Promise.all((data as string[]).map(async (id) => ({ id, url: await r2SignedUrl(objectKey(id), OPEN_SECONDS) }))) });
}

async function sweep(admin: Client): Promise<Response> {
  const { data, error } = await admin.rpc('claim_chat_file_trash');
  if (error) return refused(error);
  const ids = (data ?? []) as string[];
  const gone: string[] = [];
  for (let i = 0; i < ids.length; i += 20) {
    await Promise.all(ids.slice(i, i + 20).map(async (id) => ((await r2Delete(objectKey(id)).catch(() => false)) ? gone.push(id) : 0)));
  }
  if (gone.length) await admin.rpc('chat_files_deleted', { p_ids: gone });
  return json({ deleted: gone.length, left: ids.length - gone.length });
}

const CHECK_LIMIT_MS = 20_000;
async function check(): Promise<Response> {
  const key = `chat/check-${crypto.randomUUID()}`;
  const bytes = crypto.getRandomValues(new Uint8Array(1024));
  const put = await fetch(await r2SignedPut(key, bytes.length, 60), { method: 'PUT', body: bytes, signal: AbortSignal.timeout(CHECK_LIMIT_MS) });
  await put.body?.cancel();
  const wrong = await fetch(await r2SignedPut(`${key}-wrong`, 10, 60), { method: 'PUT', body: bytes, signal: AbortSignal.timeout(CHECK_LIMIT_MS) });
  await wrong.body?.cancel();
  const got = await fetch(await r2SignedUrl(key, 60), { signal: AbortSignal.timeout(CHECK_LIMIT_MS) });
  const same = new Uint8Array(await got.arrayBuffer()).every((b, i) => b === bytes[i]);
  await Promise.all([r2Delete(key), r2Delete(`${key}-wrong`)]);
  return json({ put: put.status, wrong_size: wrong.status, get: got.status, same, ok: put.ok && !wrong.ok && got.ok && same });
}

Deno.serve(nearDatabase('chat-files', withEdgeErrorLog('chat-files', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const action = new URL(req.url).searchParams.get('action') ?? '';
  try {
    if (!r2Configured()) return json({ error: 'Files are not set up here' }, 503);
    if (action === 'sweep' || action === 'check') {
      const admin = createClient(url(), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, quiet);
      const { data: valid } = await admin.rpc('verify_prompt_push_dispatch_secret', { p_secret: req.headers.get('x-dispatch-secret') ?? '' });
      if (valid !== true) return json({ error: 'Forbidden' }, 403);
      return action === 'sweep' ? await sweep(admin) : await check();
    }
    const authorization = req.headers.get('authorization') ?? '';
    if (!/^Bearer .+/i.test(authorization)) return json({ error: 'Sign in required' }, 401);
    const asCaller = createClient(url(), Deno.env.get('SUPABASE_ANON_KEY')!, { ...quiet, global: { headers: { Authorization: authorization } } });
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (action === 'upload') return await upload(asCaller, body);
    if (action === 'open') return await open(asCaller, body);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Internal error' }, 500);
  }
  return json({ error: 'Unknown action' }, 404);
})));
