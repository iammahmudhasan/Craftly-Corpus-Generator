-- Upload diagnostics: a sweep backs up the auto-resolve trigger.
--
-- On 2026-12-20, 14 open rule rejections belonged to contributors who had uploaded
-- successfully afterwards (website batches at 2026-12-19 15:28, 22:43, 2026-12-20
-- 00:37 and 05:23), so the AFTER INSERT trigger should have resolved them. Its logic
-- resolves them when replayed by hand, but the trigger swallows every error, so the
-- failure left no trace. Now:
--   1. the trigger still never fails an upload, but logs a WARNING with the error;
--   2. private.sweep_content_diagnostics() applies the same rule to every open row;
--   3. cron diagnostics-autoresolve-sweep runs it every 10 minutes, and once now.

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
    RAISE WARNING 'autoresolve_content_diagnostics skipped: % (SQLSTATE %)', SQLERRM, SQLSTATE;
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.autoresolve_content_diagnostics() FROM PUBLIC, anon, authenticated;

-- Resolves every open rule rejection whose contributor has uploaded successfully since
-- it was last seen. Same rule as the trigger; safe to run any number of times.
CREATE OR REPLACE FUNCTION private.sweep_content_diagnostics()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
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
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION private.sweep_content_diagnostics() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule('diagnostics-autoresolve-sweep') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'diagnostics-autoresolve-sweep');
SELECT cron.schedule(
  'diagnostics-autoresolve-sweep',
  '4-59/10 * * * *',
  $job$SELECT private.sweep_content_diagnostics();$job$
);

SELECT private.sweep_content_diagnostics();
