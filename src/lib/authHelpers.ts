export type AuthScreenMode = 'signin' | 'signup' | 'forgot_password' | 'update_password';

/**
 * Resolves the safe signup metadata sent from public Create Account.
 * Client signups never transmit a self-selected role; DB trigger enforces 'contributor'.
 */
export function buildContributorSignupPayload(email: string, fullName: string): {
  email: string;
  fullName: string;
  metadata: { full_name: string };
} {
  const trimmedEmail = email.trim();
  const trimmedName = fullName.trim() || trimmedEmail.split('@')[0] || 'Contributor';
  return {
    email: trimmedEmail,
    fullName: trimmedName,
    metadata: {
      full_name: trimmedName,
    },
  };
}

/**
 * Detects Supabase Auth password recovery callback URLs (`#...type=recovery` or `?type=recovery`).
 */
export function isRecoveryCallbackUrl(urlOrSearchHash: string): boolean {
  if (!urlOrSearchHash) return false;
  const raw = String(urlOrSearchHash);
  const hashIndex = raw.indexOf('#');
  const queryIndex = raw.indexOf('?');

  const candidates: string[] = [];
  if (hashIndex >= 0) candidates.push(raw.slice(hashIndex + 1));
  if (queryIndex >= 0) {
    const end = hashIndex > queryIndex ? hashIndex : raw.length;
    candidates.push(raw.slice(queryIndex + 1, end));
  }
  if (candidates.length === 0) candidates.push(raw);

  for (const part of candidates) {
    const params = new URLSearchParams(part);
    if (params.get('type') === 'recovery') {
      return true;
    }
  }
  return false;
}

/** Must match `password_min_length` in the Supabase auth settings. */
export const MIN_PASSWORD_LENGTH = 12;

export function validateNewPasswordPair(
  password: string,
  confirmPassword: string
): string | null {
  if (!password) {
    return 'Please enter a new password.';
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match. Please re-enter them.';
  }
  return null;
}

export function resolveAuthScreenMode(params: {
  isPasswordRecovery: boolean;
  requestedMode: 'signin' | 'signup' | 'forgot_password';
}): AuthScreenMode {
  if (params.isPasswordRecovery) return 'update_password';
  return params.requestedMode;
}

export const LEAKED_PASSWORD_ERROR_MESSAGE =
  'This password has appeared in a known public data breach. Please choose a stronger, unique password.';

/**
 * Privacy-preserving k-anonymity check against HaveIBeenPwned Pwned Passwords.
 * Only sends the first 5 hex characters of the SHA-1 digest; fails open on network timeout.
 */
export async function checkLeakedPasswordHibp(
  password: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<{ leaked: boolean; checked: boolean; count: number }> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (!password || typeof fetchImpl !== 'function' || !globalThis.crypto?.subtle) {
    return { leaked: false, checked: false, count: 0 };
  }

  const controller = new AbortController();
  const timeoutMs = Math.max(200, options.timeoutMs ?? 2500);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const encoded = new TextEncoder().encode(password);
    const digestBuf = await globalThis.crypto.subtle.digest('SHA-1', encoded);
    const hex = Array.from(new Uint8Array(digestBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    const prefix = hex.slice(0, 5);
    const suffix = hex.slice(5);

    const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
      method: 'GET',
      headers: { 'Add-Padding': 'true' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { leaked: false, checked: false, count: 0 };
    }

    const body = await res.text();
    for (const rawLine of body.split(/\r?\n/)) {
      const colonIdx = rawLine.indexOf(':');
      if (colonIdx <= 0) continue;
      const lineSuffix = rawLine.slice(0, colonIdx).trim().toUpperCase();
      if (lineSuffix === suffix) {
        const count = Number(rawLine.slice(colonIdx + 1).trim()) || 1;
        if (count > 0) {
          return { leaked: true, checked: true, count };
        }
      }
    }
    return { leaked: false, checked: true, count: 0 };
  } catch {
    return { leaked: false, checked: false, count: 0 };
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeHttpOrigin(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Resolves the canonical public origin for Supabase email confirmation & password recovery redirects.
 * Prefers VITE_PUBLIC_SITE_URL when set so links initiated from protected Vercel preview URLs
 * or localhost still return cleanly to the public production site.
 */
export function resolveAuthRedirectOrigin(options: {
  configuredSiteUrl?: string | null;
  windowOrigin?: string | null;
} = {}): string | undefined {
  const configured = normalizeHttpOrigin(options.configuredSiteUrl);
  if (configured) return configured;
  const runtime = normalizeHttpOrigin(options.windowOrigin);
  return runtime ?? undefined;
}
