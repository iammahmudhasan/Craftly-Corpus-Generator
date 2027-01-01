-- Four indexes that no query has used since the statistics began, 12 MB of a database that was 407 MB on
-- 1 January 2027. Each of them was also written for every upload. The search on the uploads page cannot use
-- the two *_trgm indexes: in the same condition it asks columns that have none, so it reads the rows, which
-- takes about 0.1 seconds for 13,500 archives (docs/decisions/0069).
SET lock_timeout = '5s';
DROP INDEX IF EXISTS public.idx_corpus_uploads_batch_id_text_trgm;
DROP INDEX IF EXISTS public.idx_corpus_uploads_filename_trgm;
DROP INDEX IF EXISTS public.idx_corpus_uploads_quality_state;
DROP INDEX IF EXISTS public.idx_corpus_index_batches_candidate_path;
RESET lock_timeout;
