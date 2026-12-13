-- ============================================================================
-- 19. Instant Browser Upload Failure Capture RPC (No Edge Cold-Start Wait)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.report_own_upload_diagnostic(
  p_fingerprint TEXT,
  p_source TEXT,
  p_stage TEXT,
  p_error_code TEXT,
  p_file_name TEXT,
  p_file_size_bytes BIGINT,
  p_file_sha256 TEXT,
  p_batch_id TEXT,
  p_case_id TEXT,
  p_error_message TEXT,
  p_failed_count INTEGER DEFAULT 1,
  p_sample_items JSONB DEFAULT '[]'::jsonb,
  p_diagnostics JSONB DEFAULT '{}'::jsonb
)
RETURNS public.upload_diagnostics
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (select auth.uid());
  v_name TEXT := 'Member';
  v_email TEXT := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to report upload diagnostics'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    COALESCE(NULLIF(trim(full_name), ''), 'Member'),
    NULLIF(trim(email), '')
  INTO v_name, v_email
  FROM public.profiles
  WHERE id = v_uid;

  RETURN public.upsert_upload_diagnostic(
    p_fingerprint,
    v_uid,
    COALESCE(v_name, 'Member'),
    v_email,
    COALESCE(NULLIF(trim(p_source), ''), 'web'),
    COALESCE(NULLIF(trim(p_stage), ''), 'preflight'),
    p_error_code,
    COALESCE(NULLIF(trim(p_file_name), ''), 'corpus.zip'),
    p_file_size_bytes,
    p_file_sha256,
    p_batch_id,
    p_case_id,
    p_error_message,
    COALESCE(p_failed_count, 1),
    COALESCE(p_sample_items, '[]'::jsonb),
    COALESCE(p_diagnostics, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_own_upload_diagnostic(
  TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_own_upload_diagnostic(
  TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB
) TO authenticated, service_role;
