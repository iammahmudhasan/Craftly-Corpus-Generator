// Server-side screen of website uploads (security audit F1).
//
// The browser screens r12.1-zip/1 archives before it commits them, but a
// signed-in account can skip the browser. The pg_cron job `upload-server-screen`
// calls action=screen_uploads every minute; each run downloads a few uploads
// the server has not screened, runs the same screenR12Archive the direct API
// upload uses, checks the stored SHA-256, and records the result in
// corpus_upload_screens. A rejection is reported to admins as a system
// diagnostic (`server_screen_rejected`) and the upload leaves the corpus: its status
// becomes 'failed' (hold_rejected_upload, docs/decisions/0023). Nothing is deleted.
import { archiveStorage } from '../_shared/archive_storage.ts';
import { sweepOldUploads } from './old_upload_check.ts';
import { screenR12Archive } from './r12_worker.ts';
import { IntakeError, sha256Hex } from './static_worker.ts';
import { captureServerUploadFailure } from './upload_diagnostics.ts';

export const SCREEN_MAX_BYTES = 6 * 1024 * 1024;
/** Uploads committed from this release on are screened; older ones get the check in old_upload_check.ts. */
export const SCREEN_SINCE = '2026-12-19T15:00:00Z';
/** A run has two seconds of processor time; the fourth archive of 0.5 MB went over it (23 December, status 546). */
export const SCREEN_BATCH = 2;
/** Two archives of 0.9 MB together went over it as well (1 January, status 546): the second one then waits for the next minute. */
export const SCREEN_RUN_BYTES = 700 * 1024;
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

  // Hold first: if that fails, the result is 'error', so the upload stays out of training and is tried again.
  let held = false;
  if (outcome === 'rejected') {
    const { data: hold, error: holdError } = await admin.rpc('hold_rejected_upload', { p_upload_id: row.id });
    if (holdError || hold === 'paused') {
      outcome = 'error';
      reason = clip(`${holdError ? `not held (${holdError.message})` : 'not held (30 holds in 24 hours; check the upload rules)'}: ${reason}`);
    }
    held = hold === 'held';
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

  if (held) {
    const { error: noticeError } = await admin.rpc('record_user_notifications', {
      p_user_ids: [row.uploaded_by],
      p_kind: 'upload_held',
      p_title: `Upload #${row.corpus_seq ?? ''} needs a fix`,
      p_body: `The server's check refused ${row.original_filename ?? 'this archive'}, so it does not count for now. Fix it and upload it again. ${reason}`,
      p_url: '/#corpus-generator',
      p_tag: `upload-held-${row.id}`,
      p_dedupe_hours: 0,
    });
    if (noticeError) console.error('[corpus-upload] held notice failed:', noticeError.message);
  }

  if (outcome === 'rejected' || reason?.startsWith('not held')) {
    await captureServerUploadFailure(admin, { userId: row.uploaded_by, isAdmin: false }, {
      source: 'server',
      // The hourly health check counts open 'finalize' entries as system errors.
      stage: outcome === 'rejected' ? 'preflight' : 'finalize',
      errorCode: 'server_screen_rejected',
      fileName: row.original_filename,
      fileSizeBytes: row.file_size_bytes,
      fileSha256: serverSha,
      batchId: row.batch_id,
      errorMessage: `The server screen rejected an upload the website accepted: ${reason}`,
      // Held: the contributor's to fix, and resolved when they upload again. Not held: ours.
      diagnostics: { kind: outcome === 'rejected' ? 'content' : 'system', upload_id: row.id, corpus_seq: row.corpus_seq, via },
    });
  }
  return outcome;
}

/**
 * A run that the platform stops leaves no result, and the same archive would be first in line every
 * minute, with all later uploads behind it. So it is written down as 'error' before the work starts:
 * tried again in an hour, out of training until then.
 */
// deno-lint-ignore no-explicit-any
async function markStarted(admin: any, uploadId: string): Promise<void> {
  const { error } = await admin.from('corpus_upload_screens').upsert(
    { upload_id: uploadId, screened_at: new Date().toISOString(), via: 'sweep', outcome: 'error', reason: 'the check did not finish' },
    { onConflict: 'upload_id' }
  );
  if (error) console.error('[corpus-upload] screen start not recorded:', error.message);
}

/** One cron run: screen up to SCREEN_BATCH unscreened uploads, one at a time. With none waiting, older ones. */
// deno-lint-ignore no-explicit-any
export async function sweepUnscreenedUploads(admin: any): Promise<Record<string, unknown>> {
  const started = Date.now();
  const { data, error } = await admin.rpc('list_unscreened_corpus_uploads', { p_since: SCREEN_SINCE, p_limit: SCREEN_BATCH });
  if (error) return { ok: false, error: error.message };
  if (!data?.length) {
    const old = await sweepOldUploads(admin);
    return { ok: true, screened: 0, passed: 0, rejected: 0, error: 0, old };
  }
  const counts: Record<ScreenOutcome, number> = { passed: 0, rejected: 0, error: 0 };
  let bytes = 0;
  for (const row of (data ?? []) as ScreenRow[]) {
    bytes += Number(row.file_size_bytes || 0);
    const screened = counts.passed + counts.rejected + counts.error;
    if (screened && (bytes > SCREEN_RUN_BYTES || Date.now() - started > SCREEN_BUDGET_MS)) break;
    await markStarted(admin, row.id);
    counts[await screenStoredUpload(admin, row)] += 1;
  }
  return { ok: true, screened: counts.passed + counts.rejected + counts.error, ...counts };
}
