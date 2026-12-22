/** Recovery codes: ten per member, 64 random bits each, shown once and stored as SHA-256. */
export const RECOVERY_CODE_COUNT = 10;

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function newRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const h = hex(crypto.getRandomValues(new Uint8Array(8)));
    return `${h.slice(0, 8)}-${h.slice(8)}`;
  });
}

/** "A1B2C3D4 E5F6A7B8" and "a1b2c3d4-e5f6a7b8" are the same code; anything else is null. */
export function normalizeRecoveryCode(input: unknown): string | null {
  const h = String(input ?? '').toLowerCase().replace(/[\s-]/g, '');
  return /^[0-9a-f]{16}$/.test(h) ? `${h.slice(0, 8)}-${h.slice(8)}` : null;
}

export async function hashRecoveryCode(code: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))));
}
