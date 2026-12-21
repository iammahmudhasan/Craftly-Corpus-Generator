// Server-side screen of website uploads (security audit F1).
//
// The browser screens r12.1-zip/1 archives before it commits them, but a
// signed-in account can skip the browser. The pg_cron job `upload-server-screen`
// calls action=screen_uploads every 5 minutes; each run downloads a few uploads
// the server has not screened, runs the same screenR12Archive the direct API
// upload uses, checks the stored SHA-256, and records the result in
// corpus_upload_screens. A rejection is reported to admins as a system
// diagnostic (`server_screen_rejected`); it does not change the upload yet.
import { archiveStorage } from '../_shared/archive_storage.ts';
import { screenR12Archive } from './r12_worker.ts';
import { IntakeError, sha256Hex } from './static_worker.ts';
import { captureServerUploadFailure } from './upload_diagnostics.ts';

export const SCREEN_MAX_BYTES = 6 * 1024 * 1024;
/** Uploads committed from this release on are screened; older ones were grandfathered. */
export const SCREEN_SINCE = '2026-12-19T15:00:00Z';
export const SCREEN_BATCH = 5;
const SCREEN_BUDGET_MS = 60_000;

export interface ScreenRow {
  id: string;
  uploaded_by: string;
  storage_path: string;
  sha256: string | null;
  file_size_bytes: number | null;
  original_filename: string | null;
  batch_id: string | null;
  corpus_seq: number | null;
  /** Commit time; the screen applies the rules in force then, not the rules of the sweep. */
  created_at: string | null;
}

export type ScreenOutcome = 'passed' | 'rejected' | 'error';

const clip = (s: string) => s.slice(0, 500);

// deno-lint-ignore no-explicit-any
export async function screenStoredUpload(admin: any, row: ScreenRow): Promise<ScreenOutcome> {
  const via = 'sweep';
  let outcome: ScreenOutcome = 'passed';
  let reason: string | null = null;
  let serverSha: string | null = null;
  let matches: boolean | null = null;
  try {
    if (Number(row.file_size_bytes || 0) > SCREEN_MAX_BYTES) {
      outcome = 'rejected';
      reason = `archive is larger than the ${SCREEN_MAX_BYTES} byte screening limit`;
    } else {
      const { data: blob, error } = await archiveStorage(admin).download(row.storage_path);
      if (error || !blob) {
        outcome = 'error';
        reason = clip(`download failed: ${error?.message ?? 'object missing'}`);
      } else {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        serverSha = await sha256Hex(bytes);
        matches = row.sha256 ? row.sha256.toLowerCase() === serverSha : null;
        try {
          const madeAt = row.created_at ? Date.parse(row.created_at) : NaN;
          const screened = await screenR12Archive(bytes, SCREEN_MAX_BYTES, Number.isFinite(madeAt) ? { rulesAt: madeAt } : undefined);
          // Keys the server computed itself; null when the browser sent the same ones at commit.
          const { data: templated, error: shapeError } = await admin.rpc('record_case_shapes', { p_upload_id: row.id, p_keys: screened.summary?.shape_keys ?? null });
          if (shapeError) console.error('[corpus-upload] record_case_shapes failed:', shapeError.message);
          if (typeof templated === 'string' && templated) {
            outcome = 'rejected';
            reason = clip(templated);
          }
        } catch (err) {
          if (!(err instanceof IntakeError)) throw err;
          outcome = 'rejected';
          reason = clip(err.message);
        }
        if (outcome === 'passed' && matches === false) {
          outcome = 'rejected';
          reason = 'the stored SHA-256 does not match the archive';
        }
      }
    }
  } catch (err) {
    outcome = 'error';
    reason = clip(err instanceof Error ? err.message : String(err));
  }

  await admin.from('corpus_upload_screens').upsert(
    {
      upload_id: row.id,
      screened_at: new Date().toISOString(),
      via,
      outcome,
      reason,
      server_sha256: serverSha,
      sha256_matches: matches,
    },
    { onConflict: 'upload_id' }
  );

  if (outcome === 'rejected') {
    await captureServerUploadFailure(admin, { userId: row.uploaded_by, isAdmin: false }, {
      source: 'server',
      stage: 'finalize',
      errorCode: 'server_screen_rejected',
      fileName: row.original_filename,
      fileSizeBytes: row.file_size_bytes,
      fileSha256: serverSha,
      batchId: row.batch_id,
      errorMessage: `The server screen rejected an upload the website accepted: ${reason}`,
      diagnostics: { kind: 'system', upload_id: row.id, corpus_seq: row.corpus_seq, via },
    });
  }
  return outcome;
}

/** One cron run: screen up to SCREEN_BATCH unscreened uploads, one at a time. */
// deno-lint-ignore no-explicit-any
export async function sweepUnscreenedUploads(admin: any): Promise<Record<string, unknown>> {
  const started = Date.now();
  const { data, error } = await admin.rpc('list_unscreened_corpus_uploads', { p_since: SCREEN_SINCE, p_limit: SCREEN_BATCH });
  if (error) return { ok: false, error: error.message };
  const counts: Record<ScreenOutcome, number> = { passed: 0, rejected: 0, error: 0 };
  for (const row of (data ?? []) as ScreenRow[]) {
    if (Date.now() - started > SCREEN_BUDGET_MS) break;
    counts[await screenStoredUpload(admin, row)] += 1;
  }
  return { ok: true, screened: counts.passed + counts.rejected + counts.error, ...counts };
}
