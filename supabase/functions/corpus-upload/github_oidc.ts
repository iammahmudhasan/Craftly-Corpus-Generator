// GitHub Actions OIDC tokens for the coding-task runner (ADR 0014 §3).
//
// The task-validate workflow asks GitHub for an ID token with audience
// craftly-task-runner and sends it as its Bearer token. This module verifies
// the RS256 signature against GitHub's published keys and pins the claims to
// this repository (by numeric id), the main branch, that one workflow file and
// scheduled or manual runs. No shared secret is involved.

export const OIDC_ISSUER = 'https://token.actions.githubusercontent.com';
export const TASK_RUNNER_AUDIENCE = 'craftly-task-runner';
export const TASK_RUNNER_REPOSITORY = 'iammahmudhasan/Craftly-Corpus-Generator';
export const TASK_RUNNER_REPOSITORY_ID = '1476782349';
export const TASK_RUNNER_OWNER_ID = '233820269';
export const TASK_RUNNER_WORKFLOW = '.github/workflows/task-validate.yml';
export const TASK_RUNNER_EVENTS = ['schedule', 'workflow_dispatch'];
const CLOCK_SKEW_SECONDS = 60;
const JWKS_TTL_MS = 60 * 60 * 1000;

export interface RunnerClaims {
  repository: string;
  run_id: string;
  run_attempt: string;
  sha: string;
  event_name: string;
}

export type OidcResult = { ok: true; claims: RunnerClaims } | { ok: false; reason: string };

type Jwk = JsonWebKey & { kid?: string };
export type JwksFetcher = () => Promise<{ keys: Jwk[] }>;

let jwksCache: { at: number; keys: Jwk[] } | null = null;

const defaultFetchJwks: JwksFetcher = async () => {
  const res = await fetch(`${OIDC_ISSUER}/.well-known/jwks`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`jwks HTTP ${res.status}`);
  return await res.json();
};

function b64urlDecode(part: string): Uint8Array<ArrayBuffer> {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(new TextDecoder().decode(b64urlDecode(part)));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Cheap pre-check, before any database lookup: is this an unverified GitHub OIDC token? */
export function looksLikeGithubOidc(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  return decodeJson(parts[1])?.iss === OIDC_ISSUER;
}

async function keysFor(kid: string, fetchJwks: JwksFetcher, nowMs: number): Promise<Jwk | undefined> {
  if (!jwksCache || nowMs - jwksCache.at > JWKS_TTL_MS || !jwksCache.keys.some((k) => k.kid === kid)) {
    const fetched = await fetchJwks();
    jwksCache = { at: nowMs, keys: Array.isArray(fetched?.keys) ? fetched.keys : [] };
  }
  return jwksCache.keys.find((k) => k.kid === kid);
}

export function resetJwksCache(): void {
  jwksCache = null;
}

export async function verifyGithubOidc(
  token: string,
  fetchJwks: JwksFetcher = defaultFetchJwks,
  nowMs: number = Date.now()
): Promise<OidcResult> {
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed token' };
  const header = decodeJson(parts[0]);
  const claims = decodeJson(parts[1]);
  if (!header || !claims) return { ok: false, reason: 'malformed token' };
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return { ok: false, reason: 'unsupported algorithm' };

  let jwk: Jwk | undefined;
  try {
    jwk = await keysFor(header.kid, fetchJwks, nowMs);
  } catch {
    return { ok: false, reason: 'could not load GitHub signing keys' };
  }
  if (!jwk || jwk.kty !== 'RSA') return { ok: false, reason: 'unknown signing key' };
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlDecode(parts[2]), signed);
  if (!valid) return { ok: false, reason: 'bad signature' };

  const now = Math.floor(nowMs / 1000);
  const aud = claims.aud;
  const audOk = aud === TASK_RUNNER_AUDIENCE || (Array.isArray(aud) && aud.includes(TASK_RUNNER_AUDIENCE));
  const workflowRef = `${TASK_RUNNER_REPOSITORY}/${TASK_RUNNER_WORKFLOW}@refs/heads/main`.toLowerCase();
  const checks: [boolean, string][] = [
    [claims.iss === OIDC_ISSUER, 'wrong issuer'],
    [audOk, 'wrong audience'],
    [typeof claims.exp === 'number' && claims.exp > now - CLOCK_SKEW_SECONDS, 'token expired'],
    [typeof claims.nbf !== 'number' || claims.nbf <= now + CLOCK_SKEW_SECONDS, 'token not yet valid'],
    [String(claims.repository_id) === TASK_RUNNER_REPOSITORY_ID, 'wrong repository'],
    [String(claims.repository_owner_id) === TASK_RUNNER_OWNER_ID, 'wrong repository owner'],
    [claims.ref === 'refs/heads/main', 'not the main branch'],
    [String(claims.workflow_ref || '').toLowerCase() === workflowRef, 'not the task-validate workflow'],
    [TASK_RUNNER_EVENTS.includes(String(claims.event_name)), 'not a scheduled or manual run'],
  ];
  const failed = checks.find(([ok]) => !ok);
  if (failed) return { ok: false, reason: failed[1] };
  return {
    ok: true,
    claims: {
      repository: String(claims.repository),
      run_id: String(claims.run_id ?? ''),
      run_attempt: String(claims.run_attempt ?? ''),
      sha: String(claims.sha ?? ''),
      event_name: String(claims.event_name),
    },
  };
}
