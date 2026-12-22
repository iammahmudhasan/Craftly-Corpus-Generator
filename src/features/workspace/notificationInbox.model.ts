/** What the red bell badge says: nothing at 0, the number up to 99, then "99+". */
export function badgeLabel(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}

export interface InboxItem {
  id: number;
  kind: string;
  title: string;
  body: string;
  url: string;
  createdAt: string;
  readAt: string | null;
}

export function toInboxItem(row: Record<string, unknown>): InboxItem {
  return {
    id: Number(row.id),
    kind: String(row.kind ?? 'general'),
    title: String(row.title ?? ''),
    body: String(row.body ?? ''),
    url: typeof row.url === 'string' && row.url.startsWith('/') ? row.url : '/',
    createdAt: String(row.created_at ?? ''),
    readAt: typeof row.read_at === 'string' ? row.read_at : null,
  };
}

/** Short label for the kind of server notification. */
export function inboxKindLabel(kind: string): string {
  switch (kind) {
    case 'prompt_update':
      return 'Prompt update';
    case 'work':
      return 'Work';
    case 'position':
      return 'Position';
    case 'feedback':
      return 'Feedback';
    case 'signup':
      return 'Sign-up';
    case 'upload_held':
      return 'Upload';
    case 'ops_health':
      return 'System health';
    case 'review_report':
      return 'Weekly review';
    default:
      return 'Alert';
  }
}
