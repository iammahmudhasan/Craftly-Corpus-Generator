-- Carry the legacy V21 case hashes into the intake duplicate index.
--
-- The 4,000-odd archives uploaded on 2026-12-08..10 had their case hashes
-- recorded only in the legacy corpus_index_cases (raw_sha256), not in
-- corpus_uploads.v21_case_raw_hashes, so corpus_case_hashes (which intake
-- checks) did not know about them. This adds each live upload's legacy case
-- hashes to its v21_case_raw_hashes; the existing trigger
-- trg_sync_corpus_case_hashes then writes them to corpus_case_hashes.
--
-- Mapping: corpus_index_cases.batch_id -> corpus_index_batches.source_sha256
-- -> the live corpus_uploads row with that sha256. Only live rows that already
-- have a serial are touched: for those assign_corpus_upload_serial keeps the
-- number and runs no duplicate assertion. Existing hashes are kept (union).
-- Afterwards the legacy table is no longer needed for duplicate checks.
WITH legacy AS (
  SELECT u.id AS upload_id, array_agg(DISTINCT c.raw_sha256 ORDER BY c.raw_sha256) AS hashes
  FROM public.corpus_index_cases c
  JOIN public.corpus_index_batches b ON b.batch_id = c.batch_id AND b.indexed_active
  JOIN public.corpus_uploads u
    ON u.sha256 = b.source_sha256
   AND u.is_trashed = false
   AND u.status <> 'failed'
   AND u.corpus_seq IS NOT NULL
  WHERE NULLIF(trim(c.raw_sha256), '') IS NOT NULL
  GROUP BY u.id
),
merged AS (
  SELECT l.upload_id,
         ARRAY(
           SELECT DISTINCT h FROM unnest(COALESCE(u.v21_case_raw_hashes, ARRAY[]::TEXT[]) || l.hashes) AS h
           WHERE NULLIF(trim(h), '') IS NOT NULL
           ORDER BY h
         ) AS hashes
  FROM legacy l
  JOIN public.corpus_uploads u ON u.id = l.upload_id
)
UPDATE public.corpus_uploads u
SET v21_case_raw_hashes = m.hashes
FROM merged m
WHERE u.id = m.upload_id
  AND u.v21_case_raw_hashes IS DISTINCT FROM m.hashes;
