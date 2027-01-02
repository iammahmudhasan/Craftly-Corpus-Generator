import { authorize, registration, revoke, token } from './oauth.ts';
import { mcp } from './server.ts';
import { json, oauthError, openToAll, resourceDocument, serverDocument } from './site.ts';

const ON_THE_COMPUTER = ['localhost', '127.0.0.1', '[::1]'];
/** What an app learns about this server changes only with a new version of it. */
const KEPT = { 'Cache-Control': 'public, max-age=300' };

const ROUTES: Record<string, { method: string; answer: (req: Request) => Response | Promise<Response> }> = {
  '/.well-known/oauth-protected-resource': { method: 'GET', answer: () => json(resourceDocument(), 200, KEPT) },
  '/.well-known/oauth-protected-resource/mcp': { method: 'GET', answer: () => json(resourceDocument(), 200, KEPT) },
  '/.well-known/oauth-authorization-server': { method: 'GET', answer: () => json(serverDocument(), 200, KEPT) },
  '/oauth/authorize': { method: 'GET', answer: authorize },
  '/oauth/token': { method: 'POST', answer: token },
  '/oauth/register': { method: 'POST', answer: registration },
  '/oauth/revoke': { method: 'POST', answer: revoke },
};

/**
 * A page that came over an open line (http) from somewhere else has no business here. Programs name themselves in their own
 * ways (`vscode-file://`, `null`) and lose nothing by it: nothing here looks at a cookie.
 */
function strangeOrigin(req: Request): boolean {
  const origin = req.headers.get('origin') ?? '';
  return /^http:/i.test(origin) && !(URL.canParse(origin) && ON_THE_COMPUTER.includes(new URL(origin).hostname));
}

async function answer(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (strangeOrigin(req)) return json({ error: 'forbidden_origin' }, 403);
  // Supabase calls this function at /mcp, and /functions/v1/mcp on a server of our own.
  const path = new URL(req.url).pathname.replace(/^(\/functions\/v1)?\/mcp/, '').replace(/\/+$/, '');
  if (path === '') return await mcp(req);
  const route = ROUTES[path];
  if (!route) return json({ error: 'not_found' }, 404);
  if (req.method !== route.method) return json({ error: 'method_not_allowed' }, 405, { Allow: route.method });
  return await route.answer(req);
}

export async function route(req: Request): Promise<Response> {
  try {
    return openToAll(await answer(req));
  } catch (err) {
    console.error('[mcp]', err instanceof Error ? err.message : String(err));
    const res = oauthError('server_error', 'The workspace could not answer. Please try again.', 503);
    res.headers.set('Retry-After', '5');
    return openToAll(res);
  }
}
