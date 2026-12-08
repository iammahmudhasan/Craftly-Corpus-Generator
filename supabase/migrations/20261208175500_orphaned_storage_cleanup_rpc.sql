-- Safe bounded lookup for orphaned objects in `corpus-archives` bucket that are
-- unreferenced by corpus_uploads, corpus_staging, or corpus_index_batches and older
-- than p_min_age_minutes (protecting active uploads).

CREATE OR REPLACE FUNCTION public.list_orphaned_corpus_storage_objects(
  p_limit INT DEFAULT 100,
  p_min_age_minutes INT DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_min_age INT := LEAST(GREATEST(COALESCE(p_min_age_minutes, 60), 5), 525600);
  v_total_orphans BIGINT := 0;
  v_objects JSONB := '[]'::jsonb;
BEGIN
  SELECT COUNT(*)
  INTO v_total_orphans
  FROM storage.objects o
  WHERE o.bucket_id = 'corpus-archives'
    AND o.created_at <= NOW() - make_interval(mins => v_min_age)
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_staging cs WHERE cs.storage_path = o.name
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.corpus_index_batches cb
      WHERE cb.original_storage_path = o.name OR cb.candidate_storage_path = o.name
    );

  SELECT COALESCE(jsonb_agg(to_jsonb(sub)), '[]'::jsonb)
  INTO v_objects
  FROM (
    SELECT
      o.name AS storage_path,
      COALESCE((o.metadata->>'size')::bigint, 0) AS size_bytes,
      o.created_at
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.created_at <= NOW() - make_interval(mins => v_min_age)
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_staging cs WHERE cs.storage_path = o.name
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.corpus_index_batches cb
        WHERE cb.original_storage_path = o.name OR cb.candidate_storage_path = o.name
      )
    ORDER BY o.created_at ASC, o.name ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'total_orphans', v_total_orphans,
    'min_age_minutes', v_min_age,
    'objects', v_objects
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_orphaned_corpus_storage_objects(INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_orphaned_corpus_storage_objects(INT, INT) TO service_role;
