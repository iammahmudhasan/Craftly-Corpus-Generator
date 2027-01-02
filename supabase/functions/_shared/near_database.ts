// A function runs close to whoever calls it, but each of its steps asks the database. From the
// United States to the database in Sydney one step takes most of a second and an API upload has a
// dozen, so the request goes there once instead of every step (docs/decisions/0068).

import { passAddressOn } from './client_address.ts';

/** The region of the database. Only Supabase sets SB_REGION, so on our own servers nothing is passed on. An empty value turns it off. */
const DATABASE_REGION = Deno.env.get('CRAFTLY_DATABASE_REGION') ?? 'ap-southeast-2';
const PASSED_ON = 'x-craftly-passed-on';
/** A larger body is handled where it arrived: it would have to be held in memory twice. */
const MAX_BODY_BYTES = 10 * 1024 * 1024;

/** What the functions read. The gateway's own headers (cf-*, x-forwarded-*) must not be sent to it again. */
const FORWARDED = [
  'authorization', 'apikey', 'content-type', 'accept', 'user-agent', 'origin', 'x-client-info', 'x-original-filename',
  'x-dataset-name', 'x-model-version', 'x-allow-match-ids', 'x-quality-notes', 'x-recovery-secret', 'x-dispatch-secret',
  'mcp-protocol-version', 'mcp-method', 'mcp-name', 'mcp-session-id', 'last-event-id',
];

type Handler = (req: Request) => Response | Promise<Response>;

/** True when the request should be handled near the database and has not been passed on before. */
export function shouldPassOn(req: Request, region: string | undefined): boolean {
  if (!DATABASE_REGION || !region || region === DATABASE_REGION || req.method === 'OPTIONS' || req.headers.has(PASSED_ON)) return false;
  const size = req.headers.get('content-length');
  return !req.body || (size !== null && Number(size) <= MAX_BODY_BYTES);
}

export function nearDatabase(name: string, handler: Handler, call: typeof fetch = fetch): Handler {
  return async (req) => {
    const base = Deno.env.get('SUPABASE_URL');
    if (!base || !shouldPassOn(req, Deno.env.get('SB_REGION'))) return await handler(req);
    const { pathname, search } = new URL(req.url);
    // What comes after the name of the function: most have nothing there.
    const at = pathname.indexOf(`/${name}/`);
    const below = at < 0 ? '' : pathname.slice(at + name.length + 1);
    const headers = new Headers({ 'x-region': DATABASE_REGION, [PASSED_ON]: '1' });
    for (const h of FORWARDED) {
      const value = req.headers.get(h);
      if (value !== null) headers.set(h, value);
    }
    await passAddressOn(req.headers, headers);
    try {
      const res = await call(`${base}/functions/v1/${name}${below}${search}`, {
        method: req.method,
        headers,
        body: req.body ? await req.arrayBuffer() : undefined,
        redirect: 'manual',
      });
      const back = new Headers(res.headers);
      // fetch has unpacked the body already.
      for (const h of ['content-encoding', 'content-length', 'transfer-encoding']) back.delete(h);
      return new Response(res.body, { status: res.status, headers: back });
    } catch (err) {
      // It may have been done there, so it is not done a second time here; an upload can safely be sent again.
      console.warn(`[${name}] not passed on:`, err instanceof Error ? err.message : String(err));
      return new Response(JSON.stringify({ code: 'region_unreachable', error: 'The server was not reachable. Please try again.', retryable: true, retry_after_seconds: 5 }), {
        status: 503,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Retry-After': '5' },
      });
    }
  };
}
