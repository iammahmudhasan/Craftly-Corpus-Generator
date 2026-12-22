// Website side of bug reports and ideas: feedback_submit, feedback_open, feedback_decide,
// feedback_delete (docs/decisions/0031).
import { redactCliSecrets } from './cli_bug_reports.ts';
import { emptyFeedbackTrash, MAX_SHOTS, readReport, saveReport, shotLinks, type ReportSection } from './feedback_store.ts';
import { type RouteContext } from './route_context.ts';
import { jsonResponse, UUID_REGEX } from './upload_http.ts';

export const FEEDBACK_ACTIONS: ReadonlyArray<string> = ['feedback_submit', 'feedback_open', 'feedback_decide', 'feedback_delete'];
export const MAX_REPORTS_PER_DAY = 20;
const MAX_SHOT_BYTES = 2 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_SHOTS * MAX_SHOT_BYTES + 256 * 1024;
const MAX_TEXT = 4000;
const ROW = 'id, kind, title, area, priority, status, admin_note, shots, submitted_by, submitter_name, submitter_role_title, reviewed_at, created_at';

/** What each answer is called for whoever fixes or builds it. The ones marked true must be answered. */
export const REPORT_ANSWERS: Record<string, readonly [key: string, label: string, required: boolean][]> = {
  bug_report: [
    ['happened', 'What happens', true],
    ['steps', 'Steps to see it', true],
    ['expected', 'What should happen', false],
  ],
  feature_request: [
    ['wanted', 'What it should do', true],
    ['why', 'The problem it solves', true],
    ['example', 'Example', false],
  ],
};
const CONTEXT: readonly [key: string, label: string][] = [
  ['device', 'Device'],
  ['version', 'Site version'],
  ['errors', 'Last errors on the page'],
];

const clean = (value: unknown, max: number) => redactCliSecrets(typeof value === 'string' ? value : '').trim().slice(0, max);
const isJpeg = (b: Uint8Array) => b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const refuse = (error: string, status = 400, code = 'invalid_report') => jsonResponse({ code, error }, status);

export function parseReport(input: Record<string, unknown>):
  | { error: string }
  | { row: { kind: string; title: string; area: string; priority: string }; sections: ReportSection[]; context: ReportSection[] } {
  const kind = String(input.kind);
  const answers = Object.hasOwn(REPORT_ANSWERS, kind) ? REPORT_ANSWERS[kind] : null;
  if (!answers) return { error: 'Choose a bug report or an idea.' };
  const title = clean(input.title, 160).replace(/\s+/g, ' ');
  if (title.length < 3) return { error: 'Write a short title.' };
  const given = (input.answers ?? {}) as Record<string, unknown>;
  const facts = (input.context ?? {}) as Record<string, unknown>;
  const missing = answers.find(([key, , required]) => required && !clean(given[key], MAX_TEXT));
  if (missing) return { error: `"${missing[1]}" is empty.` };
  const priority = ['low', 'medium', 'high'].includes(String(input.priority)) ? String(input.priority) : 'medium';
  const pick = (source: Record<string, unknown>, list: readonly (readonly [string, string, ...unknown[]])[]) =>
    list.map(([key, label]) => ({ label, text: clean(source[key], MAX_TEXT) })).filter((s) => s.text);
  return { row: { kind, title, area: clean(input.area, 60), priority }, sections: pick(given, answers), context: pick(facts, CONTEXT) };
}

async function submit(ctx: RouteContext): Promise<Response> {
  const { req, caller, supabaseAdmin } = ctx;
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return refuse('The screenshots are too large.', 413);
  const form = await req.formData().catch(() => null);
  let input: unknown = null;
  try {
    input = JSON.parse(String(form?.get('report') ?? ''));
  } catch {
    // handled below
  }
  if (!form || !input || typeof input !== 'object') return refuse('The report could not be read.');
  const parsed = parseReport(input as Record<string, unknown>);
  if ('error' in parsed) return refuse(parsed.error);

  const files = form.getAll('shot').filter((f: unknown): f is File => f instanceof File);
  if (files.length > MAX_SHOTS) return refuse(`Up to ${MAX_SHOTS} screenshots fit.`);
  if (files.some((f: File) => f.size > MAX_SHOT_BYTES)) return refuse('A screenshot is larger than 2 MB.', 413);
  const shots = await Promise.all(files.map(async (f: File) => new Uint8Array(await f.arrayBuffer())));
  if (!shots.every(isJpeg)) return refuse('A screenshot is not a readable picture.');

  const since = new Date(Date.now() - 86_400_000).toISOString();
  const [{ count }, { data: profile }] = await Promise.all([
    supabaseAdmin.from('workspace_feedback').select('id', { count: 'exact', head: true }).eq('submitted_by', caller.userId).gte('created_at', since),
    supabaseAdmin.from('profiles').select('full_name, department, position_title').eq('id', caller.userId).maybeSingle(),
  ]);
  if (!profile) return refuse('Members only.', 403, 'forbidden');
  if (!caller.isAdmin && (count ?? 0) >= MAX_REPORTS_PER_DAY) return refuse(`You sent ${MAX_REPORTS_PER_DAY} reports in the last 24 hours. Try again tomorrow.`, 429, 'feedback_limit');

  const saved = await saveReport(
    supabaseAdmin,
    {
      ...parsed.row,
      department_id: profile.department || 'operations',
      submitted_by: caller.userId,
      submitter_name: String(profile.full_name || '').trim() || 'Member',
      submitter_role_title: String(profile.position_title || '').trim() || 'Member',
    },
    { sections: parsed.sections, context: parsed.context },
    shots,
    ROW
  );
  if ('error' in saved) return refuse(saved.error, saved.status, 'not_stored');
  const { error } = await supabaseAdmin.rpc('announce_feedback', { p_id: saved.row.id });
  if (error) console.error('[feedback] announcing failed:', error.message);
  return jsonResponse({ ok: true, id: saved.row.id }, 201);
}

/** feedback_submit takes a form with files; the others take {id, ...} as JSON. */
export async function handleFeedback(ctx: RouteContext): Promise<Response> {
  const { req, action, caller, supabaseAdmin } = ctx;
  if (caller.authMethod !== 'jwt') return refuse('Sign in on the website to do this.', 403, 'forbidden');
  if (action === 'feedback_submit') return await submit(ctx);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = String(body?.id ?? '');
  if (!UUID_REGEX.test(id)) return refuse('Which report?');
  const { data: row } = await supabaseAdmin.from('workspace_feedback').select(`${ROW}, in_r2, description`).eq('id', id).maybeSingle();
  if (!row || (row.submitted_by !== caller.userId && !caller.isAdmin)) return refuse('This report is gone.', 404, 'not_found');

  if (action === 'feedback_open') {
    const [report, shots] = await Promise.all([readReport(row), shotLinks(row)]);
    return jsonResponse({ ok: true, report, shots });
  }

  if (action === 'feedback_delete') {
    if (!caller.isAdmin && row.status !== 'open') return refuse('Work on this report has started, so it stays.', 409, 'started');
    const { error } = await supabaseAdmin.from('workspace_feedback').delete().eq('id', id);
    if (error) return refuse(error.message, 500, 'not_deleted');
    await emptyFeedbackTrash(supabaseAdmin);
    return jsonResponse({ ok: true });
  }

  if (!caller.isAdmin) return refuse('Only the people who run the workspace decide this.', 403, 'forbidden');
  const status = String(body.status);
  if (!['open', 'in_progress', 'resolved', 'closed'].includes(status)) return refuse('Unknown state.');
  // The content of a fixed report is gone, so there is nothing to go back to.
  const { data: changed, error } = await supabaseAdmin
    .from('workspace_feedback')
    .update({ status, admin_note: clean(body.note, 2000) || null, reviewed_by: caller.userId, reviewed_at: new Date().toISOString() })
    .eq('id', id)
    .neq('status', 'resolved')
    .select('id');
  if (error) return refuse(error.message, 500, 'not_saved');
  if (!changed?.length) return refuse('This one is already fixed.', 409, 'already_fixed');
  if (status === 'resolved') await emptyFeedbackTrash(supabaseAdmin);
  return jsonResponse({ ok: true });
}
