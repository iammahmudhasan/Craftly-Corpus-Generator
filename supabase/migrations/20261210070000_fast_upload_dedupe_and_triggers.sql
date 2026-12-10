-- ============================================================================
-- 20. Fast O(1) Leaderboard Triggers, Atomic Content Dedupe & Preflight RPC
-- ============================================================================

-- 1. Track canonical inner ZIP content digest on corpus_uploads
ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS content_sha256 TEXT;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_content_sha256
  ON public.corpus_uploads (content_sha256)
  WHERE content_sha256 IS NOT NULL AND status <> 'failed' AND is_trashed = false;

CREATE INDEX IF NOT EXISTS idx_corpus_index_batches_candidate_sha256
  ON public.corpus_index_batches (candidate_sha256)
  WHERE indexed_active = true;

-- 2. Lighten Realtime WAL overhead on corpus_leaderboard_stats
--    (Realtime clients only need primary key user_id on DELETE)
ALTER TABLE public.corpus_leaderboard_stats REPLICA IDENTITY DEFAULT;

-- 3. Replace O(N) full-scan leaderboard INSERT trigger with O(1) incremental delta
CREATE OR REPLACE FUNCTION public.trigger_sync_leaderboard_on_uploads_ins()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.corpus_leaderboard_stats (
    user_id,
    display_name,
    avatar_url,
    position_title,
    active_count,
    training_count,
    completed_count,
    qc_passed_count,
    total_size_bytes,
    last_upload_at,
    updated_at
  )
  SELECT
    p.id,
    COALESCE(NULLIF(trim(p.full_name), ''), split_part(COALESCE(p.email, ''), '@', 1), 'Contributor'),
    p.avatar_url,
    COALESCE(
      NULLIF(trim(p.position_title), ''),
      CASE WHEN lower(trim(COALESCE(p.role, ''))) = 'admin' THEN 'Admin' ELSE 'Contributor' END
    ),
    d.active_d,
    d.training_d,
    d.completed_d,
    d.qc_passed_d,
    d.bytes_d,
    d.max_created_at,
    now()
  FROM (
    SELECT
      uploaded_by,
      COUNT(*) FILTER (WHERE NOT is_trashed AND status <> 'failed')::BIGINT AS active_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND training_status = 'in_training')::BIGINT AS training_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS completed_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND quality_status = 'quality_passed')::BIGINT AS qc_passed_d,
      COALESCE(SUM(file_size_bytes) FILTER (WHERE NOT is_trashed AND status <> 'failed'), 0)::BIGINT AS bytes_d,
      MAX(created_at) FILTER (WHERE NOT is_trashed AND status <> 'failed') AS max_created_at
    FROM new_rows
    WHERE uploaded_by IS NOT NULL
    GROUP BY uploaded_by
  ) d
  JOIN public.profiles p ON p.id = d.uploaded_by
  ON CONFLICT (user_id) DO UPDATE
  SET
    display_name = EXCLUDED.display_name,
    avatar_url = EXCLUDED.avatar_url,
    position_title = EXCLUDED.position_title,
    active_count = GREATEST(0, public.corpus_leaderboard_stats.active_count + EXCLUDED.active_count),
    training_count = GREATEST(0, public.corpus_leaderboard_stats.training_count + EXCLUDED.training_count),
    completed_count = GREATEST(0, public.corpus_leaderboard_stats.completed_count + EXCLUDED.completed_count),
    qc_passed_count = GREATEST(0, public.corpus_leaderboard_stats.qc_passed_count + EXCLUDED.qc_passed_count),
    total_size_bytes = GREATEST(0, public.corpus_leaderboard_stats.total_size_bytes + EXCLUDED.total_size_bytes),
    last_upload_at = CASE
      WHEN EXCLUDED.last_upload_at IS NULL THEN public.corpus_leaderboard_stats.last_upload_at
      WHEN public.corpus_leaderboard_stats.last_upload_at IS NULL THEN EXCLUDED.last_upload_at
      ELSE GREATEST(public.corpus_leaderboard_stats.last_upload_at, EXCLUDED.last_upload_at)
    END,
    updated_at = now();

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_sync_leaderboard_on_uploads_ins() FROM PUBLIC, anon, authenticated;

-- Skip leaderboard recompute completely on UPDATEs that do not touch leaderboard-relevant columns
-- (so storage_path / corpus_seq / sha256 / content_sha256 finalization finishes in <0.1ms)
CREATE OR REPLACE FUNCTION public.trigger_sync_leaderboard_on_uploads_upd()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ids UUID[];
BEGIN
  SELECT array_agg(DISTINCT uid)
  INTO v_ids
  FROM (
    SELECT n.uploaded_by AS uid
    FROM new_rows n
    JOIN old_rows o ON o.id = n.id
    WHERE (
      o.uploaded_by IS DISTINCT FROM n.uploaded_by
      OR o.is_trashed IS DISTINCT FROM n.is_trashed
      OR o.status IS DISTINCT FROM n.status
      OR o.training_status IS DISTINCT FROM n.training_status
      OR o.quality_status IS DISTINCT FROM n.quality_status
      OR o.file_size_bytes IS DISTINCT FROM n.file_size_bytes
    ) AND n.uploaded_by IS NOT NULL
    UNION
    SELECT o.uploaded_by AS uid
    FROM new_rows n
    JOIN old_rows o ON o.id = n.id
    WHERE o.uploaded_by IS DISTINCT FROM n.uploaded_by
      AND o.uploaded_by IS NOT NULL
  ) u;

  IF v_ids IS NULL OR array_length(v_ids, 1) IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM public.recompute_corpus_leaderboard_for_users(v_ids);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_sync_leaderboard_on_uploads_upd() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_corpus_uploads_leaderboard_upd ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_leaderboard_upd
  AFTER UPDATE ON public.corpus_uploads
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trigger_sync_leaderboard_on_uploads_upd();

-- 4. Enforce atomic duplicate protection on outer sha256 & inner content_sha256
--    inside assign_corpus_upload_serial() under the existing publication lock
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

  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'failed' OR COALESCE(NEW.is_trashed, false) = true THEN
      NEW.corpus_seq := NULL;
      RETURN NEW;
    END IF;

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

-- 5. Global RLS-safe preflight duplicate check across uploads + indexed inner V21 cases
--    Returns only duplicate flags & non-PII match reasons (safe for Contributors & Admins).
CREATE OR REPLACE FUNCTION public.check_corpus_duplicates_batch(p_items JSONB)
RETURNS TABLE (
  item_id TEXT,
  is_duplicate BOOLEAN,
  match_type TEXT,
  reason TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL
     AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH items AS (
    SELECT
      elem->>'id' AS item_id,
      NULLIF(lower(trim(elem->>'sha256')), '') AS sha256,
      NULLIF(lower(trim(elem->>'content_sha256')), '') AS content_sha256,
      NULLIF(trim(elem->>'batch_id'), '') AS v21_batch_id,
      COALESCE(
        ARRAY(
          SELECT jsonb_array_elements_text(elem->'case_raw_hashes')
          WHERE jsonb_typeof(elem->'case_raw_hashes') = 'array'
        ),
        ARRAY[]::TEXT[]
      ) AS case_raw_hashes,
      COALESCE(
        ARRAY(
          SELECT jsonb_array_elements_text(elem->'case_ids')
          WHERE jsonb_typeof(elem->'case_ids') = 'array'
        ),
        ARRAY[]::TEXT[]
      ) AS case_ids
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
    WHERE ord <= 500
  )
  SELECT
    i.item_id,
    (m.match_type IS NOT NULL) AS is_duplicate,
    m.match_type,
    m.reason
  FROM items i
  CROSS JOIN LATERAL (
    SELECT
      CASE
        WHEN i.sha256 IS NOT NULL AND EXISTS (
          SELECT 1
          FROM public.corpus_uploads u
          WHERE u.sha256 = i.sha256
            AND u.is_trashed = false
            AND u.status <> 'failed'
        ) THEN 'sha256'
        WHEN i.content_sha256 IS NOT NULL AND EXISTS (
          SELECT 1
          FROM public.corpus_uploads u
          WHERE u.content_sha256 = i.content_sha256
            AND u.is_trashed = false
            AND u.status <> 'failed'
        ) THEN 'content_sha256'
        WHEN i.sha256 IS NOT NULL AND EXISTS (
          SELECT 1
          FROM public.corpus_index_batches b
          WHERE b.indexed_active = true
            AND b.source_sha256 = i.sha256
        ) THEN 'indexed_batch_sha'
        WHEN i.sha256 IS NOT NULL AND EXISTS (
          SELECT 1
          FROM public.corpus_index_batches b
          WHERE b.indexed_active = true
            AND b.candidate_sha256 = i.sha256
        ) THEN 'indexed_batch_sha'
        WHEN i.v21_batch_id IS NOT NULL AND EXISTS (
          SELECT 1
          FROM public.corpus_index_batches b
          WHERE b.indexed_active = true
            AND b.batch_id = i.v21_batch_id
        ) THEN 'indexed_batch_id'
        WHEN array_length(i.case_raw_hashes, 1) > 0 AND EXISTS (
          SELECT 1
          FROM public.corpus_index_cases c
          JOIN public.corpus_index_batches b ON b.batch_id = c.batch_id
          WHERE b.indexed_active = true
            AND c.raw_sha256 = ANY(i.case_raw_hashes)
        ) THEN 'indexed_case_content'
        WHEN array_length(i.case_raw_hashes, 1) > 0 AND EXISTS (
          SELECT 1
          FROM public.corpus_index_cases c
          JOIN public.corpus_index_batches b ON b.batch_id = c.batch_id
          WHERE b.indexed_active = true
            AND c.norm_sha256 = ANY(i.case_raw_hashes)
        ) THEN 'indexed_case_content'
        WHEN array_length(i.case_ids, 1) > 0 AND EXISTS (
          SELECT 1
          FROM public.corpus_index_cases c
          JOIN public.corpus_index_batches b ON b.batch_id = c.batch_id
          WHERE b.indexed_active = true
            AND c.cid = ANY(i.case_ids)
        ) THEN 'indexed_case_id'
        ELSE NULL
      END AS match_type
  ) raw_m
  CROSS JOIN LATERAL (
    SELECT
      raw_m.match_type,
      CASE raw_m.match_type
        WHEN 'sha256' THEN 'Already uploaded (exact file match)'
        WHEN 'content_sha256' THEN 'Already uploaded (identical inner archive data)'
        WHEN 'indexed_batch_sha' THEN 'Already uploaded (archive already indexed)'
        WHEN 'indexed_batch_id' THEN 'Already uploaded (duplicate batch ID)'
        WHEN 'indexed_case_content' THEN 'Already uploaded (identical inner corpus case data)'
        WHEN 'indexed_case_id' THEN 'Already uploaded (duplicate inner case ID)'
        ELSE NULL
      END AS reason
  ) m;
END;
$$;

REVOKE ALL ON FUNCTION public.check_corpus_duplicates_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_corpus_duplicates_batch(JSONB) TO authenticated, service_role;
