import type { CliApiKey } from '../../types/database';

/** Most active keys a contributor may hold (enforced by the server). */
export const MAX_CONTRIBUTOR_KEYS = 5;

const DAY_MS = 86_400_000;

/** "Dec 18, 2026" */
export function formatKeyDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Plain-language last use: "Used today", "Used 3 days ago", "Never used". */
export function describeLastUse(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'Never used';
  const days = Math.floor((now - new Date(iso).getTime()) / DAY_MS);
  if (days <= 0) return 'Used today';
  if (days === 1) return 'Used yesterday';
  if (days < 30) return `Used ${days} days ago`;
  return `Used ${formatKeyDate(iso)}`;
}

/** True once a key is past its expiry date; the server refuses it from then on. */
export function isKeyExpired(k: Pick<CliApiKey, 'expires_at'>, now = Date.now()): boolean {
  return !!k.expires_at && new Date(k.expires_at).getTime() <= now;
}

/** "Expires Mar 18, 2027", "Expires in 5 days", "Expired Mar 18, 2027", or null when unknown. */
export function describeExpiry(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return `Expired ${formatKeyDate(iso)}`;
  const days = Math.ceil(ms / DAY_MS);
  if (days <= 14) return days === 1 ? 'Expires tomorrow' : `Expires in ${days} days`;
  return `Expires ${formatKeyDate(iso)}`;
}

/** Active keys first, newest first within each group. */
export function sortKeys(keys: CliApiKey[]): CliApiKey[] {
  return [...keys].sort(
    (a, b) => Number(b.is_active) - Number(a.is_active) || b.created_at.localeCompare(a.created_at),
  );
}

export function activeKeyCount(keys: CliApiKey[], now = Date.now()): number {
  return keys.filter((k) => k.is_active && !isKeyExpired(k, now)).length;
}
