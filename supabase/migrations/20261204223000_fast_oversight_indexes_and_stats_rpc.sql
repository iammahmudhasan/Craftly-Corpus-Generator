-- Covering index for fast contributor upload stats & audit_reference_archives FK lookup,
-- plus service-role-only aggregate RPC used by Admin Oversight contributor directory.

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_uploader_bytes
  ON public.corpus_uploads(uploaded_by)
  INCLUDE (file_size_bytes)
  WHERE is_trashed = false;

CREATE INDEX IF NOT EXISTS idx_audit_reference_archives_uploaded_by
  ON public.audit_reference_archives(uploaded_by)
  WHERE uploaded_by IS NOT NULL;

CREATE OR REPLACE FUNCTION public.get_corpus_contributor_stats()
RETURNS TABLE (
  uploaded_by UUID,
  upload_count BIGINT,
  total_size_bytes BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    cu.uploaded_by,
    COUNT(*)::BIGINT AS upload_count,
    COALESCE(SUM(cu.file_size_bytes), 0)::BIGINT AS total_size_bytes
  FROM public.corpus_uploads cu
  WHERE cu.is_trashed = false
  GROUP BY cu.uploaded_by;
$$;

REVOKE ALL ON FUNCTION public.get_corpus_contributor_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_contributor_stats() TO service_role;
