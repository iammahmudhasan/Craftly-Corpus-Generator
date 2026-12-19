-- Server-side screening of website uploads (security audit, finding F1).
--
-- Website uploads were screened only in the browser: a signed-in account could
-- insert corpus_uploads rows directly through the REST API, and the
-- submit_corpus_uploads_batch RPC took hashes, format_version and r12_summary
-- from the client. This migration:
--   1. drops the direct-INSERT policy (the website commits through the RPC);
--   2. adds corpus_upload_screens, where corpus-upload records the server's own
--      r12.1-zip/1 screen and SHA-256 of every upload since this release
--      (finalize, plus a sweeper in the staged-upload-recovery cron).
-- Results live in their own table so corpus_uploads gets no extra writes,
-- triggers or Realtime events. A rejection is recorded and reported to admins;
-- it does not yet change the upload's status.

SET lock_timeout = '3s';

DROP POLICY IF EXISTS "Contributors can insert their own uploads" ON public.corpus_uploads;

CREATE TABLE IF NOT EXISTS public.corpus_upload_screens (
  upload_id UUID PRIMARY KEY REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  screened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  via TEXT NOT NULL CHECK (via IN ('finalize', 'sweep')),
  outcome TEXT NOT NULL CHECK (outcome IN ('passed', 'rejected', 'error')),
  reason TEXT,
  server_sha256 TEXT CHECK (server_sha256 IS NULL OR server_sha256 ~ '^[0-9a-f]{64}$'),
  sha256_matches BOOLEAN
);
CREATE INDEX IF NOT EXISTS idx_corpus_upload_screens_outcome
  ON public.corpus_upload_screens (outcome, screened_at DESC);

ALTER TABLE public.corpus_upload_screens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_upload_screens FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.corpus_upload_screens TO authenticated;
DROP POLICY IF EXISTS "Admins read upload screens" ON public.corpus_upload_screens;
CREATE POLICY "Admins read upload screens" ON public.corpus_upload_screens
  FOR SELECT TO authenticated
  USING ((SELECT private.is_current_user_admin()));

-- Uploads since p_since that the server has not screened yet (errors retried after an hour).
CREATE OR REPLACE FUNCTION public.list_unscreened_corpus_uploads(p_since TIMESTAMPTZ, p_limit INTEGER DEFAULT 5)
RETURNS TABLE (
  id UUID, uploaded_by UUID, storage_path TEXT, sha256 TEXT, file_size_bytes BIGINT,
  original_filename TEXT, batch_id UUID, corpus_seq INTEGER
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT u.id, u.uploaded_by, u.storage_path, u.sha256, u.file_size_bytes,
         u.original_filename, u.batch_id, u.corpus_seq
  FROM public.corpus_uploads u
  WHERE u.created_at >= p_since
    AND u.created_at < now() - interval '10 minutes'
    AND NOT u.is_trashed
    AND u.status <> 'failed'
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_upload_screens s
      WHERE s.upload_id = u.id
        AND (s.outcome <> 'error' OR s.screened_at > now() - interval '1 hour')
    )
  ORDER BY u.created_at
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 5), 1), 25);
$$;
REVOKE ALL ON FUNCTION public.list_unscreened_corpus_uploads(TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_unscreened_corpus_uploads(TIMESTAMPTZ, INTEGER) TO service_role;

-- Every 5 minutes corpus-upload screens a few unscreened uploads (action=screen_uploads).
SELECT cron.unschedule('upload-server-screen') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'upload-server-screen');
SELECT cron.schedule(
  'upload-server-screen',
  '1-59/5 * * * *',
  $job$SELECT net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/corpus-upload?action=screen_uploads',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-recovery-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'staged_recovery_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );$job$
);
