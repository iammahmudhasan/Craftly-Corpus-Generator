import { ask, hex, sha256 } from './database.ts';

/**
 * Which programs may ask a member (docs/decisions/0086). One says who it is with the address of a document, or
 * registers itself (RFC 7591). Both only name themselves; what counts is where the code is sent, and that is one of
 * the few addresses below. The database keeps the same list (private.app_of_address) and has the last word.
 */
const WEBSITES = ['claude.ai', 'claude.com', 'chatgpt.com'];
const DOCUMENTS = [...WEBSITES, 'openai.com'];
const ON_THE_COMPUTER = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?(\/|$)/;
const ODD = /[^!-~]|[\\#<>"]/;
const DAY = 86_400;
const MAX_DOCUMENT_BYTES = 20_000;

export interface Program {
  name: string;
  redirects: string[];
}

export function isAllowedAddress(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length > 500 || ODD.test(uri)) return false;
  return ON_THE_COMPUTER.test(uri) || WEBSITES.some((host) => uri.startsWith(`https://${host}/`) && uri.length > host.length + 9);
}

/** The port of a program on a computer changes with every start and says nothing (RFC 8252, 7.3). */
const withoutPort = (uri: string) => (ON_THE_COMPUTER.test(uri) ? uri.replace(/^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])):[0-9]{1,5}/, '$1') : uri);

/** null when none of its addresses is allowed. */
export function readProgram(said: unknown): Program | null {
  const { client_name, redirect_uris } = (said ?? {}) as Record<string, unknown>;
  const redirects = Array.isArray(redirect_uris) ? [...new Set(redirect_uris.filter(isAllowedAddress).map(withoutPort))].slice(0, 10) : [];
  // The name is shown to the member: only letters, digits and plain signs, so that it cannot pretend to be part of the page.
  const name = typeof client_name === 'string' ? client_name.normalize('NFKC').replace(/[^\p{L}\p{N} ._()&+-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  return redirects.length ? { name: name || 'An app', redirects } : null;
}

/** The same program gets the same id again, so the list does not grow with every start. */
export async function register(said: unknown): Promise<{ client_id: string; name: string; asked: string[] } | null> {
  const program = readProgram(said);
  if (!program) return null;
  const client_id = `cwr_${hex(await sha256(JSON.stringify([program.name, [...program.redirects].sort()]))).slice(0, 40)}`;
  await ask('app_client_save', { p_client: client_id, p_name: program.name, p_redirects: program.redirects, p_by_document: false });
  return { client_id, name: program.name, asked: (said as { redirect_uris: unknown[] }).redirect_uris.filter(isAllowedAddress) };
}

function isDocumentAddress(id: string): boolean {
  if (id.length > 300 || ODD.test(id) || !URL.canParse(id)) return false;
  const url = new URL(id);
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.search && !url.hash && url.pathname.length > 1
    && DOCUMENTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

async function readDocument(id: string, call: typeof fetch): Promise<Program | null> {
  const res = await call(id, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5_000) });
  if (!res.ok || !res.body) throw new Error(`document ${res.status}`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.byteLength;
    if (size > MAX_DOCUMENT_BYTES) throw new Error('document too large');
    parts.push(part);
  }
  const said = JSON.parse(await new Blob(parts as BlobPart[]).text());
  return said?.client_id === id ? readProgram(said) : null;
}

/**
 * A program that is named by its document is read once a day. When that fails, what is known about it stays; the page
 * says so when nothing is known.
 */
export async function learn(id: string, call: typeof fetch = fetch): Promise<void> {
  if (!isDocumentAddress(id)) return;
  const age = await ask<number | null>('app_client_age', { p_client: id });
  if (age !== null && age < DAY) return;
  try {
    const program = await readDocument(id, call);
    if (program) await ask('app_client_save', { p_client: id, p_name: program.name, p_redirects: program.redirects, p_by_document: true });
    else console.warn('[mcp] the document of a program does not fit:', id);
  } catch (err) {
    console.warn('[mcp] the document of a program was not read:', id, err instanceof Error ? err.message : String(err));
  }
}
