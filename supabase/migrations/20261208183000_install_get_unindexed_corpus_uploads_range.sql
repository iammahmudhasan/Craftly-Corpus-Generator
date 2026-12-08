-- Install/upgrade get_unindexed_corpus_uploads() in live Postgres with optional seq range filters
-- so keyset-partitioned reconcile runs in O(log N) SQL instead of slow JS window scanning.

CREATE OR REPLACE FUNCTION public.get_unindexed_corpus_uploads(
  p_limit INT DEFAULT 1,
  p_after_seq BIGINT DEFAULT NULL,
  p_after_created_at TIMESTAMPTZ DEFAULT NULL,
  p_after_id UUID DEFAULT NULL,
  p_offset INT DEFAULT 0,
  p_min_seq BIGINT DEFAULT NULL,
  p_max_seq BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 1), 1), 20);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_total_unindexed INT := 0;
  v_indexed_count INT := 0;
  v_rows JSONB := '[]'::jsonb;
  v_has_more BOOLEAN := false;
BEGIN
  SELECT COUNT(*) INTO v_indexed_count
  FROM public.corpus_index_batches b
  WHERE b.indexed_active = true
    AND (p_min_seq IS NULL OR b.published_corpus_seq >= p_min_seq)
    AND (p_max_seq IS NULL OR b.published_corpus_seq <= p_max_seq);

  SELECT COUNT(*) INTO v_total_unindexed
  FROM public.corpus_uploads u
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= COALESCE(p_min_seq, 1)
    AND (p_max_seq IS NULL OR u.corpus_seq <= p_max_seq)
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_index_batches b
      WHERE b.indexed_active = true
        AND (
          b.published_corpus_seq = u.corpus_seq
          OR b.batch_id = u.batch_id::text
          OR (u.sha256 IS NOT NULL AND (b.source_sha256 = u.sha256 OR b.candidate_sha256 = u.sha256))
        )
    );

  WITH matched AS (
    SELECT
      u.id,
      u.batch_id,
      u.uploaded_by,
      u.original_filename,
      u.storage_path,
      u.sha256,
      u.corpus_seq,
      u.dataset_name,
      u.model_version,
      u.file_size_bytes,
      u.status,
      u.created_at
    FROM public.corpus_uploads u
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND u.corpus_seq IS NOT NULL
      AND u.corpus_seq >= COALESCE(p_min_seq, 1)
      AND (p_max_seq IS NULL OR u.corpus_seq <= p_max_seq)
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_index_batches b
        WHERE b.indexed_active = true
          AND (
            b.published_corpus_seq = u.corpus_seq
            OR b.batch_id = u.batch_id::text
            OR (u.sha256 IS NOT NULL AND (b.source_sha256 = u.sha256 OR b.candidate_sha256 = u.sha256))
          )
      )
      AND (
        p_after_seq IS NULL
        OR u.corpus_seq > p_after_seq
        OR (
          u.corpus_seq = p_after_seq
          AND (
            (p_after_created_at IS NOT NULL AND u.created_at > p_after_created_at)
            OR (p_after_created_at IS NOT NULL AND u.created_at = p_after_created_at AND p_after_id IS NOT NULL AND u.id > p_after_id)
          )
        )
      )
    ORDER BY u.corpus_seq ASC, u.created_at ASC, u.id ASC
    LIMIT (v_limit + 1)
    OFFSET CASE WHEN p_after_seq IS NULL THEN v_offset ELSE 0 END
  )
  SELECT
    (SELECT COUNT(*) > v_limit FROM matched),
    COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (SELECT * FROM matched LIMIT v_limit) s), '[]'::jsonb)
  INTO v_has_more, v_rows;

  RETURN jsonb_build_object(
    'total_unindexed_before', v_total_unindexed,
    'indexed_count_before', v_indexed_count,
    'has_more', COALESCE(v_has_more, false),
    'rows', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_unindexed_corpus_uploads(INT, BIGINT, TIMESTAMPTZ, UUID, INT, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_unindexed_corpus_uploads(INT, BIGINT, TIMESTAMPTZ, UUID, INT, BIGINT, BIGINT) TO service_role;
