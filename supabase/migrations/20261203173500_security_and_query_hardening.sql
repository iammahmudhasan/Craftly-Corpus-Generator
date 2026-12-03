-- ==============================================================================
-- Craftly Corpus Generator - Hard Security & Database Query Optimization Migration
-- Idempotent migration synchronized with supabase/schema.sql
-- ==============================================================================

-- 1. Non-exposed private schema for SECURITY DEFINER RLS helpers
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_current_user_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (select auth.uid())
      AND lower(trim(role)) = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION private.is_current_user_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_current_user_admin() TO authenticated, service_role;

-- 2. Drop legacy/duplicate triggers and unreferenced mutable-search_path helpers
DROP TRIGGER IF EXISTS trg_assign_corpus_serial ON public.corpus_uploads;
DROP FUNCTION IF EXISTS public.assign_corpus_serial();
DROP FUNCTION IF EXISTS public.handle_new_user_profile();
DROP FUNCTION IF EXISTS public.is_admin();

-- 3. Lock down table & function privileges (principle of least privilege)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;

-- Internal service_role-only tables: strip authenticated access completely
REVOKE ALL ON public.cli_api_key_secrets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.corpus_staging FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.corpus_index_batches FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.corpus_index_cases FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.corpus_index_keys FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.corpus_intake_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.corpus_reconciliation_state FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.corpus_role_targets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.schema_migrations FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.cli_api_key_secrets TO service_role;
GRANT ALL ON public.corpus_staging TO service_role;
GRANT ALL ON public.corpus_index_batches TO service_role;
GRANT ALL ON public.corpus_index_cases TO service_role;
GRANT ALL ON public.corpus_index_keys TO service_role;
GRANT ALL ON public.corpus_intake_events TO service_role;
GRANT ALL ON public.corpus_reconciliation_state TO service_role;
GRANT ALL ON public.corpus_role_targets TO service_role;
GRANT ALL ON public.schema_migrations TO service_role;

-- Public/UI-accessed tables: grant minimum required table/column privileges
REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

REVOKE ALL ON public.corpus_uploads FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.corpus_uploads TO authenticated;
GRANT ALL ON public.corpus_uploads TO service_role;

-- Grant authenticated SELECT ONLY on non-secret CLI key columns (never key_hash)
REVOKE ALL ON public.cli_api_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at)
  ON public.cli_api_keys TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.cli_api_keys TO authenticated;
GRANT ALL ON public.cli_api_keys TO service_role;

REVOKE ALL ON public.corpus_coverage_targets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.corpus_coverage_targets TO authenticated;
GRANT ALL ON public.corpus_coverage_targets TO service_role;

-- Identity sequence usage for authenticated corpus_uploads inserts
DO $$
DECLARE
  seq_name TEXT;
BEGIN
  seq_name := pg_get_serial_sequence('public.corpus_uploads', 'corpus_seq');
  IF seq_name IS NOT NULL THEN
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO authenticated, service_role', seq_name);
  END IF;
END $$;

-- Revoke public/anon/authenticated RPC execution on internal & service_role SECURITY DEFINER functions
DO $$
DECLARE
  fn_sig TEXT;
BEGIN
  FOREACH fn_sig IN ARRAY ARRAY[
    'public.commit_screened_corpus_batch(jsonb)',
    'public.rollback_interrupted_corpus_commit(text, uuid)',
    'public.repair_corpus_upload_sequences()',
    'public.get_corpus_storage_audit()',
    'public.get_unindexed_corpus_uploads(integer, bigint, timestamp with time zone, uuid, integer)',
    'public.delete_corpus_uploads_batch(uuid[], uuid)',
    'public.assign_corpus_upload_serial()',
    'public.handle_new_user()'
  ]
  LOOP
    IF to_regprocedure(fn_sig) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn_sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn_sig);
    END IF;
  END LOOP;

  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
  END IF;
END $$;

-- Remove old public.is_current_user_admin() after switching policies below
-- (policies will be recreated first, then public.is_current_user_admin() dropped cleanly)

-- 4. Enforce DB-level path ownership, non-traversal, and .zip archive constraints on corpus_uploads
ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_uploads_storage_path_owner_zip;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_uploads_storage_path_owner_zip CHECK (
    lower(split_part(storage_path, '/', 1)) = lower(uploaded_by::text)
    AND storage_path !~ '(^|/)\.\.(/|$)'
    AND lower(storage_path) LIKE '%.zip'
    AND lower(original_filename) LIKE '%.zip'
  );

-- 5. Recreate optimized & hardened RLS policies (initplan-safe + single permissive per role/action)

-- 5a. public.profiles
DROP POLICY IF EXISTS "Authenticated users can read profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can read own profile or admins read all" ON public.profiles;
CREATE POLICY "Users can read own profile or admins read all"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = id
    OR (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Users can update own non-role profile" ON public.profiles;
DROP POLICY IF EXISTS "Admins can update any profile" ON public.profiles;
DROP POLICY IF EXISTS "Users update own non-role profile or admins update any" ON public.profiles;
CREATE POLICY "Users update own non-role profile or admins update any"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (
    (select auth.uid()) = id
    OR (select private.is_current_user_admin())
  )
  WITH CHECK (
    (select private.is_current_user_admin())
    OR (
      (select auth.uid()) = id
      AND role = (SELECT p.role FROM public.profiles p WHERE p.id = (select auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Users can insert own contributor profile" ON public.profiles;
CREATE POLICY "Users can insert own contributor profile"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = id
    AND role = 'contributor'
  );

-- 5b. public.corpus_uploads
DROP POLICY IF EXISTS "Contributors see own uploads and Admins see all" ON public.corpus_uploads;
CREATE POLICY "Contributors see own uploads and Admins see all"
  ON public.corpus_uploads
  FOR SELECT
  TO authenticated
  USING (
    uploaded_by = (select auth.uid())
    OR (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Contributors can insert their own uploads" ON public.corpus_uploads;
CREATE POLICY "Contributors can insert their own uploads"
  ON public.corpus_uploads
  FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = (select auth.uid())
    AND lower(split_part(storage_path, '/', 1)) = lower((select auth.uid())::text)
    AND storage_path !~ '(^|/)\.\.(/|$)'
    AND lower(storage_path) LIKE '%.zip'
    AND lower(original_filename) LIKE '%.zip'
  );

-- Only admins may directly update corpus_uploads status rows from client (blocks contributor row/path tampering)
DROP POLICY IF EXISTS "Contributors can update own uploads and Admins can update any" ON public.corpus_uploads;
DROP POLICY IF EXISTS "Admins can update uploads" ON public.corpus_uploads;
CREATE POLICY "Admins can update uploads"
  ON public.corpus_uploads
  FOR UPDATE
  TO authenticated
  USING ((select private.is_current_user_admin()))
  WITH CHECK ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Contributors or Admins can delete uploads" ON public.corpus_uploads;
CREATE POLICY "Contributors or Admins can delete uploads"
  ON public.corpus_uploads
  FOR DELETE
  TO authenticated
  USING (
    uploaded_by = (select auth.uid())
    OR (select private.is_current_user_admin())
  );

-- 5c. public.cli_api_keys
DROP POLICY IF EXISTS "Admins can read CLI API keys" ON public.cli_api_keys;
CREATE POLICY "Admins can read CLI API keys"
  ON public.cli_api_keys
  FOR SELECT
  TO authenticated
  USING ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins can create CLI API keys" ON public.cli_api_keys;
CREATE POLICY "Admins can create CLI API keys"
  ON public.cli_api_keys
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (select auth.uid())
    AND (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Admins can update CLI API keys" ON public.cli_api_keys;
CREATE POLICY "Admins can update CLI API keys"
  ON public.cli_api_keys
  FOR UPDATE
  TO authenticated
  USING (
    created_by = (select auth.uid())
    AND (select private.is_current_user_admin())
  )
  WITH CHECK (
    created_by = (select auth.uid())
    AND (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Admins can delete CLI API keys" ON public.cli_api_keys;
CREATE POLICY "Admins can delete CLI API keys"
  ON public.cli_api_keys
  FOR DELETE
  TO authenticated
  USING (
    created_by = (select auth.uid())
    AND (select private.is_current_user_admin())
  );

-- 5d. public.corpus_coverage_targets (split admin writes so SELECT has no overlapping permissive policy)
DROP POLICY IF EXISTS "Authenticated users can read coverage targets" ON public.corpus_coverage_targets;
CREATE POLICY "Authenticated users can read coverage targets"
  ON public.corpus_coverage_targets
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins manage coverage targets" ON public.corpus_coverage_targets;
DROP POLICY IF EXISTS "Admins insert coverage targets" ON public.corpus_coverage_targets;
DROP POLICY IF EXISTS "Admins update coverage targets" ON public.corpus_coverage_targets;
DROP POLICY IF EXISTS "Admins delete coverage targets" ON public.corpus_coverage_targets;

CREATE POLICY "Admins insert coverage targets"
  ON public.corpus_coverage_targets
  FOR INSERT
  TO authenticated
  WITH CHECK ((select private.is_current_user_admin()));

CREATE POLICY "Admins update coverage targets"
  ON public.corpus_coverage_targets
  FOR UPDATE
  TO authenticated
  USING ((select private.is_current_user_admin()))
  WITH CHECK ((select private.is_current_user_admin()));

CREATE POLICY "Admins delete coverage targets"
  ON public.corpus_coverage_targets
  FOR DELETE
  TO authenticated
  USING ((select private.is_current_user_admin()));

-- 5e. storage.objects ('corpus-archives')
DROP POLICY IF EXISTS "Allow authenticated uploads to user folder" ON storage.objects;
CREATE POLICY "Allow authenticated uploads to user folder"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'corpus-archives'
    AND lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
    AND name !~ '(^|/)\.\.(/|$)'
    AND lower(name) LIKE '%.zip'
  );

DROP POLICY IF EXISTS "Allow user to read own archives or admin to read all" ON storage.objects;
CREATE POLICY "Allow user to read own archives or admin to read all"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'corpus-archives'
    AND (
      lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
      OR (select private.is_current_user_admin())
    )
  );

DROP POLICY IF EXISTS "Allow user or admin to delete objects" ON storage.objects;
CREATE POLICY "Allow user or admin to delete objects"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'corpus-archives'
    AND (
      lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
      OR (select private.is_current_user_admin())
    )
  );

-- Now safe to drop the old public helper function so it is not exposed over /rest/v1/rpc
DROP FUNCTION IF EXISTS public.is_current_user_admin();

-- 6. Database Index & Query Optimization
-- Drop redundant/subsumed indexes
DROP INDEX IF EXISTS public.idx_cli_api_keys_key_hash;
DROP INDEX IF EXISTS public.idx_corpus_uploads_uploaded_by;
DROP INDEX IF EXISTS public.idx_corpus_uploads_sha256;

-- Fast batch_id lookups (corpus-api / corpus-cli / UploadZone / unindexed scan)
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_batch_id
  ON public.corpus_uploads(batch_id);

-- Composite contributor + created_at index (covers contributor dashboard + admin contributor filter without sort)
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_uploaded_by_created_at
  ON public.corpus_uploads(uploaded_by, created_at DESC, id DESC);

-- Composite published keyset index matching exact ORDER BY (eliminates Incremental Sort)
DROP INDEX IF EXISTS public.idx_corpus_uploads_published_seq;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_published_seq
  ON public.corpus_uploads(corpus_seq ASC, created_at ASC, id ASC)
  WHERE corpus_seq IS NOT NULL AND status <> 'failed';

-- Dataset-filtered published archive listing index
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_dataset_published_seq
  ON public.corpus_uploads(dataset_name, corpus_seq ASC)
  WHERE corpus_seq IS NOT NULL AND status <> 'failed';

-- Partial active SHA-256 index matching exact UploadZone duplicate preflight predicate
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_sha256
  ON public.corpus_uploads(sha256)
  WHERE sha256 IS NOT NULL AND status <> 'failed';

-- Cover foreign key on corpus_staging.uploaded_by
CREATE INDEX IF NOT EXISTS idx_corpus_staging_uploaded_by
  ON public.corpus_staging(uploaded_by)
  WHERE uploaded_by IS NOT NULL;

-- 7. Single-pass SQL aggregation RPC for corpus-api /stats (replaces O(N) Edge JS row pagination)
CREATE OR REPLACE FUNCTION public.get_corpus_upload_stats(p_dataset_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT corpus_seq, file_size_bytes, sha256, status
    FROM public.corpus_uploads
    WHERE p_dataset_name IS NULL OR dataset_name = p_dataset_name
  ),
  published AS (
    SELECT corpus_seq, file_size_bytes, sha256
    FROM scoped
    WHERE status <> 'failed'
  )
  SELECT jsonb_build_object(
    'total_count', (SELECT COUNT(*)::BIGINT FROM published),
    'failed_count', (SELECT COUNT(*)::BIGINT FROM scoped WHERE status = 'failed'),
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
VALUES ('security_and_query_hardening_v1')
ON CONFLICT (id) DO NOTHING;
