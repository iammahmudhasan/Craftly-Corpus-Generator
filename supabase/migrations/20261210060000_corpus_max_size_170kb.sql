-- Tighten maximum corpus upload ZIP limit from 500 KB (512000 bytes) to 170 KB (174080 bytes)
-- Uses NOT VALID so historical archives <= 500 KB remain intact while enforcing <= 170 KB on all new uploads.

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_200kb;
ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_500kb;
ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_170kb;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_max_size_170kb
  CHECK (file_size_bytes > 0 AND file_size_bytes <= 174080) NOT VALID;

UPDATE storage.buckets
SET file_size_limit = 174080
WHERE id = 'corpus-archives';
