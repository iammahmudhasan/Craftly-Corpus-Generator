-- The table of the uploads is the same on every server (docs/decisions/0071).
-- The hosted table was built by hand before the migrations, and a database made from schema.sql was not equal to it:
--   * there, the lists of the uploads and of the review failed (corpus_seq was BIGINT, the functions answer INTEGER),
--     an upload marked failed could not be written (it has no number, and the column refused that), and deleting
--     an account deleted every corpus of that person (CASCADE; the hosted table refuses it);
--   * on the hosted one, nothing refused an upload without an owner, a file name, a size or a status.
-- Every statement does nothing where it is already so. On the hosted database no row breaks any of the rules
-- (checked on 1 January 2027, 13,499 rows).
SET lock_timeout = '5s';

DO $$
BEGIN
  IF (SELECT atttypid FROM pg_attribute WHERE attrelid = 'public.corpus_uploads'::regclass AND attname = 'corpus_seq') <> 'integer'::regtype THEN
    ALTER TABLE public.corpus_uploads
      ALTER COLUMN corpus_seq DROP IDENTITY IF EXISTS,
      ALTER COLUMN corpus_seq DROP NOT NULL,
      ALTER COLUMN corpus_seq TYPE INTEGER;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.corpus_uploads'::regclass AND conname = 'corpus_uploads_uploaded_by_fkey' AND confdeltype <> 'r') THEN
    ALTER TABLE public.corpus_uploads
      DROP CONSTRAINT corpus_uploads_uploaded_by_fkey,
      ADD CONSTRAINT corpus_uploads_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.corpus_uploads'::regclass AND conname = 'corpus_uploads_status_check') THEN
    ALTER TABLE public.corpus_uploads
      ADD CONSTRAINT corpus_uploads_status_check CHECK (status IN ('queued', 'processing', 'completed', 'failed'));
  END IF;
  -- Two indexes for the training queue, one of them from before the quality check. The newer one keeps the name.
  IF to_regclass('public.idx_corpus_uploads_training_queue_v2') IS NOT NULL THEN
    DROP INDEX IF EXISTS public.idx_corpus_uploads_training_queue;
    ALTER INDEX public.idx_corpus_uploads_training_queue_v2 RENAME TO idx_corpus_uploads_training_queue;
  END IF;
END $$;

ALTER TABLE public.corpus_uploads
  ALTER COLUMN dataset_name SET DEFAULT 'default-corpus',
  ALTER COLUMN model_version SET DEFAULT 'v1.0',
  ALTER COLUMN mime_type SET DEFAULT 'application/zip',
  ALTER COLUMN batch_id SET NOT NULL,
  ALTER COLUMN uploaded_by SET NOT NULL,
  ALTER COLUMN original_filename SET NOT NULL,
  ALTER COLUMN storage_path SET NOT NULL,
  ALTER COLUMN dataset_name SET NOT NULL,
  ALTER COLUMN model_version SET NOT NULL,
  ALTER COLUMN file_size_bytes SET NOT NULL,
  ALTER COLUMN mime_type SET NOT NULL,
  ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.corpus_uploads VALIDATE CONSTRAINT chk_corpus_max_size_200mb;
-- The same two rules under a second name, only in databases made from schema.sql.
ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS corpus_uploads_quality_status_check,
  DROP CONSTRAINT IF EXISTS corpus_uploads_training_status_check;

-- The unique rule of the table has the same index.
DROP INDEX IF EXISTS public.idx_work_attendance_user_date;
-- The list of new sign-ups asks for each of them whether a removed member had the address: 0.8 seconds
-- with 1,000 waiting and 4,000 members before, 0.02 after.
CREATE INDEX IF NOT EXISTS idx_org_members_former_email ON public.org_members (user_id) WHERE former_email IS NOT NULL;
RESET lock_timeout;
