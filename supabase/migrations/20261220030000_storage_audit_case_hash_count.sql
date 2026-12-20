-- Storage audit: count indexed archives from the case-hash index.
--
-- get_corpus_storage_audit reported indexed_archives_count from the legacy V21 index
-- (corpus_index_batches), which R12 commits never write (ADR 0012). On 2026-12-20 it said
-- 4,420 indexed against 11,304 live uploads, while corpus_case_hashes held 11,134 of them;
-- the other 170 are old archives that carry no case hashes. The count now comes from
-- corpus_case_hashes; the legacy figure and the hashless uploads are reported beside it.
-- run_corpus_storage_and_index_audit reads the count from this function, so the
-- reconciliation state and the corpus-api status pick it up unchanged.

CREATE OR REPLACE FUNCTION public.get_corpus_storage_audit()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_supabase_count INT := 0;
  v_r2_count INT := 0;
  v_total_uploads INT := 0;
  v_published_uploads INT := 0;
  v_failed_uploads INT := 0;
  v_missing_seq_uploads INT := 0;
  v_indexed_batches INT := 0;
  v_legacy_indexed INT := 0;
  v_without_hashes INT := 0;
  v_missing_from_storage JSONB := '[]'::jsonb;
  v_orphaned_storage JSONB := '[]'::jsonb;
BEGIN
  -- Supabase objects that are not just a leftover copy of an R2 archive.
  SELECT COUNT(*) INTO v_supabase_count
  FROM storage.objects o
  WHERE o.bucket_id = 'corpus-archives'
    AND NOT EXISTS (SELECT 1 FROM public.corpus_r2_objects r WHERE r.name = o.name);

  SELECT COUNT(*) INTO v_r2_count FROM public.corpus_r2_objects;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE status <> 'failed'),
    COUNT(*) FILTER (WHERE status = 'failed'),
    COUNT(*) FILTER (WHERE status <> 'failed' AND (corpus_seq IS NULL OR corpus_seq < 1))
  INTO v_total_uploads, v_published_uploads, v_failed_uploads, v_missing_seq_uploads
  FROM public.corpus_uploads;

  -- Indexed = live uploads in the intake duplicate index (corpus_case_hashes, ADR 0012).
  -- The legacy V21 index (corpus_index_batches) stopped taking archives on 2026-12-10
  -- and is reported separately as legacy_v21_indexed_count.
  SELECT COUNT(*) INTO v_indexed_batches
  FROM public.corpus_uploads u
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
    AND EXISTS (SELECT 1 FROM public.corpus_case_hashes h WHERE h.upload_id = u.id);

  SELECT COUNT(*) INTO v_legacy_indexed
  FROM public.corpus_index_batches
  WHERE indexed_active = true;

  SELECT COUNT(*) INTO v_without_hashes
  FROM public.corpus_uploads u
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
    AND COALESCE(cardinality(u.v21_case_raw_hashes), 0) = 0;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', u.id,
    'batch_id', u.batch_id,
    'corpus_seq', u.corpus_seq,
    'storage_path', u.storage_path,
    'storage_provider', u.storage_provider,
    'status', u.status
  ) ORDER BY u.created_at ASC, u.id ASC), '[]'::jsonb)
  INTO v_missing_from_storage
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND CASE
      WHEN u.storage_provider = 'r2' THEN
        NOT EXISTS (SELECT 1 FROM public.corpus_r2_objects r WHERE r.name = u.storage_path)
      ELSE
        NOT EXISTS (
          SELECT 1 FROM storage.objects o
          WHERE o.bucket_id = 'corpus-archives' AND o.name = u.storage_path
        )
    END;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'storage_path', o.name,
    'created_at', o.created_at
  ) ORDER BY o.created_at ASC, o.name ASC), '[]'::jsonb)
  INTO v_orphaned_storage
  FROM storage.objects o
  LEFT JOIN public.corpus_uploads u
    ON u.storage_path = o.name
  WHERE o.bucket_id = 'corpus-archives' AND u.id IS NULL;

  RETURN jsonb_build_object(
    'storage_objects_count', v_supabase_count + v_r2_count,
    'supabase_objects_count', v_supabase_count,
    'r2_objects_count', v_r2_count,
    'db_total_uploads', v_total_uploads,
    'db_published_uploads', v_published_uploads,
    'db_failed_uploads', v_failed_uploads,
    'db_missing_seq_uploads', v_missing_seq_uploads,
    'indexed_archives_count', v_indexed_batches,
    'legacy_v21_indexed_count', v_legacy_indexed,
    'uploads_without_case_hashes', v_without_hashes,
    'missing_from_storage', v_missing_from_storage,
    'orphaned_storage_objects', v_orphaned_storage
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_corpus_storage_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_storage_audit() TO service_role;
