-- ============================================================================
-- 21. High-Throughput Batch Upload RPC & Instant Case-Hash Deduplication
-- ============================================================================

-- 1. Persist V21 batch_id & inner case raw_sha256 hashes on corpus_uploads
--    so cross-user inner-case deduplication works in <1ms without waiting for reconcile
ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS v21_batch_id TEXT,
  ADD COLUMN IF NOT EXISTS v21_case_raw_hashes TEXT[];

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_v21_batch_id
  ON public.corpus_uploads (v21_batch_id)
  WHERE v21_batch_id IS NOT NULL AND status <> 'failed' AND is_trashed = false;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_v21_case_hashes
  ON public.corpus_uploads USING gin (v21_case_raw_hashes)
  WHERE v21_case_raw_hashes IS NOT NULL AND status <> 'failed' AND is_trashed = false;

-- 2. Support pre-assigned gapless batch serials inside assign_corpus_upload_serial()
--    when called from submit_corpus_uploads_batch() under pg_advisory_xact_lock
CREATE OR REPLACE FUNCTION public.assign_corpus_upload_serial()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_serial BIGINT;
  v_dup_seq INTEGER;
BEGIN
  IF current_setting('craftly.repairing_seq', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' AND current_setting('craftly.batch_assigning_seq', true) = 'on' AND NEW.corpus_seq IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'failed' OR COALESCE(NEW.is_trashed, false) = true THEN
      NEW.corpus_seq := NULL;
      RETURN NEW;
    END IF;

    PERFORM set_config('statement_timeout', '30000', true);
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

    IF NEW.sha256 IS NOT NULL AND length(trim(NEW.sha256)) > 0 THEN
      SELECT u.corpus_seq INTO v_dup_seq
      FROM public.corpus_uploads u
      WHERE u.sha256 = NEW.sha256
        AND u.is_trashed = false
        AND u.status <> 'failed'
        AND u.id <> NEW.id
      LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'duplicate_corpus_sha256: Archive already uploaded'
          USING ERRCODE = '23505';
      END IF;
    END IF;

    IF NEW.content_sha256 IS NOT NULL AND length(trim(NEW.content_sha256)) > 0 THEN
      SELECT u.corpus_seq INTO v_dup_seq
      FROM public.corpus_uploads u
      WHERE u.content_sha256 = NEW.content_sha256
        AND u.is_trashed = false
        AND u.status <> 'failed'
        AND u.id <> NEW.id
      LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'duplicate_corpus_content_sha256: Identical inner archive data already uploaded'
          USING ERRCODE = '23505';
      END IF;
    END IF;

    IF NEW.v21_batch_id IS NOT NULL AND length(trim(NEW.v21_batch_id)) > 0 THEN
      SELECT u.corpus_seq INTO v_dup_seq
      FROM public.corpus_uploads u
      WHERE u.v21_batch_id = NEW.v21_batch_id
        AND u.is_trashed = false
        AND u.status <> 'failed'
        AND u.id <> NEW.id
      LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'duplicate_corpus_v21_batch_id: Duplicate batch ID already uploaded'
          USING ERRCODE = '23505';
      END IF;
    END IF;

    IF NEW.v21_case_raw_hashes IS NOT NULL AND array_length(NEW.v21_case_raw_hashes, 1) > 0 THEN
      SELECT u.corpus_seq INTO v_dup_seq
      FROM public.corpus_uploads u
      WHERE u.v21_case_raw_hashes && NEW.v21_case_raw_hashes
        AND u.is_trashed = false
        AND u.status <> 'failed'
        AND u.id <> NEW.id
      LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'duplicate_corpus_v21_case_content: Identical inner corpus case data already uploaded'
          USING ERRCODE = '23505';
      END IF;
    END IF;

    SELECT COALESCE(MAX(corpus_seq), 0) + 1 INTO next_serial
    FROM public.corpus_uploads
    WHERE corpus_seq IS NOT NULL;

    NEW.corpus_seq := next_serial;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'failed' OR COALESCE(NEW.is_trashed, false) = true THEN
      NEW.corpus_seq := NULL;
    ELSIF OLD.corpus_seq IS NOT NULL AND OLD.corpus_seq >= 1 AND COALESCE(OLD.is_trashed, false) = false AND OLD.status <> 'failed' THEN
      NEW.corpus_seq := OLD.corpus_seq;
    ELSE
      PERFORM set_config('statement_timeout', '30000', true);
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

      IF NEW.sha256 IS NOT NULL AND length(trim(NEW.sha256)) > 0 THEN
        SELECT u.corpus_seq INTO v_dup_seq
        FROM public.corpus_uploads u
        WHERE u.sha256 = NEW.sha256
          AND u.is_trashed = false
          AND u.status <> 'failed'
          AND u.id <> NEW.id
        LIMIT 1;
        IF FOUND THEN
          RAISE EXCEPTION 'duplicate_corpus_sha256: Archive already uploaded'
            USING ERRCODE = '23505';
        END IF;
      END IF;

      IF NEW.content_sha256 IS NOT NULL AND length(trim(NEW.content_sha256)) > 0 THEN
        SELECT u.corpus_seq INTO v_dup_seq
        FROM public.corpus_uploads u
        WHERE u.content_sha256 = NEW.content_sha256
          AND u.is_trashed = false
          AND u.status <> 'failed'
          AND u.id <> NEW.id
        LIMIT 1;
        IF FOUND THEN
          RAISE EXCEPTION 'duplicate_corpus_content_sha256: Identical inner archive data already uploaded'
            USING ERRCODE = '23505';
        END IF;
      END IF;

      IF NEW.v21_batch_id IS NOT NULL AND length(trim(NEW.v21_batch_id)) > 0 THEN
        SELECT u.corpus_seq INTO v_dup_seq
        FROM public.corpus_uploads u
        WHERE u.v21_batch_id = NEW.v21_batch_id
          AND u.is_trashed = false
          AND u.status <> 'failed'
          AND u.id <> NEW.id
        LIMIT 1;
        IF FOUND THEN
          RAISE EXCEPTION 'duplicate_corpus_v21_batch_id: Duplicate batch ID already uploaded'
            USING ERRCODE = '23505';
        END IF;
      END IF;

      IF NEW.v21_case_raw_hashes IS NOT NULL AND array_length(NEW.v21_case_raw_hashes, 1) > 0 THEN
        SELECT u.corpus_seq INTO v_dup_seq
        FROM public.corpus_uploads u
        WHERE u.v21_case_raw_hashes && NEW.v21_case_raw_hashes
          AND u.is_trashed = false
          AND u.status <> 'failed'
          AND u.id <> NEW.id
        LIMIT 1;
        IF FOUND THEN
          RAISE EXCEPTION 'duplicate_corpus_v21_case_content: Identical inner corpus case data already uploaded'
            USING ERRCODE = '23505';
        END IF;
      END IF;

      IF OLD.corpus_seq IS NOT NULL AND OLD.corpus_seq >= 1 THEN
        NEW.corpus_seq := OLD.corpus_seq;
      ELSE
        SELECT COALESCE(MAX(corpus_seq), 0) + 1 INTO next_serial
        FROM public.corpus_uploads
        WHERE corpus_seq IS NOT NULL;
        NEW.corpus_seq := next_serial;
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_corpus_upload_serial() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_corpus_upload_serial() TO service_role;

-- 3. Update global preflight duplicate check to also probe corpus_uploads.v21_batch_id & v21_case_raw_hashes
CREATE OR REPLACE FUNCTION public.check_corpus_duplicates_batch(p_items JSONB)
RETURNS TABLE (
  item_id TEXT,
  is_duplicate BOOLEAN,
  match_type TEXT,
  reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_all_shas TEXT[];
  v_all_contents TEXT[];
  v_all_v21_batches TEXT[];
  v_all_case_hashes TEXT[];
  v_all_case_ids TEXT[];

  v_matched_upload_shas TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_contents TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_case_hashes TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_shas TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_batches TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_case_hashes TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_case_ids TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF (SELECT auth.uid()) IS NULL
     AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  PERFORM set_config('statement_timeout', '30000', true);

  DROP TABLE IF EXISTS pg_temp._dup_check_items;
  CREATE TEMP TABLE _dup_check_items (
    ord INTEGER NOT NULL,
    item_id TEXT,
    sha256 TEXT,
    content_sha256 TEXT,
    v21_batch_id TEXT,
    case_raw_hashes TEXT[],
    case_ids TEXT[]
  ) ON COMMIT DROP;

  INSERT INTO _dup_check_items
  SELECT
    t.ord::INTEGER,
    t.elem->>'id',
    NULLIF(lower(trim(t.elem->>'sha256')), ''),
    NULLIF(lower(trim(t.elem->>'content_sha256')), ''),
    NULLIF(trim(t.elem->>'batch_id'), ''),
    COALESCE(
      ARRAY(
        SELECT jsonb_array_elements_text(t.elem->'case_raw_hashes')
        WHERE jsonb_typeof(t.elem->'case_raw_hashes') = 'array'
      ),
      ARRAY[]::TEXT[]
    ),
    COALESCE(
      ARRAY(
        SELECT jsonb_array_elements_text(t.elem->'case_ids')
        WHERE jsonb_typeof(t.elem->'case_ids') = 'array'
      ),
      ARRAY[]::TEXT[]
    )
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
  WHERE t.ord <= 500;

  SELECT
    ARRAY(SELECT DISTINCT sha256 FROM _dup_check_items WHERE sha256 IS NOT NULL),
    ARRAY(SELECT DISTINCT content_sha256 FROM _dup_check_items WHERE content_sha256 IS NOT NULL),
    ARRAY(SELECT DISTINCT v21_batch_id FROM _dup_check_items WHERE v21_batch_id IS NOT NULL),
    ARRAY(SELECT DISTINCT h FROM _dup_check_items, LATERAL unnest(case_raw_hashes) h WHERE h IS NOT NULL),
    ARRAY(SELECT DISTINCT c FROM _dup_check_items, LATERAL unnest(case_ids) c WHERE c IS NOT NULL)
  INTO v_all_shas, v_all_contents, v_all_v21_batches, v_all_case_hashes, v_all_case_ids;

  IF COALESCE(array_length(v_all_shas, 1), 0) > 0 THEN
    SELECT COALESCE(array_agg(DISTINCT u.sha256), ARRAY[]::TEXT[])
    INTO v_matched_upload_shas
    FROM public.corpus_uploads u
    WHERE u.sha256 = ANY(v_all_shas)
      AND u.is_trashed = false
      AND u.status <> 'failed';

    SELECT COALESCE(array_agg(DISTINCT b.source_sha256), ARRAY[]::TEXT[])
    INTO v_matched_idx_shas
    FROM public.corpus_index_batches b
    WHERE b.source_sha256 = ANY(v_all_shas)
      AND b.indexed_active = true;
  END IF;

  IF COALESCE(array_length(v_all_contents, 1), 0) > 0 THEN
    SELECT COALESCE(array_agg(DISTINCT u.content_sha256), ARRAY[]::TEXT[])
    INTO v_matched_upload_contents
    FROM public.corpus_uploads u
    WHERE u.content_sha256 = ANY(v_all_contents)
      AND u.is_trashed = false
      AND u.status <> 'failed';
  END IF;

  IF COALESCE(array_length(v_all_v21_batches, 1), 0) > 0 THEN
    SELECT COALESCE(array_agg(DISTINCT u.v21_batch_id), ARRAY[]::TEXT[])
    INTO v_matched_upload_v21_batches
    FROM public.corpus_uploads u
    WHERE u.v21_batch_id = ANY(v_all_v21_batches)
      AND u.is_trashed = false
      AND u.status <> 'failed';

    SELECT COALESCE(array_agg(DISTINCT b.batch_id), ARRAY[]::TEXT[])
    INTO v_matched_idx_batches
    FROM public.corpus_index_batches b
    WHERE b.batch_id = ANY(v_all_v21_batches)
      AND b.indexed_active = true;
  END IF;

  IF COALESCE(array_length(v_all_case_hashes, 1), 0) > 0 THEN
    SELECT COALESCE(array_agg(DISTINCT h), ARRAY[]::TEXT[])
    INTO v_matched_upload_case_hashes
    FROM public.corpus_uploads u,
         LATERAL unnest(u.v21_case_raw_hashes) AS h
    WHERE u.v21_case_raw_hashes && v_all_case_hashes
      AND u.is_trashed = false
      AND u.status <> 'failed'
      AND h = ANY(v_all_case_hashes);

    WITH raw_hits AS MATERIALIZED (
      SELECT c.batch_id, c.raw_sha256
      FROM public.corpus_index_cases c
      WHERE c.raw_sha256 = ANY(v_all_case_hashes)
    )
    SELECT COALESCE(array_agg(DISTINCT r.raw_sha256), ARRAY[]::TEXT[])
    INTO v_matched_idx_case_hashes
    FROM raw_hits r
    JOIN public.corpus_index_batches b ON b.batch_id = r.batch_id
    WHERE b.indexed_active = true;
  END IF;

  IF COALESCE(array_length(v_all_case_ids, 1), 0) > 0 THEN
    WITH cid_hits AS MATERIALIZED (
      SELECT c.batch_id, c.cid
      FROM public.corpus_index_cases c
      WHERE c.cid = ANY(v_all_case_ids)
    )
    SELECT COALESCE(array_agg(DISTINCT r.cid), ARRAY[]::TEXT[])
    INTO v_matched_idx_case_ids
    FROM cid_hits r
    JOIN public.corpus_index_batches b ON b.batch_id = r.batch_id
    WHERE b.indexed_active = true;
  END IF;

  RETURN QUERY
  SELECT
    i.item_id,
    (m.match_type IS NOT NULL) AS is_duplicate,
    m.match_type,
    m.reason
  FROM _dup_check_items i
  CROSS JOIN LATERAL (
    SELECT
      CASE
        WHEN i.sha256 IS NOT NULL AND i.sha256 = ANY(v_matched_upload_shas) THEN 'sha256'
        WHEN i.content_sha256 IS NOT NULL AND i.content_sha256 = ANY(v_matched_upload_contents) THEN 'content_sha256'
        WHEN i.v21_batch_id IS NOT NULL AND i.v21_batch_id = ANY(v_matched_upload_v21_batches) THEN 'v21_batch_id'
        WHEN array_length(i.case_raw_hashes, 1) > 0 AND i.case_raw_hashes && v_matched_upload_case_hashes THEN 'v21_case_content'
        WHEN i.sha256 IS NOT NULL AND i.sha256 = ANY(v_matched_idx_shas) THEN 'indexed_batch_sha'
        WHEN i.v21_batch_id IS NOT NULL AND i.v21_batch_id = ANY(v_matched_idx_batches) THEN 'indexed_batch_id'
        WHEN array_length(i.case_raw_hashes, 1) > 0 AND i.case_raw_hashes && v_matched_idx_case_hashes THEN 'indexed_case_content'
        WHEN array_length(i.case_ids, 1) > 0 AND i.case_ids && v_matched_idx_case_ids THEN 'indexed_case_id'
        ELSE NULL
      END AS match_type
  ) raw_m
  CROSS JOIN LATERAL (
    SELECT
      raw_m.match_type,
      CASE raw_m.match_type
        WHEN 'sha256' THEN 'Already uploaded (exact file match)'
        WHEN 'content_sha256' THEN 'Already uploaded (identical inner archive data)'
        WHEN 'v21_batch_id' THEN 'Already uploaded (duplicate batch ID)'
        WHEN 'v21_case_content' THEN 'Already uploaded (identical inner corpus case data)'
        WHEN 'indexed_batch_sha' THEN 'Already uploaded (archive already indexed)'
        WHEN 'indexed_batch_id' THEN 'Already uploaded (duplicate batch ID)'
        WHEN 'indexed_case_content' THEN 'Already uploaded (identical inner corpus case data)'
        WHEN 'indexed_case_id' THEN 'Already uploaded (duplicate inner case ID)'
        ELSE NULL
      END AS reason
  ) m
  ORDER BY i.ord;
END;
$$;

REVOKE ALL ON FUNCTION public.check_corpus_duplicates_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_corpus_duplicates_batch(JSONB) TO authenticated, service_role;

-- 4. High-throughput atomic batch commit RPC (up to 100 uploads in ONE DB transaction)
--    Per-item deduplication guarantees valid items commit even if one item in the batch collides.
CREATE OR REPLACE FUNCTION public.submit_corpus_uploads_batch(p_items JSONB)
RETURNS TABLE (
  item_id TEXT,
  status TEXT,
  reason TEXT,
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_uid UUID := (SELECT auth.uid());
  v_is_service BOOLEAN :=
    COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin', 'service_role');
  v_base_seq BIGINT := 0;
  v_seen_shas TEXT[] := ARRAY[]::TEXT[];
  v_seen_contents TEXT[] := ARRAY[]::TEXT[];
  v_seen_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_seen_case_hashes TEXT[] := ARRAY[]::TEXT[];
  v_rec RECORD;
  v_next_offset BIGINT := 0;
BEGIN
  IF v_caller_uid IS NULL AND NOT v_is_service THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  PERFORM set_config('statement_timeout', '30000', true);
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

  DROP TABLE IF EXISTS pg_temp._batch_upload_stage;
  CREATE TEMP TABLE _batch_upload_stage (
    ord INTEGER NOT NULL,
    item_id TEXT,
    batch_uuid UUID,
    uploaded_by UUID,
    original_filename TEXT,
    storage_path TEXT,
    file_size_bytes BIGINT,
    sha256 TEXT,
    content_sha256 TEXT,
    v21_batch_id TEXT,
    v21_case_raw_hashes TEXT[],
    mime_type TEXT,
    dataset_name TEXT,
    model_version TEXT,
    out_status TEXT NOT NULL,
    out_reason TEXT,
    out_upload_id UUID,
    out_corpus_seq INTEGER
  ) ON COMMIT DROP;

  FOR v_rec IN
    WITH raw_items AS (
      SELECT
        t.ord::INTEGER AS ord,
        t.elem->>'id' AS item_id,
        NULLIF(trim(t.elem->>'batch_id'), '')::UUID AS batch_uuid,
        CASE
          WHEN v_is_service AND NULLIF(trim(t.elem->>'uploaded_by'), '') IS NOT NULL
            THEN (t.elem->>'uploaded_by')::UUID
          ELSE v_caller_uid
        END AS owner_uid,
        COALESCE(NULLIF(trim(t.elem->>'original_filename'), ''), 'corpus.zip') AS original_filename,
        NULLIF(trim(t.elem->>'storage_path'), '') AS storage_path,
        COALESCE((t.elem->>'file_size_bytes')::BIGINT, 0) AS file_size_bytes,
        NULLIF(lower(trim(t.elem->>'sha256')), '') AS sha256,
        NULLIF(lower(trim(t.elem->>'content_sha256')), '') AS content_sha256,
        NULLIF(trim(t.elem->>'v21_batch_id'), '') AS v21_batch_id,
        COALESCE(
          ARRAY(
            SELECT jsonb_array_elements_text(t.elem->'case_raw_hashes')
            WHERE jsonb_typeof(t.elem->'case_raw_hashes') = 'array'
          ),
          ARRAY[]::TEXT[]
        ) AS case_raw_hashes,
        COALESCE(NULLIF(trim(t.elem->>'mime_type'), ''), 'application/zip') AS mime_type,
        COALESCE(NULLIF(trim(t.elem->>'dataset_name'), ''), 'default-corpus') AS dataset_name,
        COALESCE(NULLIF(trim(t.elem->>'model_version'), ''), 'v1.0') AS model_version
      FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
      WHERE t.ord <= 100
    ),
    db_dups AS (
      SELECT DISTINCT ON (d.item_id)
        d.item_id,
        d.reason
      FROM public.check_corpus_duplicates_batch(
        COALESCE(
          (
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', r2.item_id,
                'sha256', r2.sha256,
                'content_sha256', r2.content_sha256,
                'batch_id', r2.v21_batch_id,
                'case_raw_hashes', to_jsonb(r2.case_raw_hashes),
                'case_ids', to_jsonb(r2.case_ids)
              )
            )
            FROM (
              SELECT
                t2.elem->>'id' AS item_id,
                t2.elem->>'sha256' AS sha256,
                t2.elem->>'content_sha256' AS content_sha256,
                t2.elem->>'v21_batch_id' AS v21_batch_id,
                COALESCE(
                  ARRAY(
                    SELECT jsonb_array_elements_text(t2.elem->'case_raw_hashes')
                    WHERE jsonb_typeof(t2.elem->'case_raw_hashes') = 'array'
                  ),
                  ARRAY[]::TEXT[]
                ) AS case_raw_hashes,
                COALESCE(
                  ARRAY(
                    SELECT jsonb_array_elements_text(t2.elem->'case_ids')
                    WHERE jsonb_typeof(t2.elem->'case_ids') = 'array'
                  ),
                  ARRAY[]::TEXT[]
                ) AS case_ids
              FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t2(elem, ord2)
              WHERE t2.ord2 <= 100
            ) r2
          ),
          '[]'::JSONB
        )
      ) d
      WHERE d.is_duplicate = true
    )
    SELECT
      r.*,
      dup.reason AS db_dup_reason
    FROM raw_items r
    LEFT JOIN db_dups dup ON dup.item_id = r.item_id
    ORDER BY r.ord
  LOOP
    IF v_rec.owner_uid IS NULL OR v_rec.storage_path IS NULL OR v_rec.batch_uuid IS NULL THEN
      INSERT INTO _batch_upload_stage VALUES (
        v_rec.ord, v_rec.item_id, v_rec.batch_uuid, v_rec.owner_uid, v_rec.original_filename,
        v_rec.storage_path, v_rec.file_size_bytes, v_rec.sha256, v_rec.content_sha256,
        v_rec.v21_batch_id, v_rec.case_raw_hashes, v_rec.mime_type, v_rec.dataset_name,
        v_rec.model_version, 'failed', 'Invalid upload metadata', NULL, NULL
      );
      CONTINUE;
    END IF;

    IF NOT v_is_service AND (
      left(v_rec.storage_path, length(v_rec.owner_uid::TEXT) + 1) <> v_rec.owner_uid::TEXT || '/'
      OR position('..' IN v_rec.storage_path) > 0
    ) THEN
      INSERT INTO _batch_upload_stage VALUES (
        v_rec.ord, v_rec.item_id, v_rec.batch_uuid, v_rec.owner_uid, v_rec.original_filename,
        v_rec.storage_path, v_rec.file_size_bytes, v_rec.sha256, v_rec.content_sha256,
        v_rec.v21_batch_id, v_rec.case_raw_hashes, v_rec.mime_type, v_rec.dataset_name,
        v_rec.model_version, 'failed', 'Forbidden storage path', NULL, NULL
      );
      CONTINUE;
    END IF;

    IF v_rec.file_size_bytes <= 0 OR v_rec.file_size_bytes > 174080 THEN
      INSERT INTO _batch_upload_stage VALUES (
        v_rec.ord, v_rec.item_id, v_rec.batch_uuid, v_rec.owner_uid, v_rec.original_filename,
        v_rec.storage_path, v_rec.file_size_bytes, v_rec.sha256, v_rec.content_sha256,
        v_rec.v21_batch_id, v_rec.case_raw_hashes, v_rec.mime_type, v_rec.dataset_name,
        v_rec.model_version, 'rejected_size', 'Exceeds 170 KB limit', NULL, NULL
      );
      CONTINUE;
    END IF;

    IF v_rec.db_dup_reason IS NOT NULL THEN
      INSERT INTO _batch_upload_stage VALUES (
        v_rec.ord, v_rec.item_id, v_rec.batch_uuid, v_rec.owner_uid, v_rec.original_filename,
        v_rec.storage_path, v_rec.file_size_bytes, v_rec.sha256, v_rec.content_sha256,
        v_rec.v21_batch_id, v_rec.case_raw_hashes, v_rec.mime_type, v_rec.dataset_name,
        v_rec.model_version, 'skipped_duplicate', v_rec.db_dup_reason, NULL, NULL
      );
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL AND v_rec.sha256 = ANY(v_seen_shas) THEN
      INSERT INTO _batch_upload_stage VALUES (
        v_rec.ord, v_rec.item_id, v_rec.batch_uuid, v_rec.owner_uid, v_rec.original_filename,
        v_rec.storage_path, v_rec.file_size_bytes, v_rec.sha256, v_rec.content_sha256,
        v_rec.v21_batch_id, v_rec.case_raw_hashes, v_rec.mime_type, v_rec.dataset_name,
        v_rec.model_version, 'skipped_duplicate', 'Duplicate file content (SHA-256)', NULL, NULL
      );
      CONTINUE;
    END IF;

    IF v_rec.content_sha256 IS NOT NULL AND v_rec.content_sha256 = ANY(v_seen_contents) THEN
      INSERT INTO _batch_upload_stage VALUES (
        v_rec.ord, v_rec.item_id, v_rec.batch_uuid, v_rec.owner_uid, v_rec.original_filename,
        v_rec.storage_path, v_rec.file_size_bytes, v_rec.sha256, v_rec.content_sha256,
        v_rec.v21_batch_id, v_rec.case_raw_hashes, v_rec.mime_type, v_rec.dataset_name,
        v_rec.model_version, 'skipped_duplicate', 'Duplicate inner archive data (matching ZIP contents)', NULL, NULL
      );
      CONTINUE;
    END IF;

    IF v_rec.v21_batch_id IS NOT NULL AND v_rec.v21_batch_id = ANY(v_seen_v21_batches) THEN
      INSERT INTO _batch_upload_stage VALUES (
        v_rec.ord, v_rec.item_id, v_rec.batch_uuid, v_rec.owner_uid, v_rec.original_filename,
        v_rec.storage_path, v_rec.file_size_bytes, v_rec.sha256, v_rec.content_sha256,
        v_rec.v21_batch_id, v_rec.case_raw_hashes, v_rec.mime_type, v_rec.dataset_name,
        v_rec.model_version, 'skipped_duplicate', 'Duplicate batch ID in submission', NULL, NULL
      );
      CONTINUE;
    END IF;

    IF array_length(v_rec.case_raw_hashes, 1) > 0 AND v_rec.case_raw_hashes && v_seen_case_hashes THEN
      INSERT INTO _batch_upload_stage VALUES (
        v_rec.ord, v_rec.item_id, v_rec.batch_uuid, v_rec.owner_uid, v_rec.original_filename,
        v_rec.storage_path, v_rec.file_size_bytes, v_rec.sha256, v_rec.content_sha256,
        v_rec.v21_batch_id, v_rec.case_raw_hashes, v_rec.mime_type, v_rec.dataset_name,
        v_rec.model_version, 'skipped_duplicate', 'Duplicate inner corpus case data in batch', NULL, NULL
      );
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL THEN
      v_seen_shas := array_append(v_seen_shas, v_rec.sha256);
    END IF;
    IF v_rec.content_sha256 IS NOT NULL THEN
      v_seen_contents := array_append(v_seen_contents, v_rec.content_sha256);
    END IF;
    IF v_rec.v21_batch_id IS NOT NULL THEN
      v_seen_v21_batches := array_append(v_seen_v21_batches, v_rec.v21_batch_id);
    END IF;
    IF array_length(v_rec.case_raw_hashes, 1) > 0 THEN
      v_seen_case_hashes := v_seen_case_hashes || v_rec.case_raw_hashes;
    END IF;

    v_next_offset := v_next_offset + 1;
    INSERT INTO _batch_upload_stage VALUES (
      v_rec.ord, v_rec.item_id, v_rec.batch_uuid, v_rec.owner_uid, v_rec.original_filename,
      v_rec.storage_path, v_rec.file_size_bytes, v_rec.sha256, v_rec.content_sha256,
      v_rec.v21_batch_id, NULLIF(v_rec.case_raw_hashes, ARRAY[]::TEXT[]), v_rec.mime_type,
      v_rec.dataset_name, v_rec.model_version, 'pending_insert', NULL, gen_random_uuid(),
      v_next_offset::INTEGER
    );
  END LOOP;

  IF v_next_offset > 0 THEN
    SELECT COALESCE(MAX(cu.corpus_seq), 0)
    INTO v_base_seq
    FROM public.corpus_uploads cu
    WHERE cu.corpus_seq IS NOT NULL;

    UPDATE _batch_upload_stage
    SET out_corpus_seq = (v_base_seq + out_corpus_seq)::INTEGER
    WHERE out_status = 'pending_insert';

    PERFORM set_config('craftly.batch_assigning_seq', 'on', true);

    INSERT INTO public.corpus_uploads (
      id,
      batch_id,
      uploaded_by,
      original_filename,
      storage_path,
      file_size_bytes,
      sha256,
      content_sha256,
      v21_batch_id,
      v21_case_raw_hashes,
      mime_type,
      dataset_name,
      model_version,
      status,
      corpus_seq
    )
    SELECT
      s.out_upload_id,
      s.batch_uuid,
      s.uploaded_by,
      s.original_filename,
      s.storage_path,
      s.file_size_bytes,
      s.sha256,
      s.content_sha256,
      s.v21_batch_id,
      s.v21_case_raw_hashes,
      s.mime_type,
      s.dataset_name,
      s.model_version,
      'queued',
      s.out_corpus_seq
    FROM _batch_upload_stage s
    WHERE s.out_status = 'pending_insert'
    ORDER BY s.ord;

    UPDATE _batch_upload_stage
    SET out_status = 'uploaded'
    WHERE out_status = 'pending_insert';
  END IF;

  RETURN QUERY
  SELECT
    s.item_id,
    s.out_status,
    s.out_reason,
    s.out_upload_id,
    s.out_corpus_seq,
    s.storage_path
  FROM _batch_upload_stage s
  ORDER BY s.ord;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_corpus_uploads_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_corpus_uploads_batch(JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_paths_batch(p_updates JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated INT := 0;
BEGIN
  IF p_updates IS NULL OR jsonb_typeof(p_updates) <> 'array' THEN
    RETURN 0;
  END IF;

  UPDATE public.corpus_uploads u
  SET storage_path = upd.new_path
  FROM (
    SELECT
      (elem->>'upload_id')::UUID AS upload_id,
      elem->>'new_path' AS new_path,
      elem->>'expected_old_path' AS expected_old_path
    FROM jsonb_array_elements(p_updates) AS elem
    WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
      AND NULLIF(trim(elem->>'new_path'), '') IS NOT NULL
  ) upd
  WHERE u.id = upd.upload_id
    AND (upd.expected_old_path IS NULL OR u.storage_path = upd.expected_old_path);

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  UPDATE public.corpus_index_batches b
  SET
    candidate_storage_path = upd.new_path,
    original_storage_path = COALESCE(b.original_storage_path, upd.new_path)
  FROM public.corpus_uploads u,
       (
         SELECT
           (elem->>'upload_id')::UUID AS upload_id,
           elem->>'new_path' AS new_path
         FROM jsonb_array_elements(p_updates) AS elem
       ) upd
  WHERE u.id = upd.upload_id
    AND b.published_corpus_seq = u.corpus_seq;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_corpus_serial_storage_paths_batch(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_corpus_serial_storage_paths_batch(JSONB) TO service_role;
