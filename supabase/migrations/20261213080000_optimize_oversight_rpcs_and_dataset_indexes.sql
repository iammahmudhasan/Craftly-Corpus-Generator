-- Optimize Admin Oversight RPCs and dataset lookup indexes for 1M+ corpus scale.

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_dataset_name
  ON public.corpus_uploads (dataset_name);

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_uploaded_by_dataset
  ON public.corpus_uploads (uploaded_by, dataset_name);

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_all_created_at
  ON public.corpus_uploads (created_at DESC, id DESC)
  WHERE is_trashed = false;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_qc_tab_eff_sort
  ON public.corpus_uploads (COALESCE(quality_queued_at, created_at) DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_training_tab_eff_sort
  ON public.corpus_uploads (COALESCE(training_queued_at, created_at) DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status = 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_trash_tab_eff_sort
  ON public.corpus_uploads (COALESCE(trashed_at, created_at) DESC, id DESC)
  WHERE is_trashed = true;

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
  v_scope_sql TEXT;
  v_order_sql TEXT;
  v_extra_where TEXT := '';
  v_query TEXT;
BEGIN
  -- All dynamic SQL fragments below are strict static literals so Postgres uses
  -- matching partial indexes without CASE-induced full-table sorts.
  v_scope_sql := CASE v_scope
    WHEN 'trash' THEN 'cu.is_trashed = true'
    WHEN 'quality_check' THEN 'cu.is_trashed = false AND cu.in_quality_queue = true'
    WHEN 'training' THEN 'cu.is_trashed = false AND cu.in_quality_queue = false AND cu.training_status = ''in_training'''
    ELSE CASE WHEN p_include_all_non_trashed_in_active
      THEN 'cu.is_trashed = false'
      ELSE 'cu.is_trashed = false AND cu.in_quality_queue = false AND cu.training_status <> ''in_training'''
    END
  END;

  v_order_sql := CASE v_scope
    WHEN 'trash' THEN CASE WHEN v_sort = 'asc'
      THEN 'COALESCE(cu.trashed_at, cu.created_at) ASC, cu.id ASC'
      ELSE 'COALESCE(cu.trashed_at, cu.created_at) DESC, cu.id DESC'
    END
    WHEN 'quality_check' THEN CASE WHEN v_sort = 'asc'
      THEN 'COALESCE(cu.quality_queued_at, cu.created_at) ASC, cu.id ASC'
      ELSE 'COALESCE(cu.quality_queued_at, cu.created_at) DESC, cu.id DESC'
    END
    WHEN 'training' THEN CASE WHEN v_sort = 'asc'
      THEN 'COALESCE(cu.training_queued_at, cu.created_at) ASC, cu.id ASC'
      ELSE 'COALESCE(cu.training_queued_at, cu.created_at) DESC, cu.id DESC'
    END
    ELSE CASE WHEN v_sort = 'asc'
      THEN 'cu.created_at ASC, cu.id ASC'
      ELSE 'cu.created_at DESC, cu.id DESC'
    END
  END;

  IF p_contributor_id IS NOT NULL THEN
    v_extra_where := v_extra_where || ' AND cu.uploaded_by = $2';
  END IF;
  IF v_dataset <> 'all' THEN
    v_extra_where := v_extra_where || ' AND cu.dataset_name = $3';
  END IF;
  IF v_status <> 'all' THEN
    v_extra_where := v_extra_where || ' AND public.matches_corpus_status_filter(cu.status, cu.training_status, cu.quality_status, cu.in_quality_queue, $4)';
  END IF;

  IF p_mine_only THEN
    IF v_search <> '' THEN
      v_extra_where := v_extra_where || ' AND ('
        || ' ($5::INTEGER IS NOT NULL AND ms.c_seq = $5::BIGINT)'
        || ' OR ($6::TEXT IS NOT NULL AND lower(cu.sha256) LIKE $6)'
        || ' OR cu.original_filename ILIKE $7 ESCAPE ''\'''
        || ' OR (cu.batch_id::text) ILIKE $7 ESCAPE ''\'''
        || ' OR cu.dataset_name ILIKE $7 ESCAPE ''\'''
        || ' OR (cu.quality_notes IS NOT NULL AND cu.quality_notes ILIKE $7 ESCAPE ''\'')'
        || ' OR ($8::UUID[] IS NOT NULL AND cu.uploaded_by = ANY($8))'
        || ')';
    END IF;

    v_query := 'WITH mine_serials AS ('
      || ' SELECT m.id AS upload_id,'
      || ' ROW_NUMBER() OVER (ORDER BY m.created_at ASC, m.id ASC)::BIGINT AS c_seq'
      || ' FROM public.corpus_uploads m'
      || ' WHERE m.uploaded_by = $1 AND m.is_trashed = ($11 = ''trash'') AND m.status <> ''failed'''
      || ') SELECT '
      || ' cu.id, cu.corpus_seq, ms.c_seq AS contributor_seq, cu.batch_id, cu.uploaded_by,'
      || ' cu.original_filename, cu.storage_path, cu.file_size_bytes, cu.sha256, cu.mime_type,'
      || ' cu.dataset_name, cu.model_version, cu.status, cu.error_message, cu.is_trashed,'
      || ' cu.trashed_at, cu.trashed_by, cu.training_status, cu.training_queued_at,'
      || ' cu.in_quality_queue, cu.quality_status, cu.quality_notes, cu.quality_queued_at,'
      || ' cu.quality_checked_at, cu.completed_at, cu.created_at'
      || ' FROM public.corpus_uploads cu'
      || ' LEFT JOIN mine_serials ms ON ms.upload_id = cu.id'
      || ' WHERE cu.uploaded_by = $1 AND ' || v_scope_sql || v_extra_where
      || ' ORDER BY ' || v_order_sql
      || ' LIMIT $9 OFFSET $10';

    RETURN QUERY EXECUTE v_query
      USING v_uid, p_contributor_id, v_dataset, v_status, v_seq_target, v_sha_prefix, v_search_like, p_matching_contributor_ids, v_limit, v_offset, v_scope;
  ELSE
    IF v_search <> '' THEN
      v_extra_where := v_extra_where || ' AND ('
        || ' ($5::INTEGER IS NOT NULL AND cu.corpus_seq = $5)'
        || ' OR ($6::TEXT IS NOT NULL AND lower(cu.sha256) LIKE $6)'
        || ' OR cu.original_filename ILIKE $7 ESCAPE ''\'''
        || ' OR cu.storage_path ILIKE $7 ESCAPE ''\'''
        || ' OR (cu.batch_id::text) ILIKE $7 ESCAPE ''\'''
        || ' OR cu.dataset_name ILIKE $7 ESCAPE ''\'''
        || ' OR (cu.quality_notes IS NOT NULL AND cu.quality_notes ILIKE $7 ESCAPE ''\'')'
        || ' OR ($8::UUID[] IS NOT NULL AND cu.uploaded_by = ANY($8))'
        || ')';
    END IF;

    v_query := 'SELECT '
      || ' cu.id, cu.corpus_seq, NULL::BIGINT AS contributor_seq, cu.batch_id, cu.uploaded_by,'
      || ' cu.original_filename, cu.storage_path, cu.file_size_bytes, cu.sha256, cu.mime_type,'
      || ' cu.dataset_name, cu.model_version, cu.status, cu.error_message, cu.is_trashed,'
      || ' cu.trashed_at, cu.trashed_by, cu.training_status, cu.training_queued_at,'
      || ' cu.in_quality_queue, cu.quality_status, cu.quality_notes, cu.quality_queued_at,'
      || ' cu.quality_checked_at, cu.completed_at, cu.created_at'
      || ' FROM public.corpus_uploads cu'
      || ' WHERE ' || v_scope_sql || v_extra_where
      || ' ORDER BY ' || v_order_sql
      || ' LIMIT $9 OFFSET $10';

    RETURN QUERY EXECUTE v_query
      USING v_uid, p_contributor_id, v_dataset, v_status, v_seq_target, v_sha_prefix, v_search_like, p_matching_contributor_ids, v_limit, v_offset, v_scope;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_corpus_oversight_summary(
  p_scope TEXT DEFAULT 'active',
  p_mine_only BOOLEAN DEFAULT false,
  p_include_all_non_trashed_in_active BOOLEAN DEFAULT false,
  p_contributor_id UUID DEFAULT NULL,
  p_status_filter TEXT DEFAULT 'all',
  p_dataset_name TEXT DEFAULT 'all',
  p_search TEXT DEFAULT '',
  p_matching_contributor_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_scope TEXT := COALESCE(NULLIF(trim(p_scope), ''), 'active');
  v_status TEXT := COALESCE(NULLIF(trim(p_status_filter), ''), 'all');
  v_dataset TEXT := COALESCE(NULLIF(trim(p_dataset_name), ''), 'all');
  v_search TEXT := trim(COALESCE(p_search, ''));
  v_search_nohash TEXT := CASE WHEN v_search LIKE '#%' THEN substr(v_search, 2) ELSE v_search END;
  v_seq_target INTEGER := CASE WHEN v_search_nohash ~ '^[0-9]{1,9}$' THEN v_search_nohash::INTEGER ELSE NULL END;
  v_search_like TEXT := CASE WHEN v_search <> '' THEN '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%' ELSE NULL END;
  v_sha_prefix TEXT := CASE WHEN length(v_search) >= 4 AND v_search ~ '^[0-9a-fA-F]+$' THEN lower(v_search) || '%' ELSE NULL END;
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := private.is_current_user_admin();
  v_use_global_counters BOOLEAN := (
    v_is_admin
    AND NOT p_mine_only
    AND NOT p_include_all_non_trashed_in_active
  );
  v_has_other_filters BOOLEAN := (
    p_contributor_id IS NOT NULL
    OR v_dataset <> 'all'
    OR v_search <> ''
  );
  v_counter RECORD;
  v_tab_active BIGINT := 0;
  v_tab_qc BIGINT := 0;
  v_tab_training BIGINT := 0;
  v_tab_trash BIGINT := 0;
  v_sc_all BIGINT := 0;
  v_sc_queued BIGINT := 0;
  v_sc_in_qc BIGINT := 0;
  v_sc_needs_fix BIGINT := 0;
  v_sc_qc_passed BIGINT := 0;
  v_sc_in_training BIGINT := 0;
  v_sc_completed BIGINT := 0;
  v_sc_failed BIGINT := 0;
  v_filtered_total BIGINT := 0;
  v_datasets TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF v_use_global_counters THEN
    SELECT * INTO v_counter
    FROM public.corpus_oversight_counters
    WHERE id = 'global';

    v_tab_active := COALESCE(v_counter.active_count, 0);
    v_tab_qc := COALESCE(v_counter.quality_check_count, 0);
    v_tab_training := COALESCE(v_counter.training_count, 0);
    v_tab_trash := COALESCE(v_counter.trashed_count, 0);
  ELSE
    SELECT
      COUNT(*) FILTER (WHERE NOT cu.is_trashed AND (p_include_all_non_trashed_in_active OR (NOT cu.in_quality_queue AND cu.training_status <> 'in_training')))::BIGINT,
      COUNT(*) FILTER (WHERE NOT cu.is_trashed AND cu.in_quality_queue)::BIGINT,
      COUNT(*) FILTER (WHERE NOT cu.is_trashed AND NOT cu.in_quality_queue AND cu.training_status = 'in_training')::BIGINT,
      COUNT(*) FILTER (WHERE cu.is_trashed)::BIGINT
    INTO v_tab_active, v_tab_qc, v_tab_training, v_tab_trash
    FROM public.corpus_uploads cu
    WHERE (NOT p_mine_only OR cu.uploaded_by = v_uid);
  END IF;

  IF v_use_global_counters AND NOT v_has_other_filters THEN
    IF v_scope = 'active' THEN
      v_sc_all := v_tab_active;
      v_sc_queued := COALESCE(v_counter.active_queued_count, 0);
      v_sc_in_qc := 0;
      v_sc_needs_fix := COALESCE(v_counter.active_needs_fix_count, 0);
      v_sc_qc_passed := COALESCE(v_counter.active_qc_passed_count, 0);
      v_sc_in_training := 0;
      v_sc_completed := COALESCE(v_counter.active_completed_count, 0);
      v_sc_failed := COALESCE(v_counter.active_failed_count, 0);
    ELSIF v_scope = 'quality_check' THEN
      v_sc_all := v_tab_qc;
      v_sc_queued := 0;
      v_sc_in_qc := v_tab_qc;
      v_sc_needs_fix := COALESCE(v_counter.qc_needs_fix_count, 0);
      v_sc_qc_passed := COALESCE(v_counter.qc_passed_count, 0);
      v_sc_in_training := 0;
      v_sc_completed := 0;
      v_sc_failed := 0;
    ELSIF v_scope = 'training' THEN
      v_sc_all := v_tab_training;
      v_sc_in_training := v_tab_training;
      SELECT
        COUNT(*) FILTER (WHERE cu.quality_status = 'needs_fix')::BIGINT,
        COUNT(*) FILTER (WHERE cu.quality_status = 'quality_passed')::BIGINT,
        COUNT(*) FILTER (WHERE cu.status = 'failed')::BIGINT
      INTO v_sc_needs_fix, v_sc_qc_passed, v_sc_failed
      FROM public.corpus_uploads cu
      WHERE cu.is_trashed = false AND cu.in_quality_queue = false AND cu.training_status = 'in_training';
    ELSE
      v_sc_all := v_tab_trash;
      v_sc_queued := COALESCE(v_counter.trash_queued_count, 0);
      v_sc_in_training := COALESCE(v_counter.trash_in_training_count, 0);
      v_sc_completed := COALESCE(v_counter.trash_completed_count, 0);
      v_sc_failed := COALESCE(v_counter.trash_failed_count, 0);
      SELECT
        COUNT(*) FILTER (WHERE cu.in_quality_queue OR cu.quality_status = 'in_quality_check')::BIGINT,
        COUNT(*) FILTER (WHERE cu.quality_status = 'needs_fix')::BIGINT,
        COUNT(*) FILTER (WHERE cu.quality_status = 'quality_passed')::BIGINT
      INTO v_sc_in_qc, v_sc_needs_fix, v_sc_qc_passed
      FROM public.corpus_uploads cu
      WHERE cu.is_trashed = true;
    END IF;
  ELSE
    SELECT
      COUNT(*)::BIGINT,
      COUNT(*) FILTER (WHERE cu.status = 'queued' AND NOT cu.in_quality_queue AND cu.training_status <> 'in_training')::BIGINT,
      COUNT(*) FILTER (WHERE cu.in_quality_queue OR cu.quality_status = 'in_quality_check')::BIGINT,
      COUNT(*) FILTER (WHERE cu.quality_status = 'needs_fix')::BIGINT,
      COUNT(*) FILTER (WHERE cu.quality_status = 'quality_passed')::BIGINT,
      COUNT(*) FILTER (WHERE NOT cu.in_quality_queue AND (cu.training_status = 'in_training' OR cu.status = 'processing'))::BIGINT,
      COUNT(*) FILTER (WHERE cu.training_status = 'completed' OR cu.status = 'completed')::BIGINT,
      COUNT(*) FILTER (WHERE cu.status = 'failed')::BIGINT
    INTO
      v_sc_all,
      v_sc_queued,
      v_sc_in_qc,
      v_sc_needs_fix,
      v_sc_qc_passed,
      v_sc_in_training,
      v_sc_completed,
      v_sc_failed
    FROM public.corpus_uploads cu
    WHERE
      (NOT p_mine_only OR cu.uploaded_by = v_uid)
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
        v_search = ''
        OR (v_seq_target IS NOT NULL AND cu.corpus_seq = v_seq_target)
        OR (v_sha_prefix IS NOT NULL AND lower(cu.sha256) LIKE v_sha_prefix)
        OR cu.original_filename ILIKE v_search_like ESCAPE '\'
        OR (cu.batch_id::text) ILIKE v_search_like ESCAPE '\'
        OR cu.dataset_name ILIKE v_search_like ESCAPE '\'
        OR (cu.quality_notes IS NOT NULL AND cu.quality_notes ILIKE v_search_like ESCAPE '\')
        OR (p_matching_contributor_ids IS NOT NULL AND cu.uploaded_by = ANY(p_matching_contributor_ids))
      );
  END IF;

  v_filtered_total := CASE v_status
    WHEN 'all' THEN v_sc_all
    WHEN 'queued' THEN v_sc_queued
    WHEN 'quality_check' THEN v_sc_in_qc
    WHEN 'in_quality_check' THEN v_sc_in_qc
    WHEN 'needs_fix' THEN v_sc_needs_fix
    WHEN 'quality_passed' THEN v_sc_qc_passed
    WHEN 'in_training' THEN v_sc_in_training
    WHEN 'processing' THEN v_sc_in_training
    WHEN 'completed' THEN v_sc_completed
    WHEN 'failed' THEN v_sc_failed
    ELSE v_sc_all
  END;

  -- Loose index scan: O(distinct datasets) instead of scanning every heap page.
  IF NOT p_mine_only THEN
    WITH RECURSIVE d AS (
      (
        SELECT cu.dataset_name
        FROM public.corpus_uploads cu
        ORDER BY cu.dataset_name ASC
        LIMIT 1
      )
      UNION ALL
      SELECT (
        SELECT cu.dataset_name
        FROM public.corpus_uploads cu
        WHERE cu.dataset_name > d.dataset_name
        ORDER BY cu.dataset_name ASC
        LIMIT 1
      )
      FROM d
      WHERE d.dataset_name IS NOT NULL
    )
    SELECT COALESCE(ARRAY(
      SELECT d.dataset_name
      FROM d
      WHERE d.dataset_name IS NOT NULL
      ORDER BY d.dataset_name ASC
      LIMIT 50
    ), ARRAY[]::TEXT[])
    INTO v_datasets;
  ELSE
    WITH RECURSIVE d AS (
      (
        SELECT cu.dataset_name
        FROM public.corpus_uploads cu
        WHERE cu.uploaded_by = v_uid
        ORDER BY cu.dataset_name ASC
        LIMIT 1
      )
      UNION ALL
      SELECT (
        SELECT cu.dataset_name
        FROM public.corpus_uploads cu
        WHERE cu.uploaded_by = v_uid AND cu.dataset_name > d.dataset_name
        ORDER BY cu.dataset_name ASC
        LIMIT 1
      )
      FROM d
      WHERE d.dataset_name IS NOT NULL
    )
    SELECT COALESCE(ARRAY(
      SELECT d.dataset_name
      FROM d
      WHERE d.dataset_name IS NOT NULL
      ORDER BY d.dataset_name ASC
      LIMIT 50
    ), ARRAY[]::TEXT[])
    INTO v_datasets;
  END IF;

  RETURN jsonb_build_object(
    'tab_counts', jsonb_build_object(
      'active', v_tab_active,
      'quality_check', v_tab_qc,
      'training', v_tab_training,
      'trashed', v_tab_trash
    ),
    'status_counts', jsonb_build_object(
      'all', v_sc_all,
      'queued', v_sc_queued,
      'in_quality_check', v_sc_in_qc,
      'needs_fix', v_sc_needs_fix,
      'quality_passed', v_sc_qc_passed,
      'in_training', v_sc_in_training,
      'completed', v_sc_completed,
      'failed', v_sc_failed
    ),
    'filtered_total', v_filtered_total,
    'datasets', to_jsonb(v_datasets)
  );
END;
$$;
