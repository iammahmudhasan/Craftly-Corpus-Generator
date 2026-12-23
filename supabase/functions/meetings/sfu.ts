/** The part of Cloudflare's Realtime SFU API that meetings use. It passes frames on that it cannot open. */
export interface Description {
  type: string;
  sdp: string;
}
export interface TrackAnswer {
  mid?: string;
  trackName?: string;
  sessionId?: string;
  errorCode?: string;
  errorDescription?: string;
}
interface Answer {
  sessionId?: string;
  sessionDescription?: Description;
  requiresImmediateRenegotiation?: boolean;
  tracks?: TrackAnswer[];
  errorCode?: string;
  errorDescription?: string;
}

export class SfuError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function sfu(method: 'POST' | 'PUT', path: string, body?: unknown): Promise<Answer> {
  const id = (Deno.env.get('CF_SFU_APP_ID') ?? '').trim();
  const token = (Deno.env.get('CF_SFU_APP_TOKEN') ?? '').trim();
  if (!id || !token) throw new SfuError('Meetings are not set up on the server', 503);
  // Tests put another server here.
  const base = Deno.env.get('CF_SFU_BASE') ?? 'https://rtc.live.cloudflare.com/v1';
  const res = await fetch(`${base}/apps/${id}/sessions/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  }).catch((err: unknown) => {
    // It waits for a page that cannot be reached, for example behind a closed network.
    if (err instanceof Error && err.name === 'TimeoutError') throw new SfuError('The media server waited too long for this page', 409);
    throw err;
  });
  const answer = (await res.json().catch(() => ({}))) as Answer;
  // 409: the page has to begin this connection anew. That is no fault of the server.
  if (!res.ok || answer.errorCode) throw new SfuError(`${answer.errorCode ?? `HTTP ${res.status}`}: ${answer.errorDescription ?? 'the media server refused'}`, res.status >= 500 ? 502 : 409);
  return answer;
}
