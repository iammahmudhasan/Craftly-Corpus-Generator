import { supabase, supabaseUrl } from '../../lib/supabase';
import { startChangePoller } from '../../lib/changePoller';
import { computeClientDiagnosticFingerprint } from './uploadDiagnostics.model';
import type {
  GroupedFailurePayload,
  UploadDiagnosticRow,
  UploadDiagnosticStatus,
} from './uploadDiagnostics.types';
import { askServer } from '../../lib/askServer';

const DIAGNOSTIC_SELECT =
  'id, fingerprint, user_id, contributor_name, contributor_email, source, stage, error_code, file_name, file_size_bytes, file_sha256, batch_id, case_id, error_message, failed_count, occurrence_count, sample_items, diagnostics, status, resolution_note, resolved_by, resolved_at, first_seen_at, last_seen_at, created_at, updated_at';

/**
 * Fast-path fire-and-forget grouped failure reporter.
 * Uses direct Postgres RPC first (~40ms, atomic dedupe, zero Edge cold start),
 * falling back to Edge Function / RLS insert only if needed.
 */
export async function sendUploadDiagnosticGroups(
  groups: GroupedFailurePayload[],
  accessToken: string,
  userId: string,
  reportedKeys: Set<string>
): Promise<void> {
  if (groups.length === 0 || !supabaseUrl || !userId) return;
  const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/corpus-upload?action=upload_diagnostics_report`;

  for (const group of groups.slice(0, 6)) {
    for (const k of group.itemKeys) reportedKeys.add(k);
    try {
      const fingerprint = await computeClientDiagnosticFingerprint(
        group.stage,
        group.errorCode,
        group.errorMessage
      );
      const { error: rpcErr } = await supabase.rpc('report_own_upload_diagnostic', {
        p_fingerprint: fingerprint,
        p_source: group.source,
        p_stage: group.stage,
        p_error_code: group.errorCode,
        p_file_name: group.fileName,
        p_file_size_bytes: group.fileSizeBytes,
        p_file_sha256: group.fileSha256,
        p_batch_id: group.batchId,
        p_case_id: group.caseId,
        p_error_message: group.errorMessage,
        p_failed_count: group.failedCount,
        p_sample_items: group.sampleItems,
        p_diagnostics: group.diagnostics,
      });

      if (!rpcErr) continue;

      if (accessToken) {
        const res = await askServer(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            source: group.source,
            stage: group.stage,
            error_code: group.errorCode,
            file_name: group.fileName,
            file_size_bytes: group.fileSizeBytes,
            file_sha256: group.fileSha256,
            batch_id: group.batchId,
            case_id: group.caseId,
            error_message: group.errorMessage,
            failed_count: group.failedCount,
            sample_items: group.sampleItems,
            diagnostics: group.diagnostics,
          }),
        });
        if (res.ok) continue;
      }

      await supabase.from('upload_diagnostics').insert({
        fingerprint,
        user_id: userId,
        source: group.source,
        stage: group.stage,
        error_code: group.errorCode,
        file_name: group.fileName,
        file_size_bytes: group.fileSizeBytes,
        file_sha256: group.fileSha256,
        batch_id: group.batchId,
        case_id: group.caseId,
        error_message: group.errorMessage,
        failed_count: group.failedCount,
        sample_items: group.sampleItems,
        diagnostics: group.diagnostics,
      });
    } catch {
      // Telemetry must never fail or interrupt user upload UX
    }
  }
}

/** Fetch recent upload diagnostics plus live open-issue count for admins. */
export async function fetchUploadDiagnostics(params: {
  status?: UploadDiagnosticStatus | 'all';
  limit?: number;
}): Promise<{ rows: UploadDiagnosticRow[]; openCount: number; error: string | null }> {
  const limit = Math.min(Math.max(params.limit ?? 30, 1), 100);
  const status = params.status ?? 'open';

  let listQuery = supabase
    .from('upload_diagnostics')
    .select(DIAGNOSTIC_SELECT)
    .order('last_seen_at', { ascending: false })
    .limit(limit);

  if (status !== 'all') {
    listQuery = listQuery.eq('status', status);
  }

  const openQuery = supabase
    .from('upload_diagnostics')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'open');

  const [{ data, error }, { count: openCount }] = await Promise.all([listQuery, openQuery]);
  if (error) {
    return { rows: [], openCount: 0, error: error.message };
  }

  return {
    rows: (data ?? []) as UploadDiagnosticRow[],
    openCount: typeof openCount === 'number' ? openCount : 0,
    error: null,
  };
}

/** Admin action to mark a diagnostic group open, resolved, or ignored. */
export async function updateUploadDiagnosticStatus(params: {
  id: string;
  status: UploadDiagnosticStatus;
  resolvedBy: string;
  resolutionNote?: string;
}): Promise<{ row: UploadDiagnosticRow | null; error: string | null }> {
  const nextStatus = params.status;
  const payload: Record<string, unknown> = {
    status: nextStatus,
    resolved_by: nextStatus === 'open' ? null : params.resolvedBy,
    resolved_at: nextStatus === 'open' ? null : new Date().toISOString(),
  };
  if (params.resolutionNote !== undefined) {
    payload.resolution_note = params.resolutionNote.trim().slice(0, 1000) || null;
  }

  const { data, error } = await supabase
    .from('upload_diagnostics')
    .update(payload)
    .eq('id', params.id)
    .select(DIAGNOSTIC_SELECT)
    .maybeSingle();

  if (error) {
    return { row: null, error: error.message };
  }
  return { row: (data ?? null) as UploadDiagnosticRow | null, error: null };
}

/** Bulk-resolve multiple open upload diagnostic groups in one query. */
export async function resolveUploadDiagnosticsBatch(params: {
  ids: string[];
  resolvedBy: string;
  resolutionNote?: string;
}): Promise<{ error: string | null }> {
  const uniqueIds = Array.from(new Set(params.ids.filter(Boolean)));
  if (uniqueIds.length === 0) return { error: null };

  const { error } = await supabase
    .from('upload_diagnostics')
    .update({
      status: 'resolved',
      resolved_by: params.resolvedBy,
      resolved_at: new Date().toISOString(),
      ...(params.resolutionNote !== undefined
        ? { resolution_note: params.resolutionNote.trim().slice(0, 1000) || null }
        : {}),
    })
    .in('id', uniqueIds);

  return { error: error ? error.message : null };
}

/** Says when the open reports changed. Asked for now and then, like the uploads: each report was once pushed to every admin page. */
export function subscribeToUploadDiagnostics(onChange: () => void): () => void {
  return startChangePoller({
    readMarker: async () => {
      const { data, count, error } = await supabase
        .from('upload_diagnostics')
        .select('last_seen_at', { count: 'exact' })
        .eq('status', 'open')
        .order('last_seen_at', { ascending: false })
        .limit(1);
      return error ? null : `${count ?? 0}:${data?.[0]?.last_seen_at ?? ''}`;
    },
    onChange,
    minIntervalMs: 25_000,
    maxIntervalMs: 40_000,
  });
}
