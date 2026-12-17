-- Upload intake lookups that stay fast on a small instance.
-- Design: docs/decisions/0009-fast-intake-lookups.md
--
-- The database (872 MB) is larger than the instance's memory (0.5 GB, 224 MB
-- shared buffers). A duplicate check probes ~900 random case hashes; when the
-- index it probes has been pushed out of memory, the first check after a quiet
-- spell took 0.2-0.9 s instead of 3-5 ms. Three changes:
--   1. corpus_case_hashes is keyed by a 64-bit hash of the case hash
--      (hkey BIGINT): the primary key shrinks from 13 MB of 64-char text to a
--      few MB, so far fewer pages are touched per check. The full hash is still
--      compared, so a 64-bit collision cannot cause a false duplicate.
--   2. The GIN index on corpus_uploads.v21_case_raw_hashes (15 MB) is dropped.
--      Duplicate checks stopped using it in 20261217190000; the last caller
--      (signed CLI upload) now uses find_active_case_hash_upload(). Every insert
--      no longer pays for ~45 GIN entries.
--   3. pg_cron job warm-intake-indexes reloads the intake lookup indexes into
--      shared buffers every 5 minutes (pg_prewarm), so they stay in memory.

-- ----------------------------------------------------------------------------
-- 1. Compact key for corpus_case_hashes
-- ----------------------------------------------------------------------------
ALTER TABLE public.corpus_case_hashes
  ADD COLUMN IF NOT EXISTS hkey BIGINT GENERATED ALWAYS AS (hashtextextended(hash, 0)) STORED;

ALTER TABLE public.corpus_case_hashes DROP CONSTRAINT IF EXISTS corpus_case_hashes_pkey;
ALTER TABLE public.corpus_case_hashes ADD CONSTRAINT corpus_case_hashes_pkey PRIMARY KEY (hkey, upload_id);
ANALYZE public.corpus_case_hashes;

-- Hashes from p_hashes that an active (not trashed, not failed) upload already holds.
CREATE OR REPLACE FUNCTION private.active_case_hash_matches(p_hashes TEXT[], p_exclude_upload UUID)
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- Probe the compact 64-bit key, then compare the full hash. Join on unnest,
  -- not "= ANY(array)": with ~1,000 keys the planner otherwise picks a bitmap scan.
  SELECT COALESCE(array_agg(DISTINCT x.hash), ARRAY[]::TEXT[])
  FROM unnest(p_hashes) AS k(hash)
  JOIN public.corpus_case_hashes x ON x.hkey = hashtextextended(k.hash, 0) AND x.hash = k.hash
  JOIN public.corpus_uploads u ON u.id = x.upload_id
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
    AND (p_exclude_upload IS NULL OR u.id <> p_exclude_upload);
$$;
REVOKE ALL ON FUNCTION private.active_case_hash_matches(TEXT[], UUID) FROM PUBLIC, anon, authenticated;

-- First active archive holding any of p_hashes (signed CLI upload duplicate check).
CREATE OR REPLACE FUNCTION public.find_active_case_hash_upload(p_hashes TEXT[])
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.corpus_seq
  FROM unnest(p_hashes) AS k(hash)
  JOIN public.corpus_case_hashes x ON x.hkey = hashtextextended(k.hash, 0) AND x.hash = k.hash
  JOIN public.corpus_uploads u ON u.id = x.upload_id
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
  ORDER BY u.corpus_seq NULLS LAST
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.find_active_case_hash_upload(TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_active_case_hash_upload(TEXT[]) TO service_role;

-- ----------------------------------------------------------------------------
-- 2. The GIN overlap index has no readers left
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_corpus_uploads_active_v21_case_hashes;

-- ----------------------------------------------------------------------------
-- 3. Keep the intake lookup indexes in memory
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_prewarm WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION private.warm_intake_indexes()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rel TEXT;
  v_blocks INTEGER := 0;
BEGIN
  FOREACH v_rel IN ARRAY ARRAY[
    'public.corpus_case_hashes_pkey',
    'public.corpus_uploads_pkey',
    'public.idx_corpus_uploads_active_sha256',
    'public.idx_corpus_uploads_active_content_sha256',
    'public.idx_corpus_uploads_active_v21_batch_id',
    'public.idx_corpus_uploads_storage_path',
    'public.uq_corpus_uploads_corpus_seq',
    'public.idx_corpus_index_cases_raw',
    'public.corpus_index_batches_source_sha256_key',
    'public.corpus_index_batches_pkey'
  ] LOOP
    IF to_regclass(v_rel) IS NOT NULL THEN
      v_blocks := v_blocks + extensions.pg_prewarm(to_regclass(v_rel), 'buffer');
    END IF;
  END LOOP;
  RETURN v_blocks;
END;
$$;
REVOKE ALL ON FUNCTION private.warm_intake_indexes() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'warm-intake-indexes';
    PERFORM cron.schedule('warm-intake-indexes', '*/5 * * * *', 'SELECT private.warm_intake_indexes()');
  END IF;
END;
$$;
SELECT private.warm_intake_indexes();
