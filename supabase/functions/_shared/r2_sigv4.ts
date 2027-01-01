// AWS Signature Version 4 for the S3 API that Cloudflare R2 serves.
// Pure WebCrypto: no Deno globals, so Node can unit-test it against AWS's
// published examples (scripts/lib/r2.checks.mjs).

export interface SigV4Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string; // 'auto' for R2
  service?: string; // 's3'
}

export const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD';
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const enc = new TextEncoder();

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

export async function sha256Hex(data: Uint8Array<ArrayBuffer> | string): Promise<string> {
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  return toHex(await crypto.subtle.digest('SHA-256', bytes));
}

/** Base64 of the raw SHA-256 digest, the form x-amz-checksum-sha256 expects. */
export function hexToBase64(hex: string): string {
  let bin = '';
  for (let i = 0; i < hex.length; i += 2) bin += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return btoa(bin);
}

async function hmac(key: Uint8Array<ArrayBuffer> | ArrayBuffer, msg: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(msg));
}

/** RFC 3986 encoding as SigV4 requires; '/' kept when encoding an S3 key path. */
export function uriEncode(value: string, keepSlash = false): string {
  let out = '';
  for (const byte of enc.encode(value)) {
    const c = String.fromCharCode(byte);
    if (/[A-Za-z0-9\-_.~]/.test(c) || (keepSlash && c === '/')) out += c;
    else out += '%' + byte.toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

function amzDates(now: Date): { amzDate: string; day: string } {
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return { amzDate, day: amzDate.slice(0, 8) };
}

/** Canonical URI: every path segment RFC 3986-encoded exactly once. */
function canonicalPath(url: URL): string {
  return uriEncode(decodeURIComponent(url.pathname), true);
}

function canonicalQuery(params: [string, string][]): string {
  return params
    .map(([k, v]) => [uriEncode(k), uriEncode(v)] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

async function signature(
  creds: SigV4Credentials,
  day: string,
  amzDate: string,
  canonicalRequest: string
): Promise<{ scope: string; signature: string }> {
  const service = creds.service ?? 's3';
  const scope = `${day}/${creds.region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256Hex(canonicalRequest)].join('\n');
  let key = await hmac(enc.encode(`AWS4${creds.secretAccessKey}`), day);
  key = await hmac(key, creds.region);
  key = await hmac(key, service);
  key = await hmac(key, 'aws4_request');
  return { scope, signature: toHex(await hmac(key, toSign)) };
}

/**
 * Sign a request in the Authorization header. Returns the headers to send
 * (the caller's headers plus host, x-amz-date, x-amz-content-sha256 and Authorization).
 */
export async function signHeaders(params: {
  creds: SigV4Credentials;
  method: string;
  url: URL;
  headers?: Record<string, string>;
  payloadSha256?: string; // hex, or UNSIGNED_PAYLOAD; defaults to the empty body
  now?: Date;
}): Promise<Record<string, string>> {
  const { creds, method, url } = params;
  const { amzDate, day } = amzDates(params.now ?? new Date());
  const payloadHash = params.payloadSha256 ?? EMPTY_SHA256;
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.headers ?? {})) headers[k.toLowerCase()] = String(v).trim().replace(/\s+/g, ' ');
  headers['host'] = url.host;
  headers['x-amz-date'] = amzDate;
  headers['x-amz-content-sha256'] = payloadHash;
  const names = Object.keys(headers).sort();
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalPath(url),
    canonicalQuery([...url.searchParams.entries()]),
    names.map((n) => `${n}:${headers[n]}\n`).join(''),
    names.join(';'),
    payloadHash,
  ].join('\n');
  const sig = await signature(creds, day, amzDate, canonicalRequest);
  const out: Record<string, string> = { ...headers };
  delete out['host'];
  out['authorization'] =
    `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${sig.scope}, SignedHeaders=${names.join(';')}, Signature=${sig.signature}`;
  return out;
}

/** Build a presigned URL (query-string auth, unsigned payload). `headers` are signed too: the request must send them exactly so. */
export async function presignUrl(params: {
  creds: SigV4Credentials;
  method: string;
  url: URL;
  expiresSeconds: number;
  headers?: Record<string, string>;
  now?: Date;
}): Promise<string> {
  const { creds, method } = params;
  const url = new URL(params.url.toString());
  const { amzDate, day } = amzDates(params.now ?? new Date());
  const service = creds.service ?? 's3';
  const expires = Math.max(1, Math.min(604800, Math.floor(params.expiresSeconds)));
  url.searchParams.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256');
  url.searchParams.set('X-Amz-Credential', `${creds.accessKeyId}/${day}/${creds.region}/${service}/aws4_request`);
  url.searchParams.set('X-Amz-Date', amzDate);
  url.searchParams.set('X-Amz-Expires', String(expires));
  const headers: Record<string, string> = { host: url.host };
  for (const [k, v] of Object.entries(params.headers ?? {})) headers[k.toLowerCase()] = v;
  const names = Object.keys(headers).sort();
  url.searchParams.set('X-Amz-SignedHeaders', names.join(';'));
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalPath(url),
    canonicalQuery([...url.searchParams.entries()]),
    names.map((n) => `${n}:${headers[n]}\n`).join(''),
    names.join(';'),
    UNSIGNED_PAYLOAD,
  ].join('\n');
  const sig = await signature(creds, day, amzDate, canonicalRequest);
  const query = canonicalQuery([...url.searchParams.entries()]);
  return `${url.origin}${canonicalPath(url)}?${query}&X-Amz-Signature=${sig.signature}`;
}
