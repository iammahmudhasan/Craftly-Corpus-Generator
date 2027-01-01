// Bug reports and ideas (docs/decisions/0031). workspace_feedback holds the name and the state; the
// report and its screenshots are R2 objects under feedback/<id>/ and are deleted when it is fixed.
import { r2Configured, r2Delete, r2Get, r2Put, r2SignedUrl } from '../_shared/r2_store.ts';
import { sha256Hex } from '../_shared/r2_sigv4.ts';

export const MAX_SHOTS = 4;
const LINK_SECONDS = 3600;

export interface ReportSection {
  label: string;
  text: string;
}
export interface ReportContent {
  sections: ReportSection[];
  /** Filled in by the browser: page version, device, last errors. */
  context: ReportSection[];
}

const reportKey = (id: string) => `feedback/${id}/report.json`;
const shotKey = (id: string, n: number) => `feedback/${id}/shot-${n}.jpg`;

export function reportText(report: ReportContent): string {
  return [...report.sections, ...report.context].map((s) => `## ${s.label}\n${s.text}`).join('\n\n');
}

async function put(key: string, bytes: Uint8Array<ArrayBuffer>, type: string): Promise<void> {
  const res = await r2Put(key, bytes, await sha256Hex(bytes), type);
  if (!res.ok) throw new Error(`R2 answered HTTP ${res.status}`);
}

/**
 * The row first, then its files: whatever fails after that is found by the row, and deleting the row
 * queues the files for deletion. Without R2 (staging) the text stays in the row.
 */
export async function saveReport(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  row: Record<string, unknown>,
  report: ReportContent,
  shots: Uint8Array<ArrayBuffer>[],
  fields: string,
  plainText = reportText(report)
): Promise<{ row: Record<string, unknown> } | { error: string; status: number }> {
  const inR2 = r2Configured();
  if (!inR2 && shots.length > 0) return { status: 503, error: 'Screenshots cannot be stored right now. Send the report without them.' };
  const { data, error } = await supabaseAdmin
    .from('workspace_feedback')
    .insert({ ...row, status: 'open', ...(inR2 ? { description: '', in_r2: true, shots: shots.length } : { description: plainText.slice(0, 4000) }) })
    .select(fields)
    .single();
  if (error || !data) return { status: 500, error: error?.message || 'The report could not be saved.' };
  if (!inR2) return { row: data };
  try {
    await Promise.all([
      put(reportKey(data.id), new TextEncoder().encode(JSON.stringify(report)), 'application/json'),
      ...shots.map((bytes, i) => put(shotKey(data.id, i + 1), bytes, 'image/jpeg')),
    ]);
  } catch (err) {
    console.error('[feedback] storing failed:', err instanceof Error ? err.message : err);
    await supabaseAdmin.from('workspace_feedback').delete().eq('id', data.id);
    await emptyFeedbackTrash(supabaseAdmin);
    return { status: 503, error: 'The report could not be stored. Nothing was lost, send it again in a moment.' };
  }
  return { row: { ...data, description: plainText } };
}

export async function readReport(row: { id: string; in_r2?: boolean; description?: string }): Promise<ReportContent | null> {
  if (!row.in_r2) return row.description ? { sections: [{ label: 'Details', text: row.description }], context: [] } : null;
  const bytes = await r2Get(reportKey(row.id));
  return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as ReportContent) : null;
}

export function shotLinks(row: { id: string; in_r2?: boolean; shots?: number }): Promise<string[]> {
  const count = row.in_r2 ? Math.min(Number(row.shots) || 0, MAX_SHOTS) : 0;
  return Promise.all(Array.from({ length: count }, (_, i) => r2SignedUrl(shotKey(row.id, i + 1), LINK_SECONDS)));
}

/** Deletes the files of every report in feedback_trash; what fails stays there for the next run. */
// deno-lint-ignore no-explicit-any
export async function emptyFeedbackTrash(supabaseAdmin: any): Promise<{ deleted: number; left: number }> {
  if (!r2Configured()) return { deleted: 0, left: 0 };
  const { data } = await supabaseAdmin.from('feedback_trash').select('id').order('queued_at').limit(20);
  let deleted = 0;
  const rows = (data ?? []) as { id: string }[];
  for (const { id } of rows) {
    const keys = [reportKey(id), ...Array.from({ length: MAX_SHOTS }, (_, i) => shotKey(id, i + 1))];
    const gone = await Promise.all(keys.map((key) => r2Delete(key).catch(() => false)));
    if (!gone.every(Boolean)) continue;
    await supabaseAdmin.from('feedback_trash').delete().eq('id', id);
    deleted += 1;
  }
  return { deleted, left: rows.length - deleted };
}
