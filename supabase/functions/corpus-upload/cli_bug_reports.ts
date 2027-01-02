import { emptyFeedbackTrash, readReport, reportText, saveReport } from './feedback_store.ts';

const VALID_DEPARTMENTS = new Set([
  'operations',
  'marketing',
  'human_resources',
  'finance',
  'public_relations',
  'engineering_research',
]);

const VALID_PRIORITIES = new Set(['low', 'medium', 'high', 'critical']);
const VALID_STATUSES = new Set([
  'open',
  'in_review',
  'planned',
  'in_progress',
  'resolved',
  'closed',
]);
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CLI_DIAGNOSTICS_MARKER = '--- CLI Diagnostics ---';

/** Strip tokens, API keys, and env secrets before persisting CLI diagnostics. */
export function redactCliSecrets(raw: string): string {
  return String(raw || '')
    .replace(/\bcfk_live_[A-Za-z0-9_-]{8,}\b/g, 'cfk_live_[REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g, '[JWT_REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(/(CRAFTLY_CLI_KEY|SUPABASE_SERVICE_ROLE_KEY|CLI_KEY_ENCRYPTION_SECRET)\s*=\s*\S+/gi, '$1=[REDACTED]');
}

function normalizeDepartment(raw: unknown): string {
  const value = String(raw || '').trim().toLowerCase();
  return VALID_DEPARTMENTS.has(value) ? value : 'operations';
}

export function normalizeCliBugTitle(rawTitle: unknown): string | null {
  const cleaned = redactCliSecrets(String(rawTitle || ''))
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 3) return null;
  const prefixed = cleaned.startsWith('[CLI]') ? cleaned : `[CLI] ${cleaned}`;
  return prefixed.slice(0, 160).trim();
}

export function buildCliBugDescription(params: {
  description?: unknown;
  command?: unknown;
  errorMessage?: unknown;
  stack?: unknown;
  nodeVersion?: unknown;
  platform?: unknown;
  cliVersion?: unknown;
  endpointHost?: unknown;
  timestamp?: unknown;
}): string {
  const parts: string[] = [];
  const mainDesc = redactCliSecrets(String(params.description || '')).trim();
  if (mainDesc) {
    parts.push(mainDesc);
  }

  const diagLines: string[] = [];
  const cmd = redactCliSecrets(String(params.command || '')).trim();
  const err = redactCliSecrets(String(params.errorMessage || '')).trim();
  const stack = redactCliSecrets(String(params.stack || '')).trim();
  const nodeVersion = String(params.nodeVersion || '').trim();
  const platform = String(params.platform || '').trim();
  const cliVersion = String(params.cliVersion || '').trim();
  const endpointHost = String(params.endpointHost || '').trim();
  const timestamp = String(params.timestamp || '').trim();

  if (cmd) diagLines.push(`Command: ${cmd}`);
  if (err) diagLines.push(`Error: ${err}`);
  if (platform || nodeVersion) {
    diagLines.push(`Environment: ${[platform, nodeVersion].filter(Boolean).join(' / ')}`);
  }
  if (cliVersion) diagLines.push(`CLI: ${cliVersion}`);
  if (endpointHost) diagLines.push(`Endpoint: ${endpointHost}`);
  if (timestamp) diagLines.push(`Captured: ${timestamp}`);
  if (stack) diagLines.push(`Trace:\n${stack.slice(0, 1200)}`);

  if (diagLines.length > 0) {
    parts.push(`${CLI_DIAGNOSTICS_MARKER}\n${diagLines.join('\n')}`);
  }

  return parts.join('\n\n').slice(0, 4000);
}

/** Submit a Corpus CLI bug report into workspace_feedback with submitter profile context. */
/** Bug reports one contributor may file per day (admins are not capped). */
export const MAX_BUG_REPORTS_PER_DAY = 20;

export async function submitCliBugReport(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  caller: { userId: string; isAdmin: boolean },
  body: Record<string, unknown>
): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  if (!caller.isAdmin) {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await supabaseAdmin
      .from('workspace_feedback')
      .select('id', { count: 'exact', head: true })
      .eq('kind', 'bug_report')
      .eq('submitted_by', caller.userId)
      .gte('created_at', since);
    if ((count ?? 0) >= MAX_BUG_REPORTS_PER_DAY) {
      return {
        httpStatus: 429,
        body: { code: 'bug_report_limit', error: `You filed ${MAX_BUG_REPORTS_PER_DAY} bug reports in the last 24 hours. Add details to an earlier one on the website (Feedback) or try again tomorrow.` },
      };
    }
  }
  const diagnostics =
    body.diagnostics && typeof body.diagnostics === 'object' && !Array.isArray(body.diagnostics)
      ? (body.diagnostics as Record<string, unknown>)
      : {};

  const fallbackTitleSource = diagnostics.error_message || diagnostics.command || '';
  const title = normalizeCliBugTitle(
    body.title || (fallbackTitleSource ? `Failure: ${String(fallbackTitleSource)}` : '')
  );
  if (!title) {
    return {
      httpStatus: 400,
      body: { error: 'Bug report title (at least 3 characters) is required.' },
    };
  }

  const rawPriority = String(body.priority || '').trim().toLowerCase();
  const hasCrashContext = Boolean(diagnostics.error_message || diagnostics.stack || body.error);
  const priority = VALID_PRIORITIES.has(rawPriority)
    ? rawPriority
    : hasCrashContext
      ? 'high'
      : 'medium';

  const description = buildCliBugDescription({
    description: body.description ?? body.notes,
    command: diagnostics.command ?? body.command,
    errorMessage: diagnostics.error_message ?? body.error,
    stack: diagnostics.stack,
    nodeVersion: diagnostics.node_version,
    platform: diagnostics.platform,
    cliVersion: diagnostics.cli_version,
    endpointHost: diagnostics.endpoint_host,
    timestamp: diagnostics.captured_at,
  });

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('full_name, department, position_title, role, is_ceo')
    .eq('id', caller.userId)
    .maybeSingle();

  const submitterName =
    typeof profile?.full_name === 'string' && profile.full_name.trim()
      ? profile.full_name.trim()
      : 'CLI User';
  const submitterRoleTitle =
    typeof profile?.position_title === 'string' && profile.position_title.trim()
      ? profile.position_title.trim()
      : caller.isAdmin
        ? 'Admin'
        : 'Contributor';

  const saved = await saveReport(
    supabaseAdmin,
    {
      kind: 'bug_report',
      title,
      priority,
      department_id: normalizeDepartment(profile?.department),
      submitted_by: caller.userId,
      submitter_name: submitterName,
      submitter_role_title: submitterRoleTitle,
    },
    { sections: [{ label: 'Details', text: description }], context: [] },
    [],
    'id, kind, title, description, priority, status, admin_note, department_id, submitted_by, submitter_name, submitter_role_title, created_at, updated_at',
    description
  );
  if ('error' in saved) return { httpStatus: saved.status, body: { error: saved.error } };
  const inserted = saved.row;
  await supabaseAdmin.rpc?.('announce_feedback', { p_id: inserted.id });

  return {
    httpStatus: 201,
    body: {
      ok: true,
      bug_report: inserted,
    },
  };
}

/** The caller's own bug reports, newest first, with status and admin note (any key, upload-only included). */
export async function listMyCliBugReports(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  callerUserId: string,
  limit = 25
): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  const boundedLimit = Math.min(Math.max(Math.floor(Number(limit) || 25), 1), 100);
  const { data, error } = await supabaseAdmin
    .from('workspace_feedback')
    .select('id, title, priority, status, admin_note, reviewed_at, created_at, updated_at')
    .eq('kind', 'bug_report')
    .eq('submitted_by', callerUserId)
    .order('created_at', { ascending: false })
    .limit(boundedLimit);
  if (error) return { httpStatus: 500, body: { error: error.message || 'Failed to load your bug reports.' } };
  return { httpStatus: 200, body: { ok: true, count: (data ?? []).length, bug_reports: data ?? [] } };
}

/** List CLI bug reports (or all bug reports with includeAll=true) sorted newest first. */
export async function listCliBugReports(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  options: { status?: string | null; limit?: number; includeAll?: boolean }
): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  const boundedLimit = Math.min(Math.max(Math.floor(Number(options.limit) || 25), 1), 100);
  const statusFilter = String(options.status || '').trim().toLowerCase();

  let query = supabaseAdmin
    .from('workspace_feedback')
    .select(
      'id, kind, title, description, priority, status, admin_note, department_id, submitted_by, submitter_name, submitter_role_title, reviewed_at, created_at, updated_at, in_r2, shots'
    )
    .eq('kind', 'bug_report')
    .order('created_at', { ascending: false })
    .limit(boundedLimit);

  if (!options.includeAll) {
    query = query.or(
      `title.ilike.[CLI]%,description.ilike.%${CLI_DIAGNOSTICS_MARKER}%`
    );
  }
  if (statusFilter && statusFilter !== 'all' && VALID_STATUSES.has(statusFilter)) {
    query = query.eq('status', statusFilter);
  }

  const { data, error } = await query;
  if (error) {
    return {
      httpStatus: 500,
      body: { error: error.message || 'Failed to load bug reports.' },
    };
  }

  // deno-lint-ignore no-explicit-any
  const reports = await Promise.all((data ?? []).map(async ({ in_r2, ...row }: any) => {
    const report = in_r2 ? await readReport({ ...row, in_r2 }).catch(() => null) : null;
    return report ? { ...row, description: reportText(report) } : row;
  }));
  return { httpStatus: 200, body: { ok: true, count: reports.length, bug_reports: reports } };
}

/** Admin/CEO update of a CLI bug report's status and resolution note. */
export async function updateCliBugReportStatus(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  caller: { userId: string; isAdmin: boolean },
  body: Record<string, unknown>
): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  if (!caller.isAdmin) {
    return {
      httpStatus: 403,
      body: { error: 'Forbidden: admin or CEO role is required to triage bug reports.' },
    };
  }

  const id = String(body.id || '').trim();
  if (!UUID_REGEX.test(id)) {
    return {
      httpStatus: 400,
      body: { error: 'Valid bug report UUID (id) is required.' },
    };
  }

  const nextStatus = String(body.status || 'resolved').trim().toLowerCase();
  if (!VALID_STATUSES.has(nextStatus)) {
    return {
      httpStatus: 400,
      body: {
        error: `Invalid status "${nextStatus}". Expected one of: open, in_review, planned, in_progress, resolved, closed.`,
      },
    };
  }

  const rawNote = body.admin_note ?? body.notes;
  const adminNote =
    typeof rawNote === 'string' && rawNote.trim()
      ? redactCliSecrets(rawNote.trim()).slice(0, 2000)
      : null;

  const { data, error } = await supabaseAdmin
    .from('workspace_feedback')
    .update({
      status: nextStatus,
      admin_note: adminNote,
      reviewed_by: caller.userId,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select(
      'id, kind, title, priority, status, admin_note, reviewed_at, updated_at'
    )
    .maybeSingle();

  if (error) {
    return {
      httpStatus: 500,
      body: { error: error.message || 'Failed to update bug report status.' },
    };
  }
  if (!data) {
    return {
      httpStatus: 404,
      body: { error: 'Bug report not found.' },
    };
  }

  if (nextStatus === 'resolved') await emptyFeedbackTrash(supabaseAdmin);
  return {
    httpStatus: 200,
    body: {
      ok: true,
      bug_report: data,
    },
  };
}
