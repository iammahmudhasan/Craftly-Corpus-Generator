-- ============================================================================
-- O(limit) SQL Lookup for Non-Canonical Storage Filenames (Scales to 100k+)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.list_non_canonical_storage_uploads(
  p_limit INT DEFAULT 100,
  p_include_trashed BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_total_published BIGINT := 0;
  v_non_canonical_count BIGINT := 0;
  v_rows JSONB := '[]'::jsonb;
BEGIN
  SELECT COUNT(*) INTO v_total_published
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND (p_include_trashed OR u.is_trashed = false);

  SELECT COUNT(*) INTO v_non_canonical_count
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND (p_include_trashed OR u.is_trashed = false)
    AND u.storage_path IS DISTINCT FROM public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sub.id,
        'batch_id', sub.batch_id,
        'uploaded_by', sub.uploaded_by,
        'corpus_seq', sub.corpus_seq,
        'original_filename', sub.original_filename,
        'storage_path', sub.storage_path,
        'status', sub.status,
        'is_trashed', sub.is_trashed
      )
      ORDER BY sub.corpus_seq ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      u.id,
      u.batch_id,
      u.uploaded_by,
      u.corpus_seq,
      u.original_filename,
      u.storage_path,
      u.status,
      u.is_trashed
    FROM public.corpus_uploads u
    WHERE u.status <> 'failed'
      AND u.corpus_seq IS NOT NULL
      AND u.corpus_seq >= 1
      AND (p_include_trashed OR u.is_trashed = false)
      AND u.storage_path IS DISTINCT FROM public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq)
    ORDER BY u.corpus_seq ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'total_published', v_total_published,
    'total_non_canonical', v_non_canonical_count,
    'rows', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_non_canonical_storage_uploads(INT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_non_canonical_storage_uploads(INT, BOOLEAN) TO service_role;
