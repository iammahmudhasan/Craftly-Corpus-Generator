-- ============================================================================
-- Storage integrity trigger: skip unchanged rows on UPDATE
-- ============================================================================
-- trg_verify_corpus_storage_exists used "BEFORE INSERT OR UPDATE OF
-- storage_path, is_trashed, status", which fires whenever those columns appear
-- in a SET list, even if their values do not change. Bulk quality-status and
-- trash RPCs always SET status, so one legacy row with a missing or
-- size-mismatched blob aborted the whole statement. Split into an INSERT
-- trigger and an UPDATE trigger guarded by a WHEN clause.

DROP TRIGGER IF EXISTS trg_verify_corpus_storage_exists ON public.corpus_uploads;
DROP TRIGGER IF EXISTS trg_verify_corpus_storage_exists_update ON public.corpus_uploads;
CREATE TRIGGER trg_verify_corpus_storage_exists
  BEFORE INSERT ON public.corpus_uploads
  FOR EACH ROW
  EXECUTE FUNCTION public.verify_corpus_upload_storage_object();

-- Only re-verify on UPDATE when the row's storage reference changes or the row
-- becomes active again. "UPDATE OF col" fires even when the value is unchanged,
-- so without this WHEN a bulk status/trash update fails on any one legacy row.
CREATE TRIGGER trg_verify_corpus_storage_exists_update
  BEFORE UPDATE OF storage_path, is_trashed, status ON public.corpus_uploads
  FOR EACH ROW
  WHEN (
    OLD.storage_path IS DISTINCT FROM NEW.storage_path
    OR (COALESCE(OLD.is_trashed, false) = true AND COALESCE(NEW.is_trashed, false) = false)
    OR (OLD.status = 'failed' AND NEW.status IS DISTINCT FROM 'failed')
    OR COALESCE(OLD.file_size_bytes, 0) IS DISTINCT FROM COALESCE(NEW.file_size_bytes, 0)
  )
  EXECUTE FUNCTION public.verify_corpus_upload_storage_object();
