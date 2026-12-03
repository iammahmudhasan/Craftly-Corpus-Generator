-- ==============================================================================
-- Craftly Corpus Generator - Training Queue Index & Status Breakdown Stats
-- Idempotent migration synchronized with supabase/schema.sql
-- ==============================================================================

-- 1. Partial composite index dedicated to Training Queue keyset pagination
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_training_queue
  ON public.corpus_uploads(corpus_seq ASC, created_at ASC, id ASC)
  WHERE is_trashed = false
    AND status IN ('queued', 'processing')
    AND corpus_seq IS NOT NULL;

-- 2. Extend SQL aggregation stats RPC with queue vs completed counts
CREATE OR REPLACE FUNCTION public.get_corpus_upload_stats(p_dataset_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT corpus_seq, file_size_bytes, sha256, status, is_trashed
    FROM public.corpus_uploads
    WHERE p_dataset_name IS NULL OR dataset_name = p_dataset_name
  ),
  active_rows AS (
    SELECT corpus_seq, file_size_bytes, sha256, status
    FROM scoped
    WHERE is_trashed = false
  ),
  published AS (
    SELECT corpus_seq, file_size_bytes, sha256, status
    FROM active_rows
    WHERE status <> 'failed'
  )
  SELECT jsonb_build_object(
    'total_count', (SELECT COUNT(*)::BIGINT FROM published),
    'training_queue_count', (SELECT COUNT(*)::BIGINT FROM published WHERE status IN ('queued', 'processing')),
    'queued_count', (SELECT COUNT(*)::BIGINT FROM published WHERE status = 'queued'),
    'processing_count', (SELECT COUNT(*)::BIGINT FROM published WHERE status = 'processing'),
    'completed_count', (SELECT COUNT(*)::BIGINT FROM published WHERE status = 'completed'),
    'trashed_count', (SELECT COUNT(*)::BIGINT FROM scoped WHERE is_trashed = true),
    'failed_count', (SELECT COUNT(*)::BIGINT FROM active_rows WHERE status = 'failed'),
    'indexed_seq_count', (SELECT COUNT(*)::BIGINT FROM published WHERE corpus_seq IS NOT NULL AND corpus_seq >= 1),
    'duplicate_seq_count', COALESCE((
      SELECT SUM(cnt - 1)::BIGINT
      FROM (
        SELECT COUNT(*) AS cnt
        FROM published
        WHERE corpus_seq IS NOT NULL AND corpus_seq >= 1
        GROUP BY corpus_seq
        HAVING COUNT(*) > 1
      ) dups
    ), 0),
    'missing_sha256_count', (SELECT COUNT(*)::BIGINT FROM published WHERE sha256 IS NULL OR length(sha256) <> 64),
    'highest_corpus_seq', (SELECT MAX(corpus_seq) FROM published WHERE corpus_seq IS NOT NULL AND corpus_seq >= 1),
    'total_size_bytes', COALESCE((SELECT SUM(GREATEST(file_size_bytes, 0))::BIGINT FROM published), 0)
  );
$$;

REVOKE ALL ON FUNCTION public.get_corpus_upload_stats(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_upload_stats(TEXT) TO service_role;

INSERT INTO public.schema_migrations (id)
VALUES ('training_queue_stats_and_indexes_v1')
ON CONFLICT (id) DO NOTHING;
