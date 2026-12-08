-- ============================================================================
-- Global Disk Serials (1..N up to Millions+) & Contributor 1..K View Serials
-- ============================================================================

-- 1. Prevent Postgres lpad() truncation when corpus_seq >= 1,000,000
CREATE OR REPLACE FUNCTION public.format_corpus_serial_filename(p_seq BIGINT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_seq IS NULL OR p_seq < 1 THEN NULL
    WHEN length(p_seq::text) >= 6 THEN 'corpus_' || p_seq::text || '.zip'
    ELSE 'corpus_' || lpad(p_seq::text, 6, '0') || '.zip'
  END;
$$;

-- 2. Enhance list_corpus_uploads_page:
--    - Supports searching by canonical filename (`corpus_003647.zip`, `corpus_3647`) or storage_path
--    - Returns per-contributor `contributor_seq` (1..K in upload order) when `p_mine_only = true`,
--      and NULL when `p_mine_only = false` (Admin oversight uses global `corpus_seq`)
DROP FUNCTION IF EXISTS public.list_corpus_uploads_page(
  TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT, INT
);

CREATE OR REPLACE FUNCTION public.list_corpus_uploads_page(
  p_scope TEXT DEFAULT 'active',
  p_mine_only BOOLEAN DEFAULT false,
  p_include_all_non_trashed_in_active BOOLEAN DEFAULT false,
  p_contributor_id UUID DEFAULT NULL,
  p_status_filter TEXT DEFAULT 'all',
  p_dataset_name TEXT DEFAULT 'all',
  p_search TEXT DEFAULT '',
  p_matching_contributor_ids UUID[] DEFAULT NULL,
  p_sort_order TEXT DEFAULT 'desc',
  p_limit INT DEFAULT 100,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  corpus_seq INTEGER,
  contributor_seq BIGINT,
  batch_id UUID,
  uploaded_by UUID,
  original_filename TEXT,
  storage_path TEXT,
  file_size_bytes BIGINT,
  sha256 TEXT,
  mime_type TEXT,
  dataset_name TEXT,
  model_version TEXT,
  status TEXT,
  error_message TEXT,
  is_trashed BOOLEAN,
  trashed_at TIMESTAMPTZ,
  trashed_by UUID,
  training_status TEXT,
  training_queued_at TIMESTAMPTZ,
  in_quality_queue BOOLEAN,
  quality_status TEXT,
  quality_notes TEXT,
  quality_queued_at TIMESTAMPTZ,
  quality_checked_at TIMESTAMPTZ,
  completed_at TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_scope TEXT := COALESCE(NULLIF(trim(p_scope), ''), 'active');
  v_sort TEXT := CASE WHEN lower(trim(COALESCE(p_sort_order, 'desc'))) = 'asc' THEN 'asc' ELSE 'desc' END;
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_search TEXT := trim(COALESCE(p_search, ''));
  v_search_nohash TEXT := CASE WHEN v_search LIKE '#%' THEN substr(v_search, 2) ELSE v_search END;
  v_search_serial_token TEXT := CASE
    WHEN v_search_nohash ~* '^corpus_0*([0-9]{1,9})(\.zip)?$'
      THEN regexp_replace(v_search_nohash, '^corpus_0*([0-9]{1,9})(\.zip)?$', '\1', 'i')
    ELSE v_search_nohash
  END;
  v_seq_target INTEGER := CASE WHEN v_search_serial_token ~ '^[0-9]{1,9}$' THEN v_search_serial_token::INTEGER ELSE NULL END;
  v_search_like TEXT := CASE WHEN v_search <> '' THEN '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%' ELSE NULL END;
  v_sha_prefix TEXT := CASE WHEN length(v_search) >= 4 AND v_search ~ '^[0-9a-fA-F]+$' THEN lower(v_search) || '%' ELSE NULL END;
  v_status TEXT := COALESCE(NULLIF(trim(p_status_filter), ''), 'all');
  v_dataset TEXT := COALESCE(NULLIF(trim(p_dataset_name), ''), 'all');
  v_uid UUID := auth.uid();
BEGIN
  IF p_mine_only THEN
    RETURN QUERY
    WITH mine_serials AS (
      SELECT
        m.id AS upload_id,
        ROW_NUMBER() OVER (
          ORDER BY m.created_at ASC, m.id ASC
        )::BIGINT AS c_seq
      FROM public.corpus_uploads m
      WHERE m.uploaded_by = v_uid
        AND m.is_trashed = (v_scope = 'trash')
        AND m.status <> 'failed'
    )
    SELECT
      cu.id,
      cu.corpus_seq,
      ms.c_seq AS contributor_seq,
      cu.batch_id,
      cu.uploaded_by,
      cu.original_filename,
      cu.storage_path,
      cu.file_size_bytes,
      cu.sha256,
      cu.mime_type,
      cu.dataset_name,
      cu.model_version,
      cu.status,
      cu.error_message,
      cu.is_trashed,
      cu.trashed_at,
      cu.trashed_by,
      cu.training_status,
      cu.training_queued_at,
      cu.in_quality_queue,
      cu.quality_status,
      cu.quality_notes,
      cu.quality_queued_at,
      cu.quality_checked_at,
      cu.completed_at,
      cu.created_at
    FROM public.corpus_uploads cu
    LEFT JOIN mine_serials ms ON ms.upload_id = cu.id
    WHERE
      cu.uploaded_by = v_uid
      AND (p_contributor_id IS NULL OR cu.uploaded_by = p_contributor_id)
      AND (v_dataset = 'all' OR cu.dataset_name = v_dataset)
      AND (
        CASE v_scope
          WHEN 'trash' THEN cu.is_trashed = true
          WHEN 'quality_check' THEN cu.is_trashed = false AND cu.in_quality_queue = true
          WHEN 'training' THEN cu.is_trashed = false AND cu.in_quality_queue = false AND cu.training_status = 'in_training'
          ELSE
            cu.is_trashed = false
            AND (p_include_all_non_trashed_in_active OR (cu.in_quality_queue = false AND cu.training_status <> 'in_training'))
        END
      )
      AND (
        v_status = 'all'
        OR public.matches_corpus_status_filter(cu.status, cu.training_status, cu.quality_status, cu.in_quality_queue, v_status)
      )
      AND (
        v_search = ''
        OR (v_seq_target IS NOT NULL AND ms.c_seq = v_seq_target::BIGINT)
        OR (v_sha_prefix IS NOT NULL AND lower(cu.sha256) LIKE v_sha_prefix)
        OR cu.original_filename ILIKE v_search_like ESCAPE '\'
        OR (cu.batch_id::text) ILIKE v_search_like ESCAPE '\'
        OR cu.dataset_name ILIKE v_search_like ESCAPE '\'
        OR (cu.quality_notes IS NOT NULL AND cu.quality_notes ILIKE v_search_like ESCAPE '\')
        OR (p_matching_contributor_ids IS NOT NULL AND cu.uploaded_by = ANY(p_matching_contributor_ids))
      )
    ORDER BY
      CASE WHEN v_sort = 'asc' AND v_scope = 'trash' THEN COALESCE(cu.trashed_at, cu.created_at) END ASC NULLS LAST,
      CASE WHEN v_sort = 'asc' AND v_scope = 'quality_check' THEN COALESCE(cu.quality_queued_at, cu.created_at) END ASC NULLS LAST,
      CASE WHEN v_sort = 'asc' AND v_scope = 'training' THEN COALESCE(cu.training_queued_at, cu.created_at) END ASC NULLS LAST,
      CASE WHEN v_sort = 'asc' AND v_scope = 'active' THEN cu.created_at END ASC,
      CASE WHEN v_sort = 'desc' AND v_scope = 'trash' THEN COALESCE(cu.trashed_at, cu.created_at) END DESC NULLS LAST,
      CASE WHEN v_sort = 'desc' AND v_scope = 'quality_check' THEN COALESCE(cu.quality_queued_at, cu.created_at) END DESC NULLS LAST,
      CASE WHEN v_sort = 'desc' AND v_scope = 'training' THEN COALESCE(cu.training_queued_at, cu.created_at) END DESC NULLS LAST,
      CASE WHEN v_sort = 'desc' AND v_scope = 'active' THEN cu.created_at END DESC,
      CASE WHEN v_sort = 'asc' THEN cu.id END ASC,
      CASE WHEN v_sort = 'desc' THEN cu.id END DESC
    LIMIT v_limit
    OFFSET v_offset;
  ELSE
    RETURN QUERY
    SELECT
      cu.id,
      cu.corpus_seq,
      NULL::BIGINT AS contributor_seq,
      cu.batch_id,
      cu.uploaded_by,
      cu.original_filename,
      cu.storage_path,
      cu.file_size_bytes,
      cu.sha256,
      cu.mime_type,
      cu.dataset_name,
      cu.model_version,
      cu.status,
      cu.error_message,
      cu.is_trashed,
      cu.trashed_at,
      cu.trashed_by,
      cu.training_status,
      cu.training_queued_at,
      cu.in_quality_queue,
      cu.quality_status,
      cu.quality_notes,
      cu.quality_queued_at,
      cu.quality_checked_at,
      cu.completed_at,
      cu.created_at
    FROM public.corpus_uploads cu
    WHERE
      (p_contributor_id IS NULL OR cu.uploaded_by = p_contributor_id)
      AND (v_dataset = 'all' OR cu.dataset_name = v_dataset)
      AND (
        CASE v_scope
          WHEN 'trash' THEN cu.is_trashed = true
          WHEN 'quality_check' THEN cu.is_trashed = false AND cu.in_quality_queue = true
          WHEN 'training' THEN cu.is_trashed = false AND cu.in_quality_queue = false AND cu.training_status = 'in_training'
          ELSE
            cu.is_trashed = false
            AND (p_include_all_non_trashed_in_active OR (cu.in_quality_queue = false AND cu.training_status <> 'in_training'))
        END
      )
      AND (
        v_status = 'all'
        OR public.matches_corpus_status_filter(cu.status, cu.training_status, cu.quality_status, cu.in_quality_queue, v_status)
      )
      AND (
        v_search = ''
        OR (v_seq_target IS NOT NULL AND cu.corpus_seq = v_seq_target)
        OR (v_sha_prefix IS NOT NULL AND lower(cu.sha256) LIKE v_sha_prefix)
        OR cu.original_filename ILIKE v_search_like ESCAPE '\'
        OR cu.storage_path ILIKE v_search_like ESCAPE '\'
        OR (cu.batch_id::text) ILIKE v_search_like ESCAPE '\'
        OR cu.dataset_name ILIKE v_search_like ESCAPE '\'
        OR (cu.quality_notes IS NOT NULL AND cu.quality_notes ILIKE v_search_like ESCAPE '\')
        OR (p_matching_contributor_ids IS NOT NULL AND cu.uploaded_by = ANY(p_matching_contributor_ids))
      )
    ORDER BY
      CASE WHEN v_sort = 'asc' AND v_scope = 'trash' THEN COALESCE(cu.trashed_at, cu.created_at) END ASC NULLS LAST,
      CASE WHEN v_sort = 'asc' AND v_scope = 'quality_check' THEN COALESCE(cu.quality_queued_at, cu.created_at) END ASC NULLS LAST,
      CASE WHEN v_sort = 'asc' AND v_scope = 'training' THEN COALESCE(cu.training_queued_at, cu.created_at) END ASC NULLS LAST,
      CASE WHEN v_sort = 'asc' AND v_scope = 'active' THEN cu.created_at END ASC,
      CASE WHEN v_sort = 'desc' AND v_scope = 'trash' THEN COALESCE(cu.trashed_at, cu.created_at) END DESC NULLS LAST,
      CASE WHEN v_sort = 'desc' AND v_scope = 'quality_check' THEN COALESCE(cu.quality_queued_at, cu.created_at) END DESC NULLS LAST,
      CASE WHEN v_sort = 'desc' AND v_scope = 'training' THEN COALESCE(cu.training_queued_at, cu.created_at) END DESC NULLS LAST,
      CASE WHEN v_sort = 'desc' AND v_scope = 'active' THEN cu.created_at END DESC,
      CASE WHEN v_sort = 'asc' THEN cu.id END ASC,
      CASE WHEN v_sort = 'desc' THEN cu.id END DESC
    LIMIT v_limit
    OFFSET v_offset;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.list_corpus_uploads_page(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_corpus_uploads_page(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT, INT) TO authenticated;
