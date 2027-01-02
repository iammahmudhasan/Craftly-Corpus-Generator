-- The server reads every upload itself, also those from before 19 December 2026 (docs/decisions/0084). Until then only
-- the page of the uploader had looked at them. Safe to run twice.
SET lock_timeout = '3s';

ALTER TABLE public.corpus_upload_screens DROP CONSTRAINT IF EXISTS corpus_upload_screens_via_check;
ALTER TABLE public.corpus_upload_screens ADD CONSTRAINT corpus_upload_screens_via_check CHECK (via IN ('finalize', 'sweep', 'old')) NOT VALID;
ALTER TABLE public.corpus_upload_screens VALIDATE CONSTRAINT corpus_upload_screens_via_check;

-- Those the sweep of new uploads does not list. What can be used for training comes first; an error is tried again in an hour.
CREATE OR REPLACE FUNCTION public.list_unchecked_old_uploads(p_limit INTEGER DEFAULT 20)
RETURNS TABLE (
  id UUID, uploaded_by UUID, storage_path TEXT, sha256 TEXT, file_size_bytes BIGINT,
  original_filename TEXT, batch_id UUID, corpus_seq INTEGER
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT u.id, u.uploaded_by, u.storage_path, u.sha256, u.file_size_bytes, u.original_filename, u.batch_id, u.corpus_seq
  FROM public.corpus_uploads u
  WHERE u.created_at < TIMESTAMPTZ '2026-12-19 15:00:00+00'
    AND NOT u.is_trashed
    AND u.status <> 'failed'
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_upload_screens s
      WHERE s.upload_id = u.id AND (s.outcome <> 'error' OR s.screened_at > now() - interval '1 hour')
    )
  ORDER BY (u.format_version IS NULL), u.created_at
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
$$;
REVOKE ALL ON FUNCTION public.list_unchecked_old_uploads(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_unchecked_old_uploads(INTEGER) TO service_role;

-- Ten thousand archives, twenty a minute: this job asks for them and takes itself away when none is left. One that comes
-- back later, out of the trash for example, is found by the run that upload-server-screen makes every ten minutes.
DO $$
DECLARE
  v_call TEXT;
  v_left CONSTANT TEXT := 'EXISTS (SELECT 1 FROM public.list_unchecked_old_uploads(1))';
  -- Never next to a run of upload-server-screen, which would take the same ones.
  v_free CONSTANT TEXT := 'extract(minute FROM now())::INT % 10 <> 1 AND NOT EXISTS (SELECT 1 FROM public.list_unscreened_corpus_uploads(''2026-12-19T15:00:00Z'', 1))';
BEGIN
  IF to_regclass('cron.job') IS NULL OR NOT EXISTS (SELECT 1 FROM public.list_unchecked_old_uploads(1)) THEN
    RETURN;
  END IF;
  SELECT rtrim(split_part(c.command, E'\nWHERE extract(minute', 1), E' ;\n\r\t') INTO v_call FROM cron.job c WHERE c.jobname = 'upload-server-screen';
  IF v_call LIKE '%action=screen_uploads%' THEN
    PERFORM cron.schedule('old-upload-check', '* * * * *',
      format(E'%s\nWHERE %s\n  AND %s;\nSELECT cron.unschedule(''old-upload-check'') WHERE NOT %s;', v_call, v_left, v_free, v_left));
  END IF;
END;
$$;
RESET lock_timeout;
