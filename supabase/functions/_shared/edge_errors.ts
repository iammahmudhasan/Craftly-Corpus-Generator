/**
 * Records every 5xx response of an edge function in public.edge_error_events,
 * so the hourly ops watchdog sees server errors that never reach a cron call.
 * Recording never changes the response and never throws; an uncaught error is
 * recorded and rethrown, so the platform answers exactly as before.
 */
type Handler = (req: Request) => Promise<Response> | Response;

const RECORD_TIMEOUT_MS = 3000;

function clip(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  return value.trim().slice(0, max);
}

/** The code and message of a JSON error body, if it has them. */
export function errorFields(bodyText: string): { code: string | null; message: string | null } {
  try {
    const body = JSON.parse(bodyText);
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      return { code: clip(body.code, 80), message: clip(body.error ?? body.message, 300) };
    }
  } catch {
    // not JSON
  }
  return { code: null, message: clip(bodyText, 300) };
}

export interface EdgeErrorEvent {
  fn: string;
  action: string | null;
  method: string;
  status: number;
  code: string | null;
  message: string | null;
}

export function edgeErrorEvent(fn: string, req: Request, status: number, bodyText: string): EdgeErrorEvent {
  const action = clip(new URL(req.url).searchParams.get('action'), 80);
  return { fn, action, method: req.method, status, ...errorFields(bodyText) };
}

export async function recordEdgeError(event: EdgeErrorEvent): Promise<void> {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return;
  try {
    await fetch(`${url}/rest/v1/edge_error_events`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(RECORD_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('[edge_errors] could not record a 5xx:', err instanceof Error ? err.message : err);
  }
}

export function withEdgeErrorLog(fn: string, handler: Handler, record: (e: EdgeErrorEvent) => Promise<void> = recordEdgeError): Handler {
  return async (req: Request): Promise<Response> => {
    let res: Response;
    try {
      res = await handler(req);
    } catch (err) {
      await record(edgeErrorEvent(fn, req, 500, err instanceof Error ? err.message : String(err)));
      throw err;
    }
    if (res.status >= 500) {
      const text = await res.clone().text().catch(() => '');
      await record(edgeErrorEvent(fn, req, res.status, text));
    }
    return res;
  };
}
