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

/** Active keys first, newest first within each group. */
export function sortKeys(keys: CliApiKey[]): CliApiKey[] {
  return [...keys].sort(
    (a, b) => Number(b.is_active) - Number(a.is_active) || b.created_at.localeCompare(a.created_at),
  );
}

export function activeKeyCount(keys: CliApiKey[]): number {
  return keys.filter((k) => k.is_active).length;
}
