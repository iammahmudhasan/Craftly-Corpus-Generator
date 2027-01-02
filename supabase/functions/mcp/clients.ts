import { ask, hex, sha256 } from './database.ts';

/**
 * Which programs may ask a member (docs/decisions/0086): any. One says who it is with the address of a document, or
 * registers itself (RFC 7591). Both only name themselves; what counts is where the code is sent, and about that
 * private.app_place_of in the database decides alone.
 */
const PLAIN = /^[!-~]{1,500}$/;
const LOCAL_WITH_PORT = /^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])):[0-9]{1,5}(?=\/|$)/;
/** A name of the public internet: no number, no single word. */
const PUBLIC_HOST = /^([a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9]$/;
const DAY = 86_400;
const MAX_DOCUMENT_BYTES = 20_000;
const MAX_READS_A_MINUTE = 10;

export interface Program {
  name: string;
  redirects: string[];
}

const isPlain = (uri: unknown): uri is string => typeof uri === 'string' && PLAIN.test(uri);
/** The port of a program on a computer changes with every start and says nothing (RFC 8252, 7.3). */
const withoutPort = (uri: string) => uri.replace(LOCAL_WITH_PORT, '$1');

/** null when it names no address at all. */
export function readProgram(said: unknown): Program | null {
  const { client_name, redirect_uris } = (said ?? {}) as Record<string, unknown>;
  const redirects = Array.isArray(redirect_uris) ? [...new Set(redirect_uris.filter(isPlain).map(withoutPort))].slice(0, 20) : [];
  // The name is shown to the member: only letters, digits and plain signs, so that it cannot pretend to be part of the page.
  const name = typeof client_name === 'string' ? client_name.normalize('NFKC').replace(/[^\p{L}\p{N} ._()&+-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  return redirects.length ? { name: name || 'An app', redirects } : null;
}

/** The addresses that may be used. None: the program was not kept. */
const keep = (client_id: string, program: Program, byDocument: boolean) =>
  ask<string[]>('app_client_save', { p_client: client_id, p_name: program.name, p_redirects: program.redirects, p_by_document: byDocument });

/** The same program gets the same id again, so the list does not grow with every start. */
export async function register(said: unknown): Promise<{ client_id: string; name: string; asked: string[] } | null> {
  const program = readProgram(said);
  if (!program) return null;
  const client_id = `cwr_${hex(await sha256(JSON.stringify([program.name, [...program.redirects].sort()]))).slice(0, 40)}`;
  const kept = await keep(client_id, program, false);
  const asked = (said as { redirect_uris: unknown[] }).redirect_uris.filter(isPlain).filter((uri) => kept.includes(withoutPort(uri)));
  return kept.length ? { client_id, name: program.name, asked } : null;
}

function isDocumentAddress(id: string): boolean {
  if (id.length > 300 || !PLAIN.test(id) || !URL.canParse(id)) return false;
  const url = new URL(id);
  return url.protocol === 'https:' && PUBLIC_HOST.test(url.hostname) && !url.port && !url.username && !url.password && !url.search && !url.hash && url.pathname.length > 1;
}

/** Anybody can send us to any website, so we never go to the same one often. */
const reads = { minute: 0, hosts: new Map<string, number>() };
function askedTooOften(host: string): boolean {
  const minute = Math.floor(Date.now() / 60_000);
  if (reads.minute !== minute) {
    reads.minute = minute;
    reads.hosts.clear();
  }
  const times = (reads.hosts.get(host) ?? 0) + 1;
  reads.hosts.set(host, times);
  return times > MAX_READS_A_MINUTE;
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
  if ((age !== null && age < DAY) || askedTooOften(new URL(id).hostname)) return;
  let program: Program | null;
  try {
    program = await readDocument(id, call);
  } catch (err) {
    console.warn('[mcp] the document of a program was not read:', id, err instanceof Error ? err.message : String(err));
    return;
  }
  if (!program || !(await keep(id, program, true)).length) console.warn('[mcp] the document of a program does not fit:', id);
}
