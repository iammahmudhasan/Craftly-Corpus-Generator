/** "1 Jan 2027". */
export const dateOf = (at: string | Date): string => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** A day in the past: "today", "yesterday" or the date. */
export function dayOf(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : dateOf(at);
}
