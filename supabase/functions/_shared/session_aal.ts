/** The claims of a session token that auth.getUser has already verified. */
export function sessionClaims(token: string): { aal?: unknown; session_id?: string } | null {
  try {
    const part = token.split('.')[1] ?? '';
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')));
  } catch {
    return null;
  }
}

/** 'aal2' means the user passed the second sign-in step. */
export function sessionAssuranceLevel(token: string): string {
  const aal = sessionClaims(token)?.aal;
  return typeof aal === 'string' ? aal : 'aal1';
}
