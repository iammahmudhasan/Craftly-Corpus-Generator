-- ============================================================================
-- 26. Allow CLI Signed Storage Uploads up to 200 MB (r12.1-zip/1 heavy manuals)
--     While keeping Web UI & direct HTTP body uploads safely capped at 5 MB.
-- ============================================================================

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_5mb;

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_200mb;

ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_max_size_200mb
  CHECK (file_size_bytes > 0 AND file_size_bytes <= 209715200) NOT VALID;

UPDATE storage.buckets
SET file_size_limit = 209715200
WHERE id = 'corpus-archives';
