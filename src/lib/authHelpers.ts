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

export function validateNewPasswordPair(
  password: string,
  confirmPassword: string
): string | null {
  if (!password) {
    return 'Please enter a new password.';
  }
  if (password.length < 6) {
    return 'Password must be at least 6 characters.';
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
