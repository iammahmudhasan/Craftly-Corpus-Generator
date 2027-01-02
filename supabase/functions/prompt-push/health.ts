/**
 * Pure rules for the ops health watchdog: the backup check, the overall
 * status, when to alert, and the notification text. No I/O here.
 */
export type CheckStatus = 'ok' | 'warn' | 'fail';

export interface HealthCheck {
  id: string;
  status: CheckStatus;
  detail: unknown;
}

export interface AlertState {
  alert_fingerprint: string;
  last_alert_at: string | null;
}

export type AlertKind = 'problem' | 'reminder' | 'recovered' | 'none';

/** The backup is due at 20:41 UTC every third night (.github/workflows/db-backup.yml), and GitHub often starts it
 * some hours late, on the next UTC day. So a file may be four days old until noon UTC, and three after that. */
export const BACKUP_EVERY_DAYS = 3;
export const BACKUP_DUE_HOUR_UTC = 12;
export const MIN_BACKUP_BYTES = 1_000_000;
export const REMINDER_MS = 12 * 60 * 60 * 1000;

export function backupDatesToTry(nowMs: number): string[] {
  const oldest = new Date(nowMs).getUTCHours() >= BACKUP_DUE_HOUR_UTC ? BACKUP_EVERY_DAYS : BACKUP_EVERY_DAYS + 1;
  return Array.from({ length: oldest + 1 }, (_, days) => new Date(nowMs - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
}

export function backupKey(date: string): string {
  return `db-backups/daily/craftly-${date}.dump.gpg`;
}

export function backupCheck(
  date: string,
  head: { exists: boolean; size: number | null } | null,
  error?: string
): HealthCheck {
  const key = backupKey(date);
  if (error || !head) return { id: 'backup_fresh', status: 'warn', detail: { key, error: error ?? 'not_checked' } };
  if (!head.exists) return { id: 'backup_fresh', status: 'fail', detail: { key, exists: false } };
  if ((head.size ?? 0) < MIN_BACKUP_BYTES) return { id: 'backup_fresh', status: 'fail', detail: { key, size: head.size } };
  return { id: 'backup_fresh', status: 'ok', detail: { key, size: head.size } };
}

/** Edge functions the watchdog probes each run; prompt-push answers the run itself. */
export const PROBED_FUNCTIONS = ['corpus-upload', 'corpus-api', 'corpus-cli', 'mcp'];

export interface BootProbe {
  fn: string;
  status: number | null;
  error?: string;
}

/** A function that answers OPTIONS with 5xx, or not at all, failed to start (e.g. a broken import). */
export function probeIsDown(p: BootProbe): boolean {
  return p.status === null || p.status >= 500;
}

export function edgeBootCheck(probes: BootProbe[]): HealthCheck {
  const down = probes.filter(probeIsDown);
  return { id: 'edge_boot', status: down.length > 0 ? 'fail' : 'ok', detail: { probed: probes.map((p) => p.fn), down } };
}

/** Whether the database still asks for the second step in front of every request (docs/decisions/0072). A restored copy forgets it. */
export function secondStepCheck(enforced: boolean | null): HealthCheck {
  return { id: 'second_step', status: enforced === true ? 'ok' : enforced === false ? 'fail' : 'warn', detail: { enforced } };
}

export function overallStatus(checks: HealthCheck[]): CheckStatus {
  if (checks.some((c) => c.status === 'fail')) return 'fail';
  if (checks.some((c) => c.status === 'warn')) return 'warn';
  return 'ok';
}

/** Identifies the set of failing checks, so the same problem alerts once. */
export function fingerprint(checks: HealthCheck[]): string {
  return checks.filter((c) => c.status !== 'ok').map((c) => `${c.id}:${c.status}`).sort().join(',');
}

export function decideAlert(state: AlertState, current: string, nowMs: number): AlertKind {
  if (!current) return state.alert_fingerprint ? 'recovered' : 'none';
  if (current !== state.alert_fingerprint) return 'problem';
  const last = state.last_alert_at ? Date.parse(state.last_alert_at) : NaN;
  return !Number.isFinite(last) || nowMs - last >= REMINDER_MS ? 'reminder' : 'none';
}

const LABELS: Record<string, string> = {
  cron_failed: 'A scheduled job failed',
  cron_silent: 'A scheduled job is not running',
  job_http_errors: 'Errors in automatic jobs',
  archives_missing: 'Archives cannot be found',
  index_status: 'The index is incomplete',
  db_size: 'The database is near its limit',
  storage_size: 'File storage is near its limit',
  edge_errors: 'Server errors (5xx)',
  edge_boot: 'An edge function does not start',
  second_step: 'The database answers without the second sign-in step',
  upload_system_errors: 'System errors in uploads',
  staged_needs_attention: 'Upload recovery is stuck',
  backup_fresh: 'The database backup is missing',
  vault_lag: 'The copy to the second (locked) bucket is behind',
  bulk_downloads: 'Many archive downloads within an hour',
};

/** A check may carry a short `detail.summary` (e.g. who downloaded how much) to show after its label. */
function checkSummary(c: HealthCheck): string | null {
  const d = c.detail as { summary?: unknown } | null | undefined;
  return d && typeof d.summary === 'string' && d.summary.trim() ? d.summary.trim().slice(0, 160) : null;
}

export function checkLabel(id: string): string {
  return LABELS[id] ?? id;
}

export function buildAlertPayload(kind: Exclude<AlertKind, 'none'>, checks: HealthCheck[]) {
  if (kind === 'recovered') {
    return { title: 'Craftly: all clear', body: 'The earlier problems are gone. Every check is fine.', tag: 'craftly-ops', url: '/' };
  }
  const bad = checks.filter((c) => c.status !== 'ok');
  const level = bad.some((c) => c.status === 'fail') ? 'problem' : 'warning';
  const lines = bad
    .map((c) => {
      const summary = checkSummary(c);
      return `• ${checkLabel(c.id)}${summary ? `: ${summary}` : ''}`;
    })
    .join('\n');
  return {
    title: `Craftly ${level}${kind === 'reminder' ? ' (still there)' : ''}: ${bad.length} ${bad.length === 1 ? 'check' : 'checks'}`,
    body: lines,
    tag: 'craftly-ops',
    url: '/',
  };
}
