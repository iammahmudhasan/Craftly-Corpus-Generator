import { supabase, supabaseUrl } from '../../lib/supabase';
import { recentPageErrors } from './pageErrors';
import type { Draft, OpenedReport, ReportRow, ReportStatus, Shot } from './feedback.types';

const FIELDS = 'id, kind, title, area, priority, status, admin_note, shots, submitted_by, submitter_name, submitter_role_title, reviewed_at, created_at';

/** The caller's own reports; for a CEO or admin, everybody's (row rules). */
export async function fetchReports(): Promise<ReportRow[]> {
  const { data, error } = await supabase.from('workspace_feedback').select(FIELDS).order('created_at', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  return (data ?? []) as ReportRow[];
}

async function call<T>(action: string, body: FormData | Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Your session has expired. Sign in again.');
  const form = body instanceof FormData;
  const res = await fetch(`${supabaseUrl}/functions/v1/corpus-upload?action=${action}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, ...(form ? {} : { 'Content-Type': 'application/json' }) },
    body: form ? body : JSON.stringify(body),
  }).catch(() => {
    throw new Error('No connection. Try again in a moment.');
  });
  const answer = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(answer.error || `The server answered ${res.status}. Try again in a moment.`);
  return answer as T;
}

export async function sendReport(draft: Draft, shots: Shot[]): Promise<string> {
  const context = {
    device: `${navigator.userAgent}\nScreen ${window.innerWidth}×${window.innerHeight}, ${navigator.language}`,
    version: typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : '',
    errors: draft.kind === 'bug_report' ? recentPageErrors() : '',
  };
  const form = new FormData();
  form.set('report', JSON.stringify({ ...draft, context }));
  shots.forEach((s, i) => form.append('shot', s.blob, `shot-${i + 1}.jpg`));
  return (await call<{ id: string }>('feedback_submit', form)).id;
}

export const openReport = (id: string) => call<OpenedReport>('feedback_open', { id });

export const decideReport = (id: string, status: ReportStatus, note: string) => call<unknown>('feedback_decide', { id, status, note });

export const deleteReport = (id: string) => call<unknown>('feedback_delete', { id });
