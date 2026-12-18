/**
 * The `aal` claim of a session token that auth.getUser has already verified.
 * 'aal2' means the user entered a code from their authenticator app.
 */
export function sessionAssuranceLevel(token: string): string {
  try {
    const part = token.split('.')[1] ?? '';
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    const aal = JSON.parse(json)?.aal;
    return typeof aal === 'string' ? aal : 'aal1';
  } catch {
    return 'aal1';
  }
}
