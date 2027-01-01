// Cloudflare R2 client for corpus archives (S3 API, SigV4 in r2_sigv4.ts).
// Configured by four Edge Function secrets: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
// R2_SECRET_ACCESS_KEY, R2_BUCKET. Secret values never leave this module.
// R2_VAULT_BUCKET (optional) names the locked second bucket (corpus-upload/r2_vault.ts).

import { hexToBase64, presignUrl, sha256Hex, signHeaders, uriEncode, type SigV4Credentials } from './r2_sigv4.ts';

declare const Deno: { env: { get(name: string): string | undefined } };

interface R2Config {
  creds: SigV4Credentials;
  endpoint: string; // https://<account>.r2.cloudflarestorage.com
  bucket: string;
}

const SAFE_KEY = /^[A-Za-z0-9!_.*'()\-/]{1,900}$/;

function loadConfig(): R2Config | null {
  const account = (Deno.env.get('R2_ACCOUNT_ID') ?? '').trim();
  const accessKeyId = (Deno.env.get('R2_ACCESS_KEY_ID') ?? '').trim();
  const secretAccessKey = (Deno.env.get('R2_SECRET_ACCESS_KEY') ?? '').trim();
  const bucket = (Deno.env.get('R2_BUCKET') ?? '').trim();
  if (!/^[0-9a-f]{32}$/i.test(account) || !accessKeyId || !secretAccessKey || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    return null;
  }
  return {
    creds: { accessKeyId, secretAccessKey, region: 'auto', service: 's3' },
    endpoint: `https://${account.toLowerCase()}.r2.cloudflarestorage.com`,
    bucket,
  };
}

/** Which secrets are present and well-formed. Names only, never values. */
export function r2ConfigStatus(): Record<string, boolean> {
  const account = (Deno.env.get('R2_ACCOUNT_ID') ?? '').trim();
  const bucket = (Deno.env.get('R2_BUCKET') ?? '').trim();
  return {
    R2_ACCOUNT_ID: /^[0-9a-f]{32}$/i.test(account),
    R2_ACCESS_KEY_ID: Boolean((Deno.env.get('R2_ACCESS_KEY_ID') ?? '').trim()),
    R2_SECRET_ACCESS_KEY: Boolean((Deno.env.get('R2_SECRET_ACCESS_KEY') ?? '').trim()),
    R2_BUCKET: /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket),
  };
}

export function r2Configured(): boolean {
  return loadConfig() !== null;
}

function requireConfig(): R2Config {
  const cfg = loadConfig();
  if (!cfg) throw new Error('R2 is not configured');
  return cfg;
}

function objectUrl(cfg: R2Config, key: string, bucket = cfg.bucket): URL {
  if (!SAFE_KEY.test(key) || key.startsWith('/') || key.includes('//') || key.split('/').includes('..')) {
    throw new Error('Unsafe R2 object key');
  }
  return new URL(`${cfg.endpoint}/${bucket}/${uriEncode(key, true)}`);
}

async function send(method: string, url: URL, init: { headers?: Record<string, string>; body?: Uint8Array<ArrayBuffer>; payloadSha256?: string; timeoutMs?: number } = {}): Promise<Response> {
  const cfg = requireConfig();
  const headers = await signHeaders({ creds: cfg.creds, method, url, headers: init.headers, payloadSha256: init.payloadSha256 });
  return fetch(url, {
    method,
    headers,
    body: init.body,
    signal: AbortSignal.timeout(init.timeoutMs ?? 30000),
  });
}

export interface R2Head {
  exists: boolean;
  size: number | null;
  sha256Base64: string | null;
  status: number;
}

/**
 * Upload bytes. R2 rejects the body if it does not match sha256Hex
 * (x-amz-checksum-sha256), so a stored object is always the bytes we hashed.
 */
export async function r2Put(key: string, bytes: Uint8Array<ArrayBuffer>, sha256: string, contentType = 'application/zip'): Promise<{ ok: boolean; status: number; error?: string }> {
  const cfg = requireConfig();
  const res = await send('PUT', objectUrl(cfg, key), {
    body: bytes,
    payloadSha256: sha256,
    headers: {
      'content-type': contentType,
      'content-length': String(bytes.byteLength),
      'x-amz-checksum-sha256': hexToBase64(sha256),
    },
    timeoutMs: 60000,
  });
  const text = res.ok ? '' : (await res.text()).slice(0, 300);
  if (res.ok) await res.body?.cancel();
  return res.ok ? { ok: true, status: res.status } : { ok: false, status: res.status, error: text };
}

function vaultBucket(cfg: R2Config): string | null {
  const name = (Deno.env.get('R2_VAULT_BUCKET') ?? '').trim();
  return /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name) && name !== cfg.bucket ? name : null;
}

export function r2VaultConfigured(): boolean {
  const cfg = loadConfig();
  return cfg !== null && vaultBucket(cfg) !== null;
}

function requireVault(cfg: R2Config): string {
  const name = vaultBucket(cfg);
  if (!name) throw new Error('R2_VAULT_BUCKET is not configured');
  return name;
}

/** Copies an object of the main bucket into the vault bucket, inside R2. */
export async function r2CopyToVault(key: string, vaultKey: string): Promise<{ ok: boolean; error?: string }> {
  const cfg = requireConfig();
  objectUrl(cfg, key); // refuses unsafe source keys
  const res = await send('PUT', objectUrl(cfg, vaultKey, requireVault(cfg)), {
    headers: { 'x-amz-copy-source': `/${cfg.bucket}/${uriEncode(key, true)}` },
    timeoutMs: 60000,
  });
  // S3 may answer 200 with an error document.
  const text = (await res.text()).slice(0, 300);
  return res.ok && !text.includes('<Error>') ? { ok: true } : { ok: false, error: `HTTP ${res.status} ${text}`.trim() };
}

export async function r2VaultHead(key: string): Promise<R2Head> {
  return r2Head(key, requireVault(requireConfig()));
}

export async function r2Head(key: string, bucket?: string): Promise<R2Head> {
  const cfg = requireConfig();
  const res = await send('HEAD', objectUrl(cfg, key, bucket), { headers: { 'x-amz-checksum-mode': 'ENABLED' } });
  await res.body?.cancel();
  if (res.status === 404) return { exists: false, size: null, sha256Base64: null, status: 404 };
  if (!res.ok) throw new Error(`R2 HEAD failed with HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length'));
  return {
    exists: true,
    size: Number.isFinite(len) ? len : null,
    sha256Base64: res.headers.get('x-amz-checksum-sha256'),
    status: res.status,
  };
}

export async function r2Get(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const cfg = requireConfig();
  const res = await send('GET', objectUrl(cfg, key), { timeoutMs: 60000 });
  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`R2 GET failed with HTTP ${res.status}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

export async function r2Delete(key: string): Promise<boolean> {
  const cfg = requireConfig();
  const res = await send('DELETE', objectUrl(cfg, key));
  await res.body?.cancel();
  return res.ok || res.status === 404;
}

/** Prefix of objects that must never get a download link. */
export const PRIVATE_PREFIX = 'tasks-private/';

/** Time-limited download link, the R2 counterpart of createSignedUrl. Refuses private objects. */
export async function r2SignedUrl(key: string, expiresSeconds: number, downloadName?: string): Promise<string> {
  // Grader bundles (hidden tests and fixes, ADR 0014) are read server-side only, never linked.
  if (key.startsWith(PRIVATE_PREFIX)) throw new Error('refusing to sign a private object');
  const cfg = requireConfig();
  const url = objectUrl(cfg, key);
  if (downloadName) {
    const safe = downloadName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
    url.searchParams.set('response-content-disposition', `attachment; filename="${safe}"`);
  }
  return presignUrl({ creds: cfg.creds, method: 'GET', url, expiresSeconds });
}

/** Time-limited link that stores one object of exactly this size. */
export async function r2SignedPut(key: string, size: number, expiresSeconds: number): Promise<string> {
  const cfg = requireConfig();
  return presignUrl({ creds: cfg.creds, method: 'PUT', url: objectUrl(cfg, key), expiresSeconds, headers: { 'content-length': String(size) } });
}

/**
 * Copy verified bytes into R2 and confirm by HEAD that size and SHA-256 match.
 * Returns ok only when R2 holds exactly these bytes under key.
 */
export async function r2PutVerified(key: string, bytes: Uint8Array<ArrayBuffer>): Promise<{ ok: boolean; sha256: string; error?: string }> {
  const sha256 = await sha256Hex(bytes);
  const put = await r2Put(key, bytes, sha256);
  if (!put.ok) return { ok: false, sha256, error: `put failed (HTTP ${put.status}) ${put.error ?? ''}`.trim() };
  const head = await r2Head(key);
  if (!head.exists || head.size !== bytes.byteLength) {
    return { ok: false, sha256, error: `head mismatch (size ${head.size} vs ${bytes.byteLength})` };
  }
  if (head.sha256Base64 && head.sha256Base64 !== hexToBase64(sha256)) {
    return { ok: false, sha256, error: 'head checksum mismatch' };
  }
  return { ok: true, sha256 };
}

/** Admin self-test: put, checksum rejection, head, get, signed URL, CORS preflight, delete. */
export async function r2HealthCheck(origin: string): Promise<Record<string, unknown>> {
  const status = r2ConfigStatus();
  if (!r2Configured()) return { ok: false, configured: false, secrets: status };
  const cfg = requireConfig();
  const key = `_health/${crypto.randomUUID()}.txt`;
  const bytes = new TextEncoder().encode(`craftly r2 health ${new Date().toISOString()}`);
  const out: Record<string, unknown> = { configured: true, secrets: status, bucket: cfg.bucket };
  const t0 = Date.now();
  try {
    const sha = await sha256Hex(bytes);
    const put = await r2Put(key, bytes, sha, 'text/plain');
    out.put = put.ok ? 'ok' : `HTTP ${put.status} ${put.error ?? ''}`;
    const wrong = await r2Put(`${key}.bad`, bytes, sha.replace(/^./, sha[0] === '0' ? '1' : '0'), 'text/plain');
    out.bad_checksum_rejected = !wrong.ok;
    if (wrong.ok) await r2Delete(`${key}.bad`);
    const head = await r2Head(key);
    out.head_size_ok = head.size === bytes.byteLength;
    out.head_checksum = head.sha256Base64 === null ? 'not_returned' : head.sha256Base64 === hexToBase64(sha) ? 'match' : 'mismatch';
    const got = await r2Get(key);
    out.get_ok = Boolean(got && (await sha256Hex(got)) === sha);
    const signed = await fetch(await r2SignedUrl(key, 60), { signal: AbortSignal.timeout(15000) });
    out.signed_url_status = signed.status;
    await signed.body?.cancel();
    const pre = await fetch(objectUrl(cfg, key), {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' },
      signal: AbortSignal.timeout(15000),
    });
    out.cors_allow_origin = pre.headers.get('access-control-allow-origin');
    await pre.body?.cancel();
    out.delete_ok = await r2Delete(key);
    out.gone_after_delete = !(await r2Head(key)).exists;
  } catch (err) {
    out.error = err instanceof Error ? err.message : String(err);
    await r2Delete(key).catch(() => false);
  }
  out.ms = Date.now() - t0;
  out.ok = out.put === 'ok' && out.bad_checksum_rejected === true && out.head_size_ok === true && out.get_ok === true &&
    out.signed_url_status === 200 && out.delete_ok === true && out.gone_after_delete === true;
  return out;
}
