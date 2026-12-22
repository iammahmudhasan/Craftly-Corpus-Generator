import { listCliBugReports, listMyCliBugReports, submitCliBugReport, updateCliBugReportStatus } from './cli_bug_reports.ts';
import { createSupabaseCliKeysAdapter } from './cli_keys_adapter.ts';
import { listAdminCliKeys } from './cli_keys_handler.ts';
import { listContributorsSummary, listPublicLeaderboardEntries } from './contributors_summary.ts';
import { type RouteContext } from './route_context.ts';
import { listUploadDiagnostics, submitUploadDiagnostic, updateUploadDiagnosticStatus } from './upload_diagnostics.ts';
import { jsonResponse } from './upload_http.ts';

export async function handleCliKeysList(ctx: RouteContext): Promise<Response> {
  const { caller, supabaseAdmin } = ctx;
  if (caller.authMethod !== 'jwt') {
    return jsonResponse(
      { error: 'Forbidden: CLI keys are listed from a signed-in website session.' },
      403
    );
  }
  const res = await listAdminCliKeys(createSupabaseCliKeysAdapter(supabaseAdmin), {
    callerUserId: caller.userId,
    isAdmin: caller.isAdmin,
  });
  return jsonResponse(res.body, res.httpStatus);
}

export async function handleContributors(ctx: RouteContext): Promise<Response> {
  const { caller, supabaseAdmin } = ctx;
  if (!caller.isAdmin) {
    return jsonResponse({ error: 'Forbidden: contributor directory requires admin role.' }, 403);
  }
  const contributors = await listContributorsSummary(supabaseAdmin);
  return jsonResponse({ contributors });
}

export async function handleLeaderboard(ctx: RouteContext): Promise<Response> {
  const { supabaseAdmin } = ctx;
  const entries = await listPublicLeaderboardEntries(supabaseAdmin);
  return jsonResponse({ entries });
}

export async function handleCliBugReportsList(ctx: RouteContext): Promise<Response> {
  const { url, caller, supabaseAdmin } = ctx;
  if (!caller.isAdmin) return jsonResponse({ error: 'Forbidden: only admins read all bug reports.' }, 403);
  const status = url.searchParams.get('status');
  const limit = Number(url.searchParams.get('limit') || '25');
  const includeAll = url.searchParams.get('all') === '1' || url.searchParams.get('all') === 'true';
  const res = await listCliBugReports(supabaseAdmin, { status, limit, includeAll });
  return jsonResponse(res.body, res.httpStatus);
}

/** POST ?action=cli_bug_reports_mine: the caller's own bug reports (body: {limit?}). */
export async function handleMyCliBugReports(ctx: RouteContext): Promise<Response> {
  const { req, caller, supabaseAdmin } = ctx;
  let limit = 25;
  try {
    const text = (await req.text()).trim();
    if (text) limit = Number((JSON.parse(text) as Record<string, unknown>)?.limit) || 25;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }
  const res = await listMyCliBugReports(supabaseAdmin, caller.userId, limit);
  return jsonResponse(res.body, res.httpStatus);
}

export async function handleCliBugReportSubmit(ctx: RouteContext): Promise<Response> {
  const { req, action, caller, supabaseAdmin } = ctx;
  let bodyParams: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        bodyParams = parsed as Record<string, unknown>;
      }
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const res =
    action === 'cli_bug_report'
      ? await submitCliBugReport(supabaseAdmin, caller, bodyParams)
      : await updateCliBugReportStatus(supabaseAdmin, caller, bodyParams);
  return jsonResponse(res.body, res.httpStatus);
}

export async function handleUploadDiagnosticsList(ctx: RouteContext): Promise<Response> {
  const { url, caller, supabaseAdmin } = ctx;
  const res = await listUploadDiagnostics(supabaseAdmin, caller, {
    status: url.searchParams.get('status'),
    stage: url.searchParams.get('stage'),
    source: url.searchParams.get('source'),
    limit: Number(url.searchParams.get('limit') || '30'),
  });
  return jsonResponse(res.body, res.httpStatus);
}

export async function handleUploadDiagnosticsWrite(ctx: RouteContext): Promise<Response> {
  const { req, action, caller, supabaseAdmin } = ctx;
  let bodyParams: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        bodyParams = parsed as Record<string, unknown>;
      }
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const res =
    action === 'upload_diagnostics_report'
      ? await submitUploadDiagnostic(supabaseAdmin, caller, bodyParams)
      : await updateUploadDiagnosticStatus(supabaseAdmin, caller, bodyParams);
  return jsonResponse(res.body, res.httpStatus);
}
