-- Upload diagnostics: keep the open list for real problems.
-- Most open rows were upload-rule rejections: the gate refused a ZIP, the contributor saw
-- the reason, fixed it and uploaded successfully. Those are now resolved automatically
-- as soon as the same contributor gets an upload in. Rule rejections from someone who
-- never gets an upload in stay open (they are stuck), and system errors (storage,
-- commit, network, unexpected server errors) are never auto-resolved.

-- 'content' = the upload rules refused the ZIP (new rows carry diagnostics.kind);
-- older rows are judged by where they came from.
CREATE OR REPLACE FUNCTION private.is_content_diagnostic(
  p_source TEXT,
  p_stage TEXT,
  p_error_code TEXT,
  p_diagnostics JSONB
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_diagnostics->>'kind' IN ('content', 'system') THEN p_diagnostics->>'kind' = 'content'
    WHEN p_error_code IN ('invalid_archive', 'intake_error') THEN true
    WHEN p_source = 'cli' AND jsonb_typeof(p_diagnostics->'defects') = 'array'
      AND jsonb_array_length(p_diagnostics->'defects') > 0 THEN true
    WHEN p_source = 'web' AND p_stage = 'preflight'
      AND COALESCE(p_error_code, '') NOT IN ('network_timeout', 'session_expired') THEN true
    ELSE false
  END;
$$;
REVOKE ALL ON FUNCTION private.is_content_diagnostic(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- After uploads are inserted: resolve that contributor's earlier open rule rejections.
-- Never blocks an upload: any error here is swallowed.
CREATE OR REPLACE FUNCTION private.autoresolve_content_diagnostics()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  BEGIN
    UPDATE public.upload_diagnostics d
    SET status = 'resolved',
        resolved_at = now(),
        resolution_note = 'Auto-resolved: the upload rules refused this ZIP and showed the contributor why; they uploaded successfully afterwards.',
        updated_at = now()
    FROM (
      SELECT n.uploaded_by, max(n.created_at) AS at
      FROM new_rows n
      WHERE n.uploaded_by IS NOT NULL
      GROUP BY n.uploaded_by
    ) u
    WHERE d.user_id = u.uploaded_by
      AND d.status = 'open'
      AND d.last_seen_at <= u.at
      AND private.is_content_diagnostic(d.source, d.stage, d.error_code, d.diagnostics);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.autoresolve_content_diagnostics() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_corpus_uploads_autoresolve_diagnostics ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_autoresolve_diagnostics
  AFTER INSERT ON public.corpus_uploads
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION private.autoresolve_content_diagnostics();

-- Rows already open: the same rule, against uploads made after each was last seen.
UPDATE public.upload_diagnostics d
SET status = 'resolved',
    resolved_at = now(),
    resolution_note = 'Auto-resolved: the upload rules refused this ZIP and showed the contributor why; they uploaded successfully afterwards.',
    updated_at = now()
WHERE d.status = 'open'
  AND private.is_content_diagnostic(d.source, d.stage, d.error_code, d.diagnostics)
  AND EXISTS (
    SELECT 1 FROM public.corpus_uploads c
    WHERE c.uploaded_by = d.user_id AND c.created_at >= d.last_seen_at
  );
