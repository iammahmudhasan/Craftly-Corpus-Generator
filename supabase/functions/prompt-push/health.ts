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

/** The nightly backup runs at 20:41 UTC. From 23:00 UTC today's file must exist;
 * before that, today's (an early or manual run) or yesterday's will do. */
export const BACKUP_DUE_HOUR_UTC = 23;
export const MIN_BACKUP_BYTES = 1_000_000;
export const REMINDER_MS = 12 * 60 * 60 * 1000;

export function backupDatesToTry(nowMs: number): string[] {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  if (new Date(nowMs).getUTCHours() >= BACKUP_DUE_HOUR_UTC) return [today];
  return [today, new Date(nowMs - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)];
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
export const PROBED_FUNCTIONS = ['corpus-upload', 'corpus-api', 'corpus-cli'];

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
  cron_failed: 'নির্ধারিত কাজ ব্যর্থ',
  cron_silent: 'নির্ধারিত কাজ চলছে না',
  job_http_errors: 'স্বয়ংক্রিয় কাজে error',
  archives_missing: 'আর্কাইভ পাওয়া যাচ্ছে না',
  index_status: 'ইনডেক্স অসম্পূর্ণ',
  db_size: 'ডাটাবেস সীমার কাছে',
  storage_size: 'ফাইল স্টোরেজ সীমার কাছে',
  edge_errors: 'সার্ভারে error (5xx)',
  edge_boot: 'Edge function চালু হচ্ছে না',
  upload_system_errors: 'আপলোডে সিস্টেম error',
  staged_needs_attention: 'আপলোড উদ্ধার আটকে আছে',
  backup_fresh: 'নাইটলি ব্যাকআপ পাওয়া যায়নি',
  vault_lag: 'দ্বিতীয় (লকড) বাকেটে কপি পিছিয়ে আছে',
  bulk_downloads: 'এক ঘণ্টায় অনেক আর্কাইভ ডাউনলোড',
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
    return { title: 'Craftly: সব ঠিক আছে', body: 'আগের সমস্যাগুলো আর নেই। সব চেক স্বাভাবিক।', tag: 'craftly-ops', url: '/' };
  }
  const bad = checks.filter((c) => c.status !== 'ok');
  const level = bad.some((c) => c.status === 'fail') ? 'সমস্যা' : 'সতর্কতা';
  const lines = bad
    .map((c) => {
      const summary = checkSummary(c);
      return `• ${checkLabel(c.id)}${summary ? `: ${summary}` : ''}`;
    })
    .join('\n');
  return {
    title: `Craftly ${level}${kind === 'reminder' ? ' (এখনো আছে)' : ''}: ${bad.length}টি চেক`,
    body: lines,
    tag: 'craftly-ops',
    url: '/',
  };
}
