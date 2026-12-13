-- ============================================================================
-- 18. Automated Upload Failure Diagnostics Pipeline (Web, CLI, and Server)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.upload_diagnostics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint TEXT NOT NULL CHECK (char_length(fingerprint) BETWEEN 6 AND 128),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contributor_name TEXT NOT NULL DEFAULT 'Member' CHECK (char_length(contributor_name) <= 160),
  contributor_email TEXT CHECK (contributor_email IS NULL OR char_length(contributor_email) <= 256),
  source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'cli', 'server')),
  stage TEXT NOT NULL CHECK (
    stage IN ('prepare', 'preflight', 'storage', 'db_commit', 'finalize', 'cli_upload')
  ),
  error_code TEXT CHECK (error_code IS NULL OR char_length(error_code) <= 80),
  file_name TEXT NOT NULL DEFAULT 'corpus.zip' CHECK (char_length(file_name) <= 260),
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  file_sha256 TEXT CHECK (file_sha256 IS NULL OR char_length(file_sha256) <= 128),
  batch_id TEXT CHECK (batch_id IS NULL OR char_length(batch_id) <= 128),
  case_id TEXT CHECK (case_id IS NULL OR char_length(case_id) <= 128),
  error_message TEXT NOT NULL CHECK (
    char_length(trim(error_message)) >= 1 AND char_length(error_message) <= 4000
  ),
  failed_count INTEGER NOT NULL DEFAULT 1 CHECK (failed_count >= 1),
  occurrence_count INTEGER NOT NULL DEFAULT 1 CHECK (occurrence_count >= 1),
  sample_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  diagnostics JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'ignored')),
  resolution_note TEXT CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 1000),
  resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_upload_diagnostics_status_last_seen
  ON public.upload_diagnostics (status, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_upload_diagnostics_user_last_seen
  ON public.upload_diagnostics (user_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_upload_diagnostics_resolved_by
  ON public.upload_diagnostics (resolved_by)
  WHERE resolved_by IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_upload_diagnostics_open_user_fingerprint
  ON public.upload_diagnostics (user_id, fingerprint)
  WHERE status = 'open';

CREATE OR REPLACE FUNCTION public.touch_upload_diagnostics_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_upload_diagnostics_updated_at
  BEFORE UPDATE ON public.upload_diagnostics
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_upload_diagnostics_updated_at();

CREATE OR REPLACE FUNCTION public.upsert_upload_diagnostic(
  p_fingerprint TEXT,
  p_user_id UUID,
  p_contributor_name TEXT,
  p_contributor_email TEXT,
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
  v_row public.upload_diagnostics;
  v_failed_inc INTEGER := GREATEST(COALESCE(p_failed_count, 1), 1);
BEGIN
  INSERT INTO public.upload_diagnostics (
    fingerprint,
    user_id,
    contributor_name,
    contributor_email,
    source,
    stage,
    error_code,
    file_name,
    file_size_bytes,
    file_sha256,
    batch_id,
    case_id,
    error_message,
    failed_count,
    occurrence_count,
    sample_items,
    diagnostics,
    status,
    first_seen_at,
    last_seen_at
  )
  VALUES (
    p_fingerprint,
    p_user_id,
    COALESCE(NULLIF(trim(p_contributor_name), ''), 'Member'),
    NULLIF(trim(p_contributor_email), ''),
    p_source,
    p_stage,
    NULLIF(trim(p_error_code), ''),
    COALESCE(NULLIF(trim(p_file_name), ''), 'corpus.zip'),
    p_file_size_bytes,
    NULLIF(trim(p_file_sha256), ''),
    NULLIF(trim(p_batch_id), ''),
    NULLIF(trim(p_case_id), ''),
    p_error_message,
    v_failed_inc,
    1,
    COALESCE(p_sample_items, '[]'::jsonb),
    COALESCE(p_diagnostics, '{}'::jsonb),
    'open',
    now(),
    now()
  )
  ON CONFLICT (user_id, fingerprint) WHERE status = 'open'
  DO UPDATE SET
    contributor_name = COALESCE(NULLIF(trim(EXCLUDED.contributor_name), ''), public.upload_diagnostics.contributor_name),
    contributor_email = COALESCE(EXCLUDED.contributor_email, public.upload_diagnostics.contributor_email),
    source = EXCLUDED.source,
    stage = EXCLUDED.stage,
    error_code = COALESCE(EXCLUDED.error_code, public.upload_diagnostics.error_code),
    file_name = COALESCE(NULLIF(trim(EXCLUDED.file_name), ''), public.upload_diagnostics.file_name),
    file_size_bytes = COALESCE(EXCLUDED.file_size_bytes, public.upload_diagnostics.file_size_bytes),
    file_sha256 = COALESCE(EXCLUDED.file_sha256, public.upload_diagnostics.file_sha256),
    batch_id = COALESCE(EXCLUDED.batch_id, public.upload_diagnostics.batch_id),
    case_id = COALESCE(EXCLUDED.case_id, public.upload_diagnostics.case_id),
    error_message = EXCLUDED.error_message,
    failed_count = public.upload_diagnostics.failed_count + v_failed_inc,
    occurrence_count = public.upload_diagnostics.occurrence_count + 1,
    sample_items = CASE
      WHEN jsonb_array_length(COALESCE(EXCLUDED.sample_items, '[]'::jsonb)) > 0
        THEN EXCLUDED.sample_items
      ELSE public.upload_diagnostics.sample_items
    END,
    diagnostics = public.upload_diagnostics.diagnostics || COALESCE(EXCLUDED.diagnostics, '{}'::jsonb),
    last_seen_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_upload_diagnostic(
  TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_upload_diagnostic(
  TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB
) TO service_role;

ALTER TABLE public.upload_diagnostics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.upload_diagnostics FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.upload_diagnostics TO authenticated;
GRANT ALL ON TABLE public.upload_diagnostics TO service_role;

DROP POLICY IF EXISTS "Admins read all upload diagnostics or contributors read own" ON public.upload_diagnostics;
CREATE POLICY "Admins read all upload diagnostics or contributors read own"
  ON public.upload_diagnostics
  FOR SELECT
  TO authenticated
  USING (
    (select private.is_current_user_admin())
    OR (select auth.uid()) = user_id
  );

DROP POLICY IF EXISTS "Contributors insert own open upload diagnostics" ON public.upload_diagnostics;
CREATE POLICY "Contributors insert own open upload diagnostics"
  ON public.upload_diagnostics
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = user_id
    AND status = 'open'
    AND resolved_by IS NULL
    AND resolved_at IS NULL
  );

DROP POLICY IF EXISTS "Admins manage upload diagnostics" ON public.upload_diagnostics;
CREATE POLICY "Admins manage upload diagnostics"
  ON public.upload_diagnostics
  FOR UPDATE
  TO authenticated
  USING ((select private.is_current_user_admin()))
  WITH CHECK ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins delete upload diagnostics" ON public.upload_diagnostics;
CREATE POLICY "Admins delete upload diagnostics"
  ON public.upload_diagnostics
  FOR DELETE
  TO authenticated
  USING ((select private.is_current_user_admin()));

ALTER TABLE public.upload_diagnostics REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'upload_diagnostics'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.upload_diagnostics;
  END IF;
END $$;
