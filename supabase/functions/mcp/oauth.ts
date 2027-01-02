import { learn, register } from './clients.ts';
import { ask, base64url, hashOf, newSecret, sha256 } from './database.ts';
import { json, MCP_URL, oauthError, SITE } from './site.ts';

const MAX_BODY = 20_000;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

interface Given {
  scope: string;
  expires_in: number;
}

/** null when it is too long to be one of ours. */
async function bodyOf(req: Request): Promise<string | null> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return null;
  const text = await req.text();
  return text.length > MAX_BODY ? null : text;
}

/** One value for each name; twice the same name is not a request (RFC 6749, 3.2). */
async function formOf(req: Request): Promise<Record<string, string> | null> {
  const text = await bodyOf(req);
  if (text === null || !(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/x-www-form-urlencoded')) return null;
  const all = [...new URLSearchParams(text)];
  const form = Object.fromEntries(all);
  return Object.keys(form).length === all.length && !text.includes('%00') && !text.includes('\0') ? form : null;
}

/** Some programs write their id in a header, with a password we never gave them (RFC 6749, 2.3.1). Only the id counts. */
function idInHeader(req: Request): string {
  const said = /^Basic ([A-Za-z0-9+/=]{1,1000})$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  try {
    const id = decodeURIComponent(atob(said ?? '').split(':')[0]);
    return /^[!-~]{1,300}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

/** The app is meant to ask for this workspace and no other server (RFC 8707). */
const isOurs = (resource: string | undefined) => resource === undefined || [MCP_URL, SITE].includes(resource.replace(/\/+$/, ''));

/** The member decides on a page of the website, which asks the database everything again. */
export async function authorize(req: Request): Promise<Response> {
  const { search, searchParams } = new URL(req.url);
  await learn(searchParams.get('client_id') ?? '');
  return new Response(null, { status: 302, headers: { Location: `${SITE}/connect${search}`, 'Cache-Control': 'no-store' } });
}

export async function token(req: Request): Promise<Response> {
  const form = await formOf(req);
  if (!form) return oauthError('invalid_request', 'Send the fields as application/x-www-form-urlencoded, each once.');
  const client = form.client_id || idInHeader(req);
  if (!client) return oauthError('invalid_request', 'client_id is missing.');
  if (!isOurs(form.resource)) return oauthError('invalid_target', `This server gives tokens for ${MCP_URL} only.`);
  const access = newSecret('cwa_');
  const refresh = newSecret('cwf_');
  const fresh = { p_client: client, p_access: await hashOf(access), p_refresh: await hashOf(refresh) };
  let given: Given | null;
  if (form.grant_type === 'authorization_code') {
    if (!form.code || !form.redirect_uri || !VERIFIER.test(form.code_verifier ?? '')) return oauthError('invalid_request', 'code, redirect_uri and code_verifier are needed.');
    given = await ask<Given | null>('app_take_code', {
      ...fresh, p_code: await hashOf(form.code), p_redirect: form.redirect_uri, p_challenge: base64url(await sha256(form.code_verifier)),
    });
  } else if (form.grant_type === 'refresh_token') {
    if (!form.refresh_token) return oauthError('invalid_request', 'refresh_token is missing.');
    given = await ask<Given | null>('app_renew', { ...fresh, p_token: await hashOf(form.refresh_token) });
  } else {
    return oauthError('unsupported_grant_type', 'authorization_code or refresh_token.');
  }
  if (!given) return oauthError('invalid_grant', 'The connection has ended or the code was used. Connect the workspace again.');
  return json({ access_token: access, token_type: 'Bearer', expires_in: given.expires_in, refresh_token: refresh, scope: given.scope }, 200, { Pragma: 'no-cache' });
}

export async function registration(req: Request): Promise<Response> {
  let said: unknown;
  try {
    said = JSON.parse((await bodyOf(req)) ?? '');
  } catch {
    return oauthError('invalid_client_metadata', 'Send the description of the program as JSON.');
  }
  const made = await register(said);
  if (!made) return oauthError('invalid_redirect_uri', 'Send redirect_uris with at least one address that starts with https, or that leads back to a program on the own device.');
  return json({
    client_id: made.client_id, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: made.name, redirect_uris: made.asked,
    token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
  }, 201);
}

/** An unknown token is answered like a known one (RFC 7009, 2.2). */
export async function revoke(req: Request): Promise<Response> {
  const form = await formOf(req);
  if (!form?.token) return oauthError('invalid_request', 'token is missing.');
  await ask('app_let_go', { p_token: await hashOf(form.token) });
  return json({});
}
