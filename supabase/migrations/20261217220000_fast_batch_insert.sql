-- A 20-file commit spends its time in the INSERT, not in duplicate checks.
-- Design: docs/decisions/0009-fast-intake-lookups.md
--
-- EXPLAIN ANALYZE of a 20-row submit insert (live data, rolled back):
--   trg_sync_corpus_case_hashes      34 ms  one DELETE + one INSERT per row, and a
--                                           foreign-key check with a row lock for
--                                           each of the ~900 hashes
--   trg_verify_corpus_storage_exists 26 ms  storage lookup per row; inside submit the
--                                           same pages were just read, so it stays
-- Changes:
--   1. New rows are synced by one statement-level trigger on the transition
--      table; edits to v21_case_raw_hashes keep the per-row trigger.
--   2. corpus_case_hashes drops its foreign key. Only these triggers write it;
--      a statement-level AFTER DELETE trigger replaces ON DELETE CASCADE.

-- ----------------------------------------------------------------------------
-- 1. Batch sync of case hashes on insert
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.sync_corpus_case_hashes_on_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.corpus_case_hashes (hash, upload_id)
  SELECT DISTINCT h, n.id
  FROM new_rows n, LATERAL unnest(n.v21_case_raw_hashes) AS h
  WHERE n.v21_case_raw_hashes IS NOT NULL
    AND NULLIF(trim(h), '') IS NOT NULL
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_corpus_case_hashes_on_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_corpus_case_hashes ON public.corpus_uploads;
DROP TRIGGER IF EXISTS trg_sync_corpus_case_hashes_ins ON public.corpus_uploads;
CREATE TRIGGER trg_sync_corpus_case_hashes_ins
  AFTER INSERT ON public.corpus_uploads
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION private.sync_corpus_case_hashes_on_insert();
CREATE TRIGGER trg_sync_corpus_case_hashes
  AFTER UPDATE OF v21_case_raw_hashes ON public.corpus_uploads
  FOR EACH ROW
  EXECUTE FUNCTION private.sync_corpus_case_hashes();

-- ----------------------------------------------------------------------------
-- 2. No per-hash foreign-key check; deletes clean up in one statement
-- ----------------------------------------------------------------------------
ALTER TABLE public.corpus_case_hashes DROP CONSTRAINT IF EXISTS corpus_case_hashes_upload_id_fkey;

CREATE OR REPLACE FUNCTION private.delete_corpus_case_hashes_on_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.corpus_case_hashes x
  USING old_rows o
  WHERE x.upload_id = o.id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.delete_corpus_case_hashes_on_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_delete_corpus_case_hashes ON public.corpus_uploads;
CREATE TRIGGER trg_delete_corpus_case_hashes
  AFTER DELETE ON public.corpus_uploads
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION private.delete_corpus_case_hashes_on_delete();

-- Rows whose upload is already gone (none expected; the foreign key held until now).
DELETE FROM public.corpus_case_hashes x
WHERE NOT EXISTS (SELECT 1 FROM public.corpus_uploads u WHERE u.id = x.upload_id);
