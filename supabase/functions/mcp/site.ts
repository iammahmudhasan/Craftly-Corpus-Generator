/**
 * The addresses an app sees (docs/decisions/0086). They are addresses of the website, which passes them on to this
 * function (vercel.json), so they stay the same wherever the function runs.
 */
export const SITE = (Deno.env.get('CRAFTLY_SITE_URL') ?? 'https://workspace.craftlyrobot.com').replace(/\/+$/, '');
export const MCP_URL = `${SITE}/mcp`;
export const RESOURCE_DOCUMENT = `${SITE}/.well-known/oauth-protected-resource/mcp`;
export const SCOPES = ['workspace:read', 'workspace:write', 'team:manage'];

const OPEN_TO_ALL = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, accept, last-event-id, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'www-authenticate, mcp-session-id, mcp-protocol-version',
  'Access-Control-Max-Age': '86400',
};

/** Nothing here looks at a cookie, so a page of any website may ask: without a token it gets nothing. */
export function openToAll(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [name, value] of Object.entries(OPEN_TO_ALL)) headers.set(name, value);
  return new Response(res.body, { status: res.status, headers });
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });

/** An error as OAuth writes it (RFC 6749, 5.2). */
export const oauthError = (error: string, error_description: string, status = 400) => json({ error, error_description }, status);

/** What an app reads before it asks for anything (RFC 9728 and RFC 8414). */
export const resourceDocument = () => ({
  resource: MCP_URL,
  authorization_servers: [SITE],
  scopes_supported: SCOPES,
  bearer_methods_supported: ['header'],
  resource_name: 'Craftly Workspace',
});

export const serverDocument = () => ({
  issuer: SITE,
  authorization_endpoint: `${SITE}/oauth/authorize`,
  token_endpoint: `${SITE}/oauth/token`,
  registration_endpoint: `${SITE}/oauth/register`,
  revocation_endpoint: `${SITE}/oauth/revoke`,
  scopes_supported: SCOPES,
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  token_endpoint_auth_methods_supported: ['none'],
  revocation_endpoint_auth_methods_supported: ['none'],
  code_challenge_methods_supported: ['S256'],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});
