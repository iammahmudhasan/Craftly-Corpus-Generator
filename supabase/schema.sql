-- ==============================================================================
-- Craftly Corpus Generator - Supabase Database & Storage Setup
-- Run this script in the Supabase SQL Editor (Dashboard > SQL Editor > New Query)
-- ==============================================================================

-- 1. Non-exposed private schema for SECURITY DEFINER helpers & Profiles Table
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  full_name TEXT,
  role TEXT NOT NULL DEFAULT 'contributor' CHECK (role IN ('contributor', 'admin')),
  department TEXT NOT NULL DEFAULT 'operations' CHECK (
    department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  position_title TEXT NOT NULL DEFAULT 'Contributor',
  is_ceo BOOLEAN NOT NULL DEFAULT false,
  reports_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable RLS & least-privilege grants on profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

-- Helper in non-exposed schema to check admin/CEO role cleanly without RLS recursion or RPC exposure
CREATE OR REPLACE FUNCTION private.is_current_user_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (select auth.uid())
      AND (
        lower(trim(role)) = 'admin'
        OR is_ceo = true
        OR lower(trim(position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman')
      )
  );
$$;

REVOKE ALL ON FUNCTION private.is_current_user_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_current_user_admin() TO authenticated, service_role;
DROP FUNCTION IF EXISTS public.is_current_user_admin();

CREATE OR REPLACE FUNCTION private.current_user_profile_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = (select auth.uid());
$$;

REVOKE ALL ON FUNCTION private.current_user_profile_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.current_user_profile_role() TO authenticated, service_role;

-- Profiles Policies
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

DROP POLICY IF EXISTS "Users can update own profile or admins can update any" ON public.profiles;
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
      AND role = (select private.current_user_profile_role())
    )
  );

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert own contributor profile" ON public.profiles;
CREATE POLICY "Users can insert own contributor profile"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = id AND role = 'contributor');

-- Trigger to automatically create a contributor profile record when a new user signs up
-- Self-service signups are strictly assigned 'contributor'; admins are promoted manually in DB.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1)),
    NULLIF(trim(NEW.raw_user_meta_data->>'avatar_url'), ''),
    'contributor'
  )
  ON CONFLICT (id) DO UPDATE
  SET 
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    avatar_url = COALESCE(NULLIF(trim(public.profiles.avatar_url), ''), NULLIF(trim(EXCLUDED.avatar_url), '')),
    role = public.profiles.role,
    updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;


-- 2. Corpus Uploads Table
CREATE TABLE IF NOT EXISTS public.corpus_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  corpus_seq BIGINT GENERATED BY DEFAULT AS IDENTITY,
  batch_id UUID NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  sha256 TEXT,
  mime_type TEXT NOT NULL DEFAULT 'application/zip',
  dataset_name TEXT NOT NULL DEFAULT 'default-corpus',
  model_version TEXT NOT NULL DEFAULT 'v1.0',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  error_message TEXT,
  is_trashed BOOLEAN NOT NULL DEFAULT false,
  trashed_at TIMESTAMPTZ NULL,
  trashed_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  training_status TEXT NOT NULL DEFAULT 'none' CHECK (training_status IN ('none', 'in_training', 'completed')),
  training_queued_at TIMESTAMPTZ NULL,
  training_queued_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  in_quality_queue BOOLEAN NOT NULL DEFAULT false,
  quality_status TEXT NOT NULL DEFAULT 'unchecked' CHECK (quality_status IN ('unchecked', 'in_quality_check', 'needs_fix', 'quality_passed')),
  quality_notes TEXT NULL,
  quality_queued_at TIMESTAMPTZ NULL,
  quality_queued_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  quality_checked_at TIMESTAMPTZ NULL,
  quality_checked_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  completed_at TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One-time repair & permanent unique serial enforcement (preserves all batch_id values)
ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS corpus_seq BIGINT GENERATED BY DEFAULT AS IDENTITY;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS sha256 TEXT;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS is_trashed BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS trashed_at TIMESTAMPTZ NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS trashed_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS training_status TEXT NOT NULL DEFAULT 'none';

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS training_queued_at TIMESTAMPTZ NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS training_queued_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS completed_at TEXT NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS in_quality_queue BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_status TEXT NOT NULL DEFAULT 'unchecked';

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_notes TEXT NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_queued_at TIMESTAMPTZ NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_queued_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_checked_at TIMESTAMPTZ NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_checked_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_uploads_training_status;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_uploads_training_status CHECK (training_status IN ('none', 'in_training', 'completed'));

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_uploads_quality_status;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_uploads_quality_status CHECK (quality_status IN ('unchecked', 'in_quality_check', 'needs_fix', 'quality_passed'));

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_uploads_queue_exclusivity;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_uploads_queue_exclusivity CHECK (
    NOT (in_quality_queue = true AND training_status = 'in_training')
    AND NOT (is_trashed = true AND (in_quality_queue = true OR training_status = 'in_training'))
  );

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_uploads_trash_state;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_uploads_trash_state CHECK (
    (is_trashed = false AND trashed_at IS NULL)
    OR (is_trashed = true AND trashed_at IS NOT NULL)
  );

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_200kb;
ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_500kb;
ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_170kb;
ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_250kb;
ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_150kb;
ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_5mb;
ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_200mb;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_max_size_200mb CHECK (file_size_bytes > 0 AND file_size_bytes <= 209715200) NOT VALID;

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_uploads_storage_path_owner_zip;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_uploads_storage_path_owner_zip CHECK (
    lower(split_part(storage_path, '/', 1)) = lower(uploaded_by::text)
    AND storage_path !~ '(^|/)\.\.(/|$)'
    AND lower(storage_path) LIKE '%.zip'
    AND lower(original_filename) LIKE '%.zip'
  );

CREATE TABLE IF NOT EXISTS public.schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.schema_migrations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.schema_migrations TO service_role;

DO $$
DECLARE
  seq_name TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.schema_migrations WHERE id = 'repair_corpus_seq_v1'
  ) THEN
    -- Temporarily drop unique index if re-initializing before v1 marker exists
    DROP INDEX IF EXISTS public.uq_corpus_uploads_corpus_seq;

    -- Unpublished failed rows carry no publication serial
    UPDATE public.corpus_uploads
    SET corpus_seq = NULL
    WHERE status = 'failed';

    -- Clear existing serials first so renumbering in publication order never collides
    UPDATE public.corpus_uploads
    SET corpus_seq = NULL
    WHERE status <> 'failed';

    -- Assign unique 1..N serials strictly in publication order while preserving batch_id
    WITH ordered AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS assigned_seq
      FROM public.corpus_uploads
      WHERE status <> 'failed'
    )
    UPDATE public.corpus_uploads u
    SET corpus_seq = ordered.assigned_seq
    FROM ordered
    WHERE u.id = ordered.id;

    INSERT INTO public.schema_migrations (id)
    VALUES ('repair_corpus_seq_v1')
    ON CONFLICT (id) DO NOTHING;
  END IF;

  -- Idempotent safety repair: ensure no non-failed row has NULL/<1/duplicate corpus_seq
  IF EXISTS (
    SELECT 1 FROM public.corpus_uploads
    WHERE (status = 'failed' AND corpus_seq IS NOT NULL)
       OR (status <> 'failed' AND (corpus_seq IS NULL OR corpus_seq < 1))
  ) OR EXISTS (
    SELECT 1 FROM public.corpus_uploads
    WHERE corpus_seq IS NOT NULL AND status <> 'failed'
    GROUP BY corpus_seq
    HAVING COUNT(*) > 1
  ) THEN
    DROP INDEX IF EXISTS public.uq_corpus_uploads_corpus_seq;

    UPDATE public.corpus_uploads
    SET corpus_seq = NULL
    WHERE status = 'failed' AND corpus_seq IS NOT NULL;

    -- Keep earliest row for each valid positive corpus_seq; null out invalid or duplicate rows
    WITH ranked AS (
      SELECT
        id,
        corpus_seq,
        ROW_NUMBER() OVER (PARTITION BY corpus_seq ORDER BY created_at ASC, id ASC) AS dup_rank
      FROM public.corpus_uploads
      WHERE status <> 'failed' AND corpus_seq IS NOT NULL AND corpus_seq >= 1
    )
    UPDATE public.corpus_uploads u
    SET corpus_seq = NULL
    FROM ranked r
    WHERE u.id = r.id AND r.dup_rank > 1;

    UPDATE public.corpus_uploads
    SET corpus_seq = NULL
    WHERE status <> 'failed' AND corpus_seq IS NOT NULL AND corpus_seq < 1;

    WITH base AS (
      SELECT COALESCE(MAX(corpus_seq), 0) AS max_seq
      FROM public.corpus_uploads
      WHERE corpus_seq IS NOT NULL
    ),
    missing AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS rn
      FROM public.corpus_uploads
      WHERE status <> 'failed' AND corpus_seq IS NULL
    )
    UPDATE public.corpus_uploads u
    SET corpus_seq = base.max_seq + missing.rn
    FROM base, missing
    WHERE u.id = missing.id;
  END IF;

  seq_name := pg_get_serial_sequence('public.corpus_uploads', 'corpus_seq');
  IF seq_name IS NOT NULL THEN
    PERFORM setval(
      seq_name,
      GREATEST((SELECT COALESCE(MAX(corpus_seq), 1) FROM public.corpus_uploads), 1),
      EXISTS (SELECT 1 FROM public.corpus_uploads WHERE corpus_seq IS NOT NULL)
    );
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;
END $$;

-- Guarantee every published ZIP has a unique, immutable serial in strict publication order
CREATE UNIQUE INDEX IF NOT EXISTS uq_corpus_uploads_corpus_seq
  ON public.corpus_uploads(corpus_seq)
  WHERE corpus_seq IS NOT NULL;

CREATE OR REPLACE FUNCTION public.assign_corpus_upload_serial()
RETURNS TRIGGER AS $$
DECLARE
  next_serial BIGINT;
BEGIN
  IF current_setting('craftly.repairing_seq', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'failed' OR COALESCE(NEW.is_trashed, false) = true THEN
      NEW.corpus_seq := NULL;
      RETURN NEW;
    END IF;

    -- Serialize publication numbering across concurrent transactions so commit order = serial order
    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
    SELECT COALESCE(MAX(corpus_seq), 0) + 1 INTO next_serial
    FROM public.corpus_uploads
    WHERE corpus_seq IS NOT NULL;

    NEW.corpus_seq := next_serial;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'failed' OR COALESCE(NEW.is_trashed, false) = true THEN
      NEW.corpus_seq := NULL;
    ELSIF OLD.corpus_seq IS NOT NULL AND OLD.corpus_seq >= 1 THEN
      NEW.corpus_seq := OLD.corpus_seq;
    ELSE
      PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
      SELECT COALESCE(MAX(corpus_seq), 0) + 1 INTO next_serial
      FROM public.corpus_uploads
      WHERE corpus_seq IS NOT NULL;
      NEW.corpus_seq := next_serial;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Service-role RPC for collision-free two-phase gapless compaction (`1..M`)
CREATE OR REPLACE FUNCTION public.compact_corpus_upload_sequences()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cleared_inactive INT := 0;
  v_compacted_count INT := 0;
  v_active_count BIGINT := 0;
  v_seq_name TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
  PERFORM set_config('craftly.repairing_seq', 'on', true);

  UPDATE public.corpus_uploads
  SET corpus_seq = NULL
  WHERE corpus_seq IS NOT NULL
    AND (status = 'failed' OR is_trashed = true);
  GET DIAGNOSTICS v_cleared_inactive = ROW_COUNT;

  CREATE TEMP TABLE IF NOT EXISTS _tmp_corpus_compact_diff (
    id UUID PRIMARY KEY,
    batch_id UUID NOT NULL,
    target_seq BIGINT NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE _tmp_corpus_compact_diff;

  INSERT INTO _tmp_corpus_compact_diff (id, batch_id, target_seq)
  SELECT
    ranked.id,
    ranked.batch_id,
    ranked.target_seq
  FROM (
    SELECT
      u.id,
      u.batch_id,
      u.corpus_seq,
      ROW_NUMBER() OVER (ORDER BY u.created_at ASC, u.id ASC)::BIGINT AS target_seq
    FROM public.corpus_uploads u
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
  ) ranked
  WHERE ranked.corpus_seq IS DISTINCT FROM ranked.target_seq;

  GET DIAGNOSTICS v_compacted_count = ROW_COUNT;

  IF v_compacted_count > 0 THEN
    UPDATE public.corpus_uploads u
    SET corpus_seq = NULL
    FROM _tmp_corpus_compact_diff d
    WHERE u.id = d.id;

    UPDATE public.corpus_uploads u
    SET
      corpus_seq = d.target_seq,
      updated_at = now()
    FROM _tmp_corpus_compact_diff d
    WHERE u.id = d.id;

    UPDATE public.corpus_index_batches b
    SET
      published_corpus_seq = d.target_seq,
      receipt = jsonb_set(COALESCE(b.receipt, '{}'::jsonb), '{corpus_seq}', to_jsonb(d.target_seq), true)
    FROM _tmp_corpus_compact_diff d
    WHERE b.batch_id = d.batch_id::text;
  END IF;

  SELECT COUNT(*) INTO v_active_count
  FROM public.corpus_uploads
  WHERE is_trashed = false AND status <> 'failed';

  v_seq_name := pg_get_serial_sequence('public.corpus_uploads', 'corpus_seq');
  IF v_seq_name IS NOT NULL THEN
    PERFORM setval(
      v_seq_name,
      GREATEST(v_active_count, 1),
      v_active_count > 0
    );
  END IF;

  RETURN jsonb_build_object(
    'cleared_inactive', v_cleared_inactive,
    'compacted_count', v_compacted_count,
    'active_count', v_active_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.compact_corpus_upload_sequences() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compact_corpus_upload_sequences() TO service_role;

-- Service-role RPC to compact active non-failed serials into strict 1..M
CREATE OR REPLACE FUNCTION public.repair_corpus_upload_sequences()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.compact_corpus_upload_sequences();
END;
$$;

REVOKE ALL ON FUNCTION public.repair_corpus_upload_sequences() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repair_corpus_upload_sequences() TO service_role;

CREATE OR REPLACE FUNCTION public.trigger_compact_corpus_seq_stmt()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('craftly.repairing_seq', true) = 'on' THEN
    RETURN NULL;
  END IF;
  PERFORM public.compact_corpus_upload_sequences();
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_compact_corpus_seq_stmt() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_compact_corpus_seq_stmt() TO service_role;

DROP TRIGGER IF EXISTS trg_assign_corpus_serial ON public.corpus_uploads;
DROP FUNCTION IF EXISTS public.assign_corpus_serial();

DROP TRIGGER IF EXISTS trg_assign_corpus_upload_serial ON public.corpus_uploads;
CREATE TRIGGER trg_assign_corpus_upload_serial
  BEFORE INSERT OR UPDATE ON public.corpus_uploads
  FOR EACH ROW EXECUTE FUNCTION public.assign_corpus_upload_serial();

DROP TRIGGER IF EXISTS trg_compact_corpus_seq_on_change ON public.corpus_uploads;
CREATE TRIGGER trg_compact_corpus_seq_on_change
  AFTER DELETE OR UPDATE OF is_trashed, status ON public.corpus_uploads
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trigger_compact_corpus_seq_stmt();

REVOKE ALL ON FUNCTION public.assign_corpus_upload_serial() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_corpus_upload_serial() TO service_role;

-- Indices for performance
DROP INDEX IF EXISTS public.idx_corpus_uploads_uploaded_by;
DROP INDEX IF EXISTS public.uq_corpus_uploads_original_filename_ci;
DROP INDEX IF EXISTS public.idx_corpus_uploads_sha256;
DROP INDEX IF EXISTS public.idx_corpus_uploads_published_seq;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_batch_id
  ON public.corpus_uploads(batch_id);
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_uploaded_by_trash_created_at
  ON public.corpus_uploads(uploaded_by, is_trashed, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_created_at ON public.corpus_uploads(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_created_at
  ON public.corpus_uploads(created_at DESC)
  WHERE is_trashed = false;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_trashed_at
  ON public.corpus_uploads(trashed_at DESC, created_at DESC)
  WHERE is_trashed = true;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_trashed_by
  ON public.corpus_uploads(trashed_by)
  WHERE trashed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_published_seq
  ON public.corpus_uploads(corpus_seq ASC, created_at ASC, id ASC)
  WHERE corpus_seq IS NOT NULL AND status <> 'failed' AND is_trashed = false;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_dataset_published_seq
  ON public.corpus_uploads(dataset_name, corpus_seq ASC)
  WHERE corpus_seq IS NOT NULL AND status <> 'failed' AND is_trashed = false;
DROP INDEX IF EXISTS public.idx_corpus_uploads_training_queue;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_training_queue
  ON public.corpus_uploads(corpus_seq ASC, created_at ASC, id ASC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status = 'in_training' AND status <> 'failed' AND corpus_seq IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_training_status
  ON public.corpus_uploads(is_trashed, training_status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_training_queued_by
  ON public.corpus_uploads(training_queued_by)
  WHERE training_queued_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_quality_queue
  ON public.corpus_uploads(corpus_seq ASC, created_at ASC, id ASC)
  WHERE is_trashed = false AND in_quality_queue = true AND status <> 'failed';
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_quality_state
  ON public.corpus_uploads(is_trashed, in_quality_queue, quality_status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_quality_queued_by
  ON public.corpus_uploads(quality_queued_by)
  WHERE quality_queued_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_quality_checked_by
  ON public.corpus_uploads(quality_checked_by)
  WHERE quality_checked_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_status ON public.corpus_uploads(status);
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_sha256
  ON public.corpus_uploads(sha256)
  WHERE sha256 IS NOT NULL AND status <> 'failed' AND is_trashed = false;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_uploader_bytes
  ON public.corpus_uploads(uploaded_by)
  INCLUDE (file_size_bytes)
  WHERE is_trashed = false;

-- Fast server-side contributor upload statistics for Admin Oversight directory
CREATE OR REPLACE FUNCTION public.get_corpus_contributor_stats()
RETURNS TABLE (
  uploaded_by UUID,
  upload_count BIGINT,
  total_size_bytes BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    cu.uploaded_by,
    COUNT(*)::BIGINT AS upload_count,
    COALESCE(SUM(cu.file_size_bytes), 0)::BIGINT AS total_size_bytes
  FROM public.corpus_uploads cu
  WHERE cu.is_trashed = false
  GROUP BY cu.uploaded_by;
$$;

REVOKE ALL ON FUNCTION public.get_corpus_contributor_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_contributor_stats() TO service_role;

-- Ensure least-privilege grants on corpus_uploads (RLS governs row access)
REVOKE ALL ON public.corpus_uploads FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.corpus_uploads TO authenticated;
GRANT ALL ON public.corpus_uploads TO service_role;

-- Enable RLS on corpus_uploads
ALTER TABLE public.corpus_uploads ENABLE ROW LEVEL SECURITY;

-- Remove any legacy/restrictive policies on corpus_uploads or corpus-archives storage objects
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'corpus_uploads'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.corpus_uploads', pol.policyname);
  END LOOP;

  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND (
        COALESCE(qual, '') ILIKE '%corpus-archives%'
        OR COALESCE(with_check, '') ILIKE '%corpus-archives%'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', pol.policyname);
  END LOOP;
END $$;

-- Corpus Uploads Policies:
-- Select: Contributors see their own uploads; Admins see all uploads
DROP POLICY IF EXISTS "Contributors see own uploads and Admins see all" ON public.corpus_uploads;
CREATE POLICY "Contributors see own uploads and Admins see all"
  ON public.corpus_uploads
  FOR SELECT
  TO authenticated
  USING (
    uploaded_by = (select auth.uid())
    OR (select private.is_current_user_admin())
  );

-- Insert: Contributors can only insert active uploads inside their own .zip storage path
DROP POLICY IF EXISTS "Contributors can insert their own uploads" ON public.corpus_uploads;
CREATE POLICY "Contributors can insert their own uploads"
  ON public.corpus_uploads
  FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = (select auth.uid())
    AND is_trashed = false
    AND trashed_at IS NULL
    AND training_status = 'none'
    AND training_queued_at IS NULL
    AND training_queued_by IS NULL
    AND in_quality_queue = false
    AND quality_status = 'unchecked'
    AND quality_notes IS NULL
    AND quality_queued_at IS NULL
    AND quality_queued_by IS NULL
    AND quality_checked_at IS NULL
    AND quality_checked_by IS NULL
    AND lower(split_part(storage_path, '/', 1)) = lower((select auth.uid())::text)
    AND storage_path !~ '(^|/)\.\.(/|$)'
    AND lower(storage_path) LIKE '%.zip'
    AND lower(original_filename) LIKE '%.zip'
  );

-- Update: Admins only (prevents contributors from tampering with storage_path, sha256, or status)
DROP POLICY IF EXISTS "Contributors can update own uploads and Admins can update any" ON public.corpus_uploads;
DROP POLICY IF EXISTS "Admins can update uploads" ON public.corpus_uploads;
CREATE POLICY "Admins can update uploads"
  ON public.corpus_uploads
  FOR UPDATE
  TO authenticated
  USING ((select private.is_current_user_admin()))
  WITH CHECK ((select private.is_current_user_admin()));

-- Delete: Admins only (contributors cannot delete archives after upload)
DROP POLICY IF EXISTS "Contributors or Admins can delete uploads" ON public.corpus_uploads;
DROP POLICY IF EXISTS "Admins can delete uploads" ON public.corpus_uploads;
CREATE POLICY "Admins can delete uploads"
  ON public.corpus_uploads
  FOR DELETE
  TO authenticated
  USING ((select private.is_current_user_admin()));


-- 3. Storage Bucket Configuration
-- Create private bucket 'corpus-archives' if it does not exist
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'corpus-archives',
  'corpus-archives',
  false,
  209715200, -- 200 MB bucket ceiling (5 MB web queue, 200 MB CLI signed upload)
  ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip']
)
ON CONFLICT (id) DO UPDATE
SET 
  public = false,
  file_size_limit = 209715200,
  allowed_mime_types = ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip'];

-- Storage Bucket RLS Policies:
-- Upload policy: allows any authenticated contributor/admin to upload .zip files inside their own user_id folder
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

-- Download/Read policy: uploader can read/download their files; Admins can read/download all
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

-- Delete objects: Admins only
DROP POLICY IF EXISTS "Allow user or admin to delete objects" ON storage.objects;
DROP POLICY IF EXISTS "Admins can delete corpus objects" ON storage.objects;
CREATE POLICY "Admins can delete corpus objects"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'corpus-archives'
    AND (select private.is_current_user_admin())
  );

-- Enable realtime on corpus_uploads table safely (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'corpus_uploads'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.corpus_uploads;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;
END $$;


-- 4. CLI API Keys Table (Admin-only key management for Edge Function corpus-cli)
CREATE TABLE IF NOT EXISTS public.cli_api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP INDEX IF EXISTS public.idx_cli_api_keys_key_hash;
CREATE INDEX IF NOT EXISTS idx_cli_api_keys_is_active ON public.cli_api_keys(is_active);
CREATE INDEX IF NOT EXISTS idx_cli_api_keys_created_by ON public.cli_api_keys(created_by);

-- Least-privilege grants: authenticated reads ONLY non-secret CLI key columns (never key_hash)
REVOKE ALL ON public.cli_api_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at)
  ON public.cli_api_keys TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.cli_api_keys TO authenticated;
GRANT ALL ON public.cli_api_keys TO service_role;

ALTER TABLE public.cli_api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins_manage_cli_keys" ON public.cli_api_keys;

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

-- Owner-scoped encrypted secret vault for CLI key re-copy (service_role only; never exposed via PostgREST)
CREATE TABLE IF NOT EXISTS public.cli_api_key_secrets (
  key_id UUID PRIMARY KEY REFERENCES public.cli_api_keys(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  encrypted_token TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cli_api_key_secrets_created_by
  ON public.cli_api_key_secrets(created_by);

ALTER TABLE public.cli_api_key_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cli_api_key_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.cli_api_key_secrets TO service_role;


-- ==============================================================================
-- 5. Static Suite Staging Bucket, Persistent Shared Corpus Index & Coverage
-- ==============================================================================

-- Private staging bucket (never publicly readable; accessed by Edge Function / worker)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'corpus-staging',
  'corpus-staging',
  false,
  33554432, -- 32 MiB V21 maximum bucket ceiling
  ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  allowed_mime_types = ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip'];

-- Staged upload receipts before screening/publication
CREATE TABLE IF NOT EXISTS public.corpus_staging (
  staging_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id TEXT,
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  source_sha256 TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'screened_pass', 'rejected', 'review', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.corpus_staging ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_staging FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_staging TO service_role;
CREATE INDEX IF NOT EXISTS idx_corpus_staging_uploaded_by
  ON public.corpus_staging(uploaded_by)
  WHERE uploaded_by IS NOT NULL;

-- Editorial/operator configurable coverage goals
CREATE TABLE IF NOT EXISTS public.corpus_coverage_targets (
  id TEXT PRIMARY KEY,
  where_clause JSONB NOT NULL,
  min_roots INT NOT NULL CHECK (min_roots > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON public.corpus_coverage_targets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.corpus_coverage_targets TO authenticated;
GRANT ALL ON public.corpus_coverage_targets TO service_role;
ALTER TABLE public.corpus_coverage_targets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read coverage targets" ON public.corpus_coverage_targets;
CREATE POLICY "Authenticated users can read coverage targets"
  ON public.corpus_coverage_targets FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins manage coverage targets" ON public.corpus_coverage_targets;
DROP POLICY IF EXISTS "Admins insert coverage targets" ON public.corpus_coverage_targets;
DROP POLICY IF EXISTS "Admins update coverage targets" ON public.corpus_coverage_targets;
DROP POLICY IF EXISTS "Admins delete coverage targets" ON public.corpus_coverage_targets;
CREATE POLICY "Admins insert coverage targets"
  ON public.corpus_coverage_targets FOR INSERT TO authenticated
  WITH CHECK ((select private.is_current_user_admin()));
CREATE POLICY "Admins update coverage targets"
  ON public.corpus_coverage_targets FOR UPDATE TO authenticated
  USING ((select private.is_current_user_admin()))
  WITH CHECK ((select private.is_current_user_admin()));
CREATE POLICY "Admins delete coverage targets"
  ON public.corpus_coverage_targets FOR DELETE TO authenticated
  USING ((select private.is_current_user_admin()));

-- Seed default illustrative policy targets once (minimum 1 primary per track x language x difficulty)
INSERT INTO public.corpus_coverage_targets (id, where_clause, min_roots)
SELECT
  t || '-' || l || '-' || d,
  jsonb_build_object('track', t, 'language', l, 'difficulty', d),
  1
FROM unnest(ARRAY['office', 'discovery', 'learning']) AS t
CROSS JOIN unnest(ARRAY['bn', 'en']) AS l
CROSS JOIN unnest(ARRAY['easy', 'moderate', 'hard', 'complex', 'impossible']) AS d
ON CONFLICT (id) DO NOTHING;

-- Persistent shared indexed TRAIN batches
CREATE TABLE IF NOT EXISTS public.corpus_index_batches (
  batch_id TEXT PRIMARY KEY,
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  original_filename TEXT,
  source_sha256 TEXT NOT NULL UNIQUE,
  candidate_sha256 TEXT,
  original_storage_path TEXT,
  candidate_storage_path TEXT,
  partition TEXT NOT NULL DEFAULT 'train' CHECK (partition = 'train'),
  mode TEXT NOT NULL CHECK (mode IN ('admit', 'baseline')),
  decision TEXT NOT NULL CHECK (decision IN ('PASS', 'REJECT', 'REVIEW', 'CONFLICT')),
  code TEXT NOT NULL,
  projection_hash TEXT NOT NULL,
  case_count INT NOT NULL DEFAULT 0,
  role_row_count INT NOT NULL DEFAULT 0,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,
  receipt JSONB,
  published_corpus_seq BIGINT,
  indexed_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reconciled_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.corpus_index_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_index_batches FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_index_batches TO service_role;

-- Persistent indexed primary + linked cases
CREATE TABLE IF NOT EXISTS public.corpus_index_cases (
  cid TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES public.corpus_index_batches(batch_id) ON DELETE CASCADE,
  root_cid TEXT NOT NULL,
  is_root BOOLEAN NOT NULL,
  variant_relation TEXT NOT NULL,
  track TEXT NOT NULL,
  language TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  family TEXT NOT NULL,
  domain TEXT NOT NULL,
  keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
  novelty_signals JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_sha256 TEXT NOT NULL,
  norm_sha256 TEXT NOT NULL,
  view_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_corpus_index_cases_raw ON public.corpus_index_cases(raw_sha256);
CREATE INDEX IF NOT EXISTS idx_corpus_index_cases_norm ON public.corpus_index_cases(norm_sha256);
CREATE INDEX IF NOT EXISTS idx_corpus_index_cases_batch ON public.corpus_index_cases(batch_id);
CREATE INDEX IF NOT EXISTS idx_corpus_index_cases_root ON public.corpus_index_cases(is_root);
ALTER TABLE public.corpus_index_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_index_cases FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_index_cases TO service_role;

-- Inverted sketch keys for scalable near-duplicate lookup
CREATE TABLE IF NOT EXISTS public.corpus_index_keys (
  key TEXT NOT NULL,
  cid TEXT NOT NULL REFERENCES public.corpus_index_cases(cid) ON DELETE CASCADE,
  PRIMARY KEY (key, cid)
);
CREATE INDEX IF NOT EXISTS idx_corpus_index_keys_key ON public.corpus_index_keys(key);
ALTER TABLE public.corpus_index_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_index_keys FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_index_keys TO service_role;

-- Deterministic EXTRACT / TRACE role target registry
CREATE TABLE IF NOT EXISTS public.corpus_role_targets (
  input_sha256 TEXT NOT NULL,
  target_sha256 TEXT NOT NULL,
  batch_id TEXT NOT NULL REFERENCES public.corpus_index_batches(batch_id) ON DELETE CASCADE,
  case_id TEXT,
  row_id TEXT,
  operation TEXT,
  PRIMARY KEY (input_sha256, target_sha256, batch_id)
);
CREATE INDEX IF NOT EXISTS idx_corpus_role_targets_input ON public.corpus_role_targets(input_sha256);
ALTER TABLE public.corpus_role_targets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_role_targets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_role_targets TO service_role;

-- Index reconciliation health & storage audit state
CREATE TABLE IF NOT EXISTS public.corpus_reconciliation_state (
  id TEXT PRIMARY KEY DEFAULT 'primary',
  index_status TEXT NOT NULL DEFAULT 'ready' CHECK (index_status IN ('ready', 'partial', 'stale')),
  last_reconciled_at TIMESTAMPTZ,
  storage_objects_count INT NOT NULL DEFAULT 0,
  indexed_archives_count INT NOT NULL DEFAULT 0,
  missing_archives JSONB NOT NULL DEFAULT '[]'::jsonb,
  unindexed_archives JSONB NOT NULL DEFAULT '[]'::jsonb,
  removed_archives JSONB NOT NULL DEFAULT '[]'::jsonb,
  audit_summary JSONB NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.corpus_reconciliation_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_reconciliation_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_reconciliation_state TO service_role;

INSERT INTO public.corpus_reconciliation_state (id, index_status, last_reconciled_at)
VALUES ('primary', 'ready', now())
ON CONFLICT (id) DO NOTHING;

-- Immutable intake & reconciliation event log
CREATE TABLE IF NOT EXISTS public.corpus_intake_events (
  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id TEXT,
  event_type TEXT NOT NULL,
  actor_id UUID,
  source_sha256 TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_corpus_intake_events_batch ON public.corpus_intake_events(batch_id);
ALTER TABLE public.corpus_intake_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_intake_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_intake_events TO service_role;

CREATE OR REPLACE FUNCTION public.format_corpus_serial_filename(p_seq BIGINT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_seq IS NULL OR p_seq < 1 THEN NULL
    WHEN length(p_seq::text) >= 6 THEN 'corpus_' || p_seq::text || '.zip'
    ELSE 'corpus_' || lpad(p_seq::text, 6, '0') || '.zip'
  END;
$$;

CREATE OR REPLACE FUNCTION public.canonical_corpus_storage_path(
  p_uploaded_by UUID,
  p_seq BIGINT
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_uploaded_by IS NULL OR p_seq IS NULL OR p_seq < 1 THEN NULL
    ELSE p_uploaded_by::text || '/' || public.format_corpus_serial_filename(p_seq)
  END;
$$;

CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_path(
  p_upload_id UUID,
  p_new_storage_path TEXT,
  p_expected_old_path TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
  v_expected_canonical TEXT;
  v_expected_park TEXT;
  v_expected_trashed TEXT;
  v_is_valid_target BOOLEAN := false;
BEGIN
  IF p_upload_id IS NULL OR NULLIF(trim(COALESCE(p_new_storage_path, '')), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Missing upload_id or new storage_path');
  END IF;

  SELECT id, batch_id, uploaded_by, corpus_seq, storage_path, status, is_trashed
  INTO v_row
  FROM public.corpus_uploads
  WHERE id = p_upload_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Corpus upload row not found');
  END IF;

  v_expected_park := v_row.uploaded_by::text || '/.compact_' || v_row.batch_id::text || '.zip';
  v_expected_trashed := v_row.uploaded_by::text || '/.trashed_' || v_row.batch_id::text || '.zip';

  IF p_new_storage_path = v_expected_park OR p_new_storage_path = v_expected_trashed THEN
    v_is_valid_target := true;
  ELSIF v_row.status <> 'failed' AND COALESCE(v_row.is_trashed, false) = false AND v_row.corpus_seq IS NOT NULL AND v_row.corpus_seq >= 1 THEN
    v_expected_canonical := public.canonical_corpus_storage_path(v_row.uploaded_by, v_row.corpus_seq);
    IF p_new_storage_path = v_expected_canonical THEN
      v_is_valid_target := true;
    END IF;
  END IF;

  IF NOT v_is_valid_target THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Requested storage_path does not match canonical serial or authorized park/trash path'
    );
  END IF;

  IF v_row.storage_path = p_new_storage_path THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_canonical', true,
      'storage_path', p_new_storage_path,
      'corpus_seq', v_row.corpus_seq
    );
  END IF;

  IF p_expected_old_path IS NOT NULL AND v_row.storage_path <> p_expected_old_path THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Concurrent storage_path change detected'
    );
  END IF;

  UPDATE public.corpus_uploads
  SET
    storage_path = p_new_storage_path,
    updated_at = now()
  WHERE id = v_row.id;

  UPDATE public.corpus_index_batches
  SET candidate_storage_path = p_new_storage_path
  WHERE batch_id = v_row.batch_id::text;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'corpus_seq', v_row.corpus_seq,
    'previous_storage_path', v_row.storage_path,
    'storage_path', p_new_storage_path
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_corpus_serial_storage_path(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_corpus_serial_storage_path(UUID, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.list_non_canonical_storage_uploads(
  p_limit INT DEFAULT 100,
  p_include_trashed BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_total_published BIGINT := 0;
  v_non_canonical_count BIGINT := 0;
  v_rows JSONB := '[]'::jsonb;
BEGIN
  SELECT COUNT(*) INTO v_total_published
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND (p_include_trashed OR u.is_trashed = false);

  SELECT COUNT(*) INTO v_non_canonical_count
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND (p_include_trashed OR u.is_trashed = false)
    AND u.storage_path IS DISTINCT FROM public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sub.id,
        'batch_id', sub.batch_id,
        'uploaded_by', sub.uploaded_by,
        'corpus_seq', sub.corpus_seq,
        'original_filename', sub.original_filename,
        'storage_path', sub.storage_path,
        'status', sub.status,
        'is_trashed', sub.is_trashed
      )
      ORDER BY sub.corpus_seq ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      u.id,
      u.batch_id,
      u.uploaded_by,
      u.corpus_seq,
      u.original_filename,
      u.storage_path,
      u.status,
      u.is_trashed
    FROM public.corpus_uploads u
    WHERE u.status <> 'failed'
      AND u.corpus_seq IS NOT NULL
      AND u.corpus_seq >= 1
      AND (p_include_trashed OR u.is_trashed = false)
      AND u.storage_path IS DISTINCT FROM public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq)
    ORDER BY u.corpus_seq ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'total_published', v_total_published,
    'total_non_canonical', v_non_canonical_count,
    'rows', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_non_canonical_storage_uploads(INT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_non_canonical_storage_uploads(INT, BOOLEAN) TO service_role;

CREATE OR REPLACE FUNCTION public.list_orphaned_corpus_storage_objects(
  p_limit INT DEFAULT 100,
  p_min_age_minutes INT DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_min_age INT := LEAST(GREATEST(COALESCE(p_min_age_minutes, 60), 5), 525600);
  v_total_orphans BIGINT := 0;
  v_objects JSONB := '[]'::jsonb;
BEGIN
  SELECT COUNT(*)
  INTO v_total_orphans
  FROM storage.objects o
  WHERE o.bucket_id = 'corpus-archives'
    AND o.created_at <= NOW() - make_interval(mins => v_min_age)
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_staging cs WHERE cs.storage_path = o.name
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.corpus_index_batches cb
      WHERE cb.original_storage_path = o.name OR cb.candidate_storage_path = o.name
    );

  SELECT COALESCE(jsonb_agg(to_jsonb(sub)), '[]'::jsonb)
  INTO v_objects
  FROM (
    SELECT
      o.name AS storage_path,
      COALESCE((o.metadata->>'size')::bigint, 0) AS size_bytes,
      o.created_at
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.created_at <= NOW() - make_interval(mins => v_min_age)
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_staging cs WHERE cs.storage_path = o.name
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.corpus_index_batches cb
        WHERE cb.original_storage_path = o.name OR cb.candidate_storage_path = o.name
      )
    ORDER BY o.created_at ASC, o.name ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'total_orphans', v_total_orphans,
    'min_age_minutes', v_min_age,
    'objects', v_objects
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_orphaned_corpus_storage_objects(INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_orphaned_corpus_storage_objects(INT, INT) TO service_role;

-- Concurrency-safe, idempotent admission commit RPC (called by service_role Edge Function)
CREATE OR REPLACE FUNCTION public.commit_screened_corpus_batch(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch_id TEXT := p_payload->>'batch_id';
  v_source_sha TEXT := p_payload->>'source_sha256';
  v_candidate_sha TEXT := p_payload->>'candidate_sha256';
  v_projection TEXT := p_payload->>'projection_hash';
  v_mode TEXT := COALESCE(p_payload->>'mode', 'admit');
  v_uploaded_by UUID := NULLIF(p_payload->>'uploaded_by', '')::UUID;
  v_orig_filename TEXT := COALESCE(NULLIF(p_payload->>'original_filename', ''), 'corpus.zip');
  v_dataset_name TEXT := COALESCE(NULLIF(p_payload->>'dataset_name', ''), 'default-corpus');
  v_model_version TEXT := COALESCE(NULLIF(p_payload->>'model_version', ''), 'v1.0');
  v_storage_path TEXT := p_payload->>'storage_path';
  v_orig_storage_path TEXT := p_payload->>'original_storage_path';
  v_cand_storage_path TEXT := p_payload->>'candidate_storage_path';
  v_file_size BIGINT := COALESCE((p_payload->>'file_size_bytes')::BIGINT, 0);
  v_upload_batch_uuid UUID := COALESCE(NULLIF(p_payload->>'upload_batch_uuid', '')::UUID, gen_random_uuid());
  v_index_status TEXT;
  v_existing RECORD;
  v_dup_case RECORD;
  v_case JSONB;
  v_key TEXT;
  v_role JSONB;
  v_role_conflict INT;
  v_seq BIGINT := NULLIF(p_payload->>'published_corpus_seq', '')::BIGINT;
  v_upload_id UUID := NULL;
  v_event_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  SELECT index_status INTO v_index_status
  FROM public.corpus_reconciliation_state
  WHERE id = 'primary';

  IF v_mode = 'admit' AND COALESCE(v_index_status, 'partial') <> 'ready' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'http_status', 503,
      'code', 'index_incomplete',
      'message', 'Index scan is partial or stale; publication is withheld until reconciliation completes.'
    );
  END IF;

  -- Check idempotency or identity conflict
  SELECT batch_id, source_sha256, projection_hash, receipt, published_corpus_seq, decision, code
  INTO v_existing
  FROM public.corpus_index_batches
  WHERE (batch_id = v_batch_id OR source_sha256 = v_source_sha)
    AND indexed_active = true
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.batch_id = v_batch_id
       AND v_existing.source_sha256 = v_source_sha
       AND v_existing.projection_hash = v_projection THEN
      RETURN jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'http_status', 200,
        'code', 'already_indexed',
        'corpus_seq', v_existing.published_corpus_seq,
        'receipt', v_existing.receipt
      );
    ELSE
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'identity_conflict',
        'message', 'Batch ID or archive digest conflicts with a previously registered archive.'
      );
    END IF;
  END IF;

  -- Re-check exact duplicate inside transaction lock to block simultaneous duplicate copies
  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    SELECT cid, batch_id INTO v_dup_case
    FROM public.corpus_index_cases c
    WHERE c.cid = v_case->>'cid'
       OR c.raw_sha256 = v_case->>'raw_sha256'
       OR c.norm_sha256 = v_case->>'norm_sha256'
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'repeated_workflow',
        'colliding_case_id', v_case->>'cid',
        'existing_case_id', v_dup_case.cid,
        'existing_batch_id', v_dup_case.batch_id
      );
    END IF;
  END LOOP;

  -- Re-check deterministic EXTRACT/TRACE target conflicts under lock
  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    SELECT COUNT(*) INTO v_role_conflict
    FROM public.corpus_role_targets rt
    WHERE rt.input_sha256 = v_role->>'input_sha256'
      AND rt.target_sha256 <> v_role->>'target_sha256';

    IF v_role_conflict > 0 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 422,
        'code', 'conflicting_role_targets',
        'input_sha256', v_role->>'input_sha256'
      );
    END IF;
  END LOOP;

  IF v_mode = 'admit' THEN
    INSERT INTO public.corpus_uploads (
      batch_id,
      uploaded_by,
      original_filename,
      storage_path,
      file_size_bytes,
      sha256,
      mime_type,
      dataset_name,
      model_version,
      status
    )
    VALUES (
      v_upload_batch_uuid,
      v_uploaded_by,
      v_orig_filename,
      v_storage_path,
      v_file_size,
      COALESCE(v_candidate_sha, v_source_sha),
      'application/zip',
      v_dataset_name,
      v_model_version,
      'queued'
    )
    RETURNING id, corpus_seq INTO v_upload_id, v_seq;

    v_storage_path := public.canonical_corpus_storage_path(v_uploaded_by, v_seq);
    UPDATE public.corpus_uploads
    SET storage_path = v_storage_path
    WHERE id = v_upload_id;
  END IF;

  INSERT INTO public.corpus_index_batches (
    batch_id,
    uploaded_by,
    original_filename,
    source_sha256,
    candidate_sha256,
    original_storage_path,
    candidate_storage_path,
    partition,
    mode,
    decision,
    code,
    projection_hash,
    case_count,
    role_row_count,
    events,
    receipt,
    published_corpus_seq,
    indexed_active
  )
  VALUES (
    v_batch_id,
    v_uploaded_by,
    v_orig_filename,
    v_source_sha,
    v_candidate_sha,
    v_orig_storage_path,
    COALESCE(v_storage_path, v_cand_storage_path),
    'train',
    v_mode,
    'PASS',
    CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    v_projection,
    COALESCE((p_payload->>'case_count')::INT, 0),
    COALESCE((p_payload->>'role_row_count')::INT, 0),
    COALESCE(p_payload->'events', '[]'::JSONB),
    jsonb_set(
      COALESCE(p_payload->'receipt', '{}'::JSONB),
      '{corpus_seq}',
      COALESCE(to_jsonb(v_seq), 'null'::JSONB),
      true
    ),
    v_seq,
    true
  );

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_index_cases (
      cid, batch_id, root_cid, is_root, variant_relation,
      track, language, difficulty, family, domain,
      keywords, novelty_signals, raw_sha256, norm_sha256, view_json
    )
    VALUES (
      v_case->>'cid',
      v_batch_id,
      v_case->>'root_cid',
      COALESCE((v_case->>'is_root')::BOOLEAN, true),
      COALESCE(v_case->>'variant_relation', 'primary'),
      COALESCE(v_case->>'track', 'unspecified'),
      COALESCE(v_case->>'language', 'unspecified'),
      COALESCE(v_case->>'difficulty', 'unspecified'),
      COALESCE(v_case->>'family', 'unspecified'),
      COALESCE(v_case->>'domain', 'unspecified'),
      COALESCE(v_case->'keywords', '[]'::JSONB),
      COALESCE(v_case->'novelty_signals', '{}'::JSONB),
      v_case->>'raw_sha256',
      v_case->>'norm_sha256',
      COALESCE(v_case->'view_json', '{}'::JSONB)
    );

    FOR v_key IN SELECT jsonb_array_elements_text(COALESCE(v_case->'keys', '[]'::JSONB))
    LOOP
      INSERT INTO public.corpus_index_keys (key, cid)
      VALUES (v_key, v_case->>'cid')
      ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;

  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_role_targets (
      input_sha256, target_sha256, batch_id, case_id, row_id, operation
    )
    VALUES (
      v_role->>'input_sha256',
      v_role->>'target_sha256',
      v_batch_id,
      v_role->>'case_id',
      v_role->>'row_id',
      v_role->>'operation'
    )
    ON CONFLICT DO NOTHING;
  END LOOP;

  INSERT INTO public.corpus_intake_events (
    batch_id, event_type, actor_id, source_sha256, payload
  )
  VALUES (
    v_batch_id,
    CASE WHEN v_mode = 'baseline' THEN 'baseline_indexed' ELSE 'candidate_committed' END,
    v_uploaded_by,
    v_source_sha,
    jsonb_build_object('corpus_seq', v_seq, 'candidate_sha256', v_candidate_sha)
  )
  RETURNING event_id INTO v_event_id;

  UPDATE public.corpus_reconciliation_state
  SET
    indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
    last_reconciled_at = now()
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'http_status', CASE WHEN v_mode = 'baseline' THEN 200 ELSE 201 END,
    'code', CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    'upload_id', v_upload_id,
    'corpus_seq', v_seq,
    'storage_path', v_storage_path,
    'event_id', v_event_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_screened_corpus_batch(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_screened_corpus_batch(JSONB) TO service_role;

-- Rollback helper if object upload to corpus-archives is interrupted after reservation
CREATE OR REPLACE FUNCTION public.rollback_interrupted_corpus_commit(p_batch_id TEXT, p_upload_id UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));
  IF p_upload_id IS NOT NULL THEN
    DELETE FROM public.corpus_uploads WHERE id = p_upload_id;
  END IF;
  DELETE FROM public.corpus_index_batches WHERE batch_id = p_batch_id;
  INSERT INTO public.corpus_intake_events (batch_id, event_type, payload)
  VALUES (p_batch_id, 'publish_rolled_back', jsonb_build_object('upload_id', p_upload_id));
END;
$$;

REVOKE ALL ON FUNCTION public.rollback_interrupted_corpus_commit(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rollback_interrupted_corpus_commit(TEXT, UUID) TO service_role;

-- Service-role RPC comparing storage.objects ('corpus-archives') vs public.corpus_uploads vs public.corpus_index_batches
CREATE OR REPLACE FUNCTION public.get_corpus_storage_audit()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_storage_count INT := 0;
  v_total_uploads INT := 0;
  v_published_uploads INT := 0;
  v_failed_uploads INT := 0;
  v_missing_seq_uploads INT := 0;
  v_indexed_batches INT := 0;
  v_missing_from_storage JSONB := '[]'::jsonb;
  v_orphaned_storage JSONB := '[]'::jsonb;
BEGIN
  SELECT COUNT(*) INTO v_storage_count
  FROM storage.objects
  WHERE bucket_id = 'corpus-archives';

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE status <> 'failed'),
    COUNT(*) FILTER (WHERE status = 'failed'),
    COUNT(*) FILTER (WHERE status <> 'failed' AND (corpus_seq IS NULL OR corpus_seq < 1))
  INTO v_total_uploads, v_published_uploads, v_failed_uploads, v_missing_seq_uploads
  FROM public.corpus_uploads;

  SELECT COUNT(*) INTO v_indexed_batches
  FROM public.corpus_index_batches
  WHERE indexed_active = true;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', u.id,
    'batch_id', u.batch_id,
    'corpus_seq', u.corpus_seq,
    'storage_path', u.storage_path,
    'status', u.status
  ) ORDER BY u.created_at ASC, u.id ASC), '[]'::jsonb)
  INTO v_missing_from_storage
  FROM public.corpus_uploads u
  LEFT JOIN storage.objects o
    ON o.bucket_id = 'corpus-archives' AND o.name = u.storage_path
  WHERE u.status <> 'failed' AND o.id IS NULL;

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
    'storage_objects_count', v_storage_count,
    'db_total_uploads', v_total_uploads,
    'db_published_uploads', v_published_uploads,
    'db_failed_uploads', v_failed_uploads,
    'db_missing_seq_uploads', v_missing_seq_uploads,
    'indexed_archives_count', v_indexed_batches,
    'missing_from_storage', v_missing_from_storage,
    'orphaned_storage_objects', v_orphaned_storage
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_corpus_storage_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_storage_audit() TO service_role;

-- Service-role RPC returning only the next bounded slice of unindexed published uploads (zero full-bucket/table transfer)
CREATE OR REPLACE FUNCTION public.get_unindexed_corpus_uploads(
  p_limit INT DEFAULT 1,
  p_after_seq BIGINT DEFAULT NULL,
  p_after_created_at TIMESTAMPTZ DEFAULT NULL,
  p_after_id UUID DEFAULT NULL,
  p_offset INT DEFAULT 0,
  p_min_seq BIGINT DEFAULT NULL,
  p_max_seq BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 1), 1), 20);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_total_unindexed INT := 0;
  v_indexed_count INT := 0;
  v_rows JSONB := '[]'::jsonb;
  v_has_more BOOLEAN := false;
BEGIN
  SELECT COUNT(*) INTO v_indexed_count
  FROM public.corpus_index_batches b
  WHERE b.indexed_active = true
    AND (p_min_seq IS NULL OR b.published_corpus_seq >= p_min_seq)
    AND (p_max_seq IS NULL OR b.published_corpus_seq <= p_max_seq);

  SELECT COUNT(*) INTO v_total_unindexed
  FROM public.corpus_uploads u
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= COALESCE(p_min_seq, 1)
    AND (p_max_seq IS NULL OR u.corpus_seq <= p_max_seq)
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_index_batches b
      WHERE b.indexed_active = true
        AND (
          b.published_corpus_seq = u.corpus_seq
          OR b.batch_id = u.batch_id::text
          OR (u.sha256 IS NOT NULL AND (b.source_sha256 = u.sha256 OR b.candidate_sha256 = u.sha256))
        )
    );

  WITH matched AS (
    SELECT
      u.id,
      u.batch_id,
      u.uploaded_by,
      u.original_filename,
      u.storage_path,
      u.sha256,
      u.corpus_seq,
      u.dataset_name,
      u.model_version,
      u.file_size_bytes,
      u.status,
      u.created_at
    FROM public.corpus_uploads u
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND u.corpus_seq IS NOT NULL
      AND u.corpus_seq >= COALESCE(p_min_seq, 1)
      AND (p_max_seq IS NULL OR u.corpus_seq <= p_max_seq)
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_index_batches b
        WHERE b.indexed_active = true
          AND (
            b.published_corpus_seq = u.corpus_seq
            OR b.batch_id = u.batch_id::text
            OR (u.sha256 IS NOT NULL AND (b.source_sha256 = u.sha256 OR b.candidate_sha256 = u.sha256))
          )
      )
      AND (
        p_after_seq IS NULL
        OR u.corpus_seq > p_after_seq
        OR (
          u.corpus_seq = p_after_seq
          AND (
            (p_after_created_at IS NOT NULL AND u.created_at > p_after_created_at)
            OR (p_after_created_at IS NOT NULL AND u.created_at = p_after_created_at AND p_after_id IS NOT NULL AND u.id > p_after_id)
          )
        )
      )
    ORDER BY u.corpus_seq ASC, u.created_at ASC, u.id ASC
    LIMIT (v_limit + 1)
    OFFSET CASE WHEN p_after_seq IS NULL THEN v_offset ELSE 0 END
  )
  SELECT
    (SELECT COUNT(*) > v_limit FROM matched),
    COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (SELECT * FROM matched LIMIT v_limit) s), '[]'::jsonb)
  INTO v_has_more, v_rows;

  RETURN jsonb_build_object(
    'total_unindexed_before', v_total_unindexed,
    'indexed_count_before', v_indexed_count,
    'has_more', COALESCE(v_has_more, false),
    'rows', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_unindexed_corpus_uploads(INT, BIGINT, TIMESTAMPTZ, UUID, INT, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_unindexed_corpus_uploads(INT, BIGINT, TIMESTAMPTZ, UUID, INT, BIGINT, BIGINT) TO service_role;

CREATE OR REPLACE FUNCTION public.get_corpus_coverage_snapshot(
  p_limit INT DEFAULT 12,
  p_after_family TEXT DEFAULT '',
  p_after_domain TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH params AS (
    SELECT
      LEAST(GREATEST(COALESCE(p_limit, 12), 1), 200) AS lim,
      COALESCE(p_after_family, '') AS after_family,
      COALESCE(p_after_domain, '') AS after_domain
  ),
  batch_stats AS (
    SELECT COUNT(*)::bigint AS archives
    FROM public.corpus_index_batches
    WHERE indexed_active = true
  ),
  case_stats AS (
    SELECT
      COUNT(*)::bigint AS case_records,
      COUNT(*) FILTER (WHERE is_root)::bigint AS independent_records
    FROM public.corpus_index_cases
  ),
  unique_roots AS (
    SELECT DISTINCT ON (c.norm_sha256)
      c.norm_sha256,
      COALESCE(c.track, 'unknown') AS track,
      COALESCE(c.language, 'unknown') AS language,
      COALESCE(c.difficulty, 'unknown') AS difficulty,
      COALESCE(c.family, 'unknown') AS family,
      COALESCE(c.domain, 'unknown') AS domain,
      ARRAY(SELECT DISTINCT k FROM jsonb_array_elements_text(COALESCE(c.keywords, '[]'::jsonb)) AS k) AS keywords
    FROM public.corpus_index_cases c
    WHERE c.is_root = true
    ORDER BY c.norm_sha256, c.cid
  ),
  root_totals AS (
    SELECT COUNT(*)::bigint AS distinct_primary_cases FROM unique_roots
  ),
  track_agg AS (
    SELECT COALESCE(jsonb_object_agg(track, cnt), '{}'::jsonb) AS val
    FROM (SELECT track, COUNT(*)::int AS cnt FROM unique_roots GROUP BY track) s
  ),
  lang_agg AS (
    SELECT COALESCE(jsonb_object_agg(language, cnt), '{}'::jsonb) AS val
    FROM (SELECT language, COUNT(*)::int AS cnt FROM unique_roots GROUP BY language) s
  ),
  diff_agg AS (
    SELECT COALESCE(jsonb_object_agg(difficulty, cnt), '{}'::jsonb) AS val
    FROM (SELECT difficulty, COUNT(*)::int AS cnt FROM unique_roots GROUP BY difficulty) s
  ),
  kw_agg AS (
    SELECT COALESCE(jsonb_object_agg(kw, cnt), '{}'::jsonb) AS val
    FROM (
      SELECT kw, COUNT(*)::int AS cnt
      FROM unique_roots r, LATERAL unnest(r.keywords) AS kw
      GROUP BY kw
    ) s
  ),
  fam_counts AS (
    SELECT family AS name, COUNT(*)::int AS roots FROM unique_roots GROUP BY family
  ),
  fam_after AS (
    SELECT fc.name, fc.roots
    FROM fam_counts fc, params p
    WHERE fc.name > p.after_family
    ORDER BY fc.name COLLATE "C" ASC
    LIMIT (SELECT lim + 1 FROM params)
  ),
  fam_page AS (
    SELECT name, roots FROM fam_after LIMIT (SELECT lim FROM params)
  ),
  dom_counts AS (
    SELECT domain AS name, COUNT(*)::int AS roots FROM unique_roots GROUP BY domain
  ),
  dom_after AS (
    SELECT dc.name, dc.roots
    FROM dom_counts dc, params p
    WHERE dc.name > p.after_domain
    ORDER BY dc.name COLLATE "C" ASC
    LIMIT (SELECT lim + 1 FROM params)
  ),
  dom_page AS (
    SELECT name, roots FROM dom_after LIMIT (SELECT lim FROM params)
  ),
  target_eval AS (
    SELECT
      t.id,
      t.where_clause AS "where",
      t.min_roots::int AS minimum,
      (
        SELECT COUNT(*)::int
        FROM unique_roots r
        WHERE (t.where_clause->>'keyword' IS NULL OR (t.where_clause->>'keyword') = ANY(r.keywords))
          AND (t.where_clause->>'track' IS NULL OR r.track = (t.where_clause->>'track'))
          AND (t.where_clause->>'language' IS NULL OR r.language = (t.where_clause->>'language'))
          AND (t.where_clause->>'difficulty' IS NULL OR r.difficulty = (t.where_clause->>'difficulty'))
          AND (t.where_clause->>'family' IS NULL OR r.family = (t.where_clause->>'family'))
          AND (t.where_clause->>'domain' IS NULL OR r.domain = (t.where_clause->>'domain'))
      ) AS observed
    FROM public.corpus_coverage_targets t
  ),
  gap_rows AS (
    SELECT
      id,
      "where",
      minimum,
      observed,
      (minimum - observed) AS additional_roots
    FROM target_eval
    WHERE observed < minimum
  ),
  top_gaps AS (
    SELECT *
    FROM gap_rows
    ORDER BY (observed::double precision / GREATEST(minimum, 1)) ASC, additional_roots DESC, id COLLATE "C" ASC
    LIMIT (SELECT lim FROM params)
  )
  SELECT jsonb_build_object(
    'basis', 'indexed TRAIN archive inventory; unique normalized primary cases',
    'archives', (SELECT archives FROM batch_stats),
    'case_records', (SELECT case_records FROM case_stats),
    'independent_records', (SELECT independent_records FROM case_stats),
    'distinct_primary_cases', (SELECT distinct_primary_cases FROM root_totals),
    'linked_variants', (SELECT case_records - independent_records FROM case_stats),
    'by_track', (SELECT val FROM track_agg),
    'by_language', (SELECT val FROM lang_agg),
    'by_difficulty', (SELECT val FROM diff_agg),
    'families', jsonb_build_object(
      'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', name, 'roots', roots) ORDER BY name COLLATE "C") FROM fam_page), '[]'::jsonb),
      'distinct_labels', (SELECT COUNT(*)::int FROM fam_counts),
      'next_after', CASE WHEN (SELECT COUNT(*) FROM fam_after) > (SELECT lim FROM params) THEN (SELECT name FROM fam_page ORDER BY name COLLATE "C" DESC LIMIT 1) ELSE NULL END
    ),
    'domains', jsonb_build_object(
      'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', name, 'roots', roots) ORDER BY name COLLATE "C") FROM dom_page), '[]'::jsonb),
      'distinct_labels', (SELECT COUNT(*)::int FROM dom_counts),
      'next_after', CASE WHEN (SELECT COUNT(*) FROM dom_after) > (SELECT lim FROM params) THEN (SELECT name FROM dom_page ORDER BY name COLLATE "C" DESC LIMIT 1) ELSE NULL END
    ),
    'keyword_root_counts', (SELECT val FROM kw_agg),
    'under_target_groups', (SELECT COUNT(*)::int FROM gap_rows),
    'suggested_gaps', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', id,
          'where', "where",
          'minimum', minimum,
          'observed', observed,
          'additional_roots', additional_roots
        )
        ORDER BY (observed::double precision / GREATEST(minimum, 1)) ASC, additional_roots DESC, id COLLATE "C" ASC
      )
      FROM top_gaps
    ), '[]'::jsonb),
    'policy', 'operator_targets',
    'guidance', 'Select an under-target group and design a new decision, evidence pattern or solution method. Submit the ZIP for a fresh check.'
  );
$$;

REVOKE ALL ON FUNCTION public.get_corpus_coverage_snapshot(INT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_coverage_snapshot(INT, TEXT, TEXT) TO service_role;

-- Performance indexes for contributor/batch cleanup & cascade deletions
CREATE INDEX IF NOT EXISTS idx_corpus_index_batches_published_seq
  ON public.corpus_index_batches(published_corpus_seq)
  WHERE published_corpus_seq IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_corpus_index_batches_uploaded_by
  ON public.corpus_index_batches(uploaded_by)
  WHERE uploaded_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_corpus_index_batches_candidate_path
  ON public.corpus_index_batches(candidate_storage_path)
  WHERE candidate_storage_path IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_corpus_role_targets_batch_id
  ON public.corpus_role_targets(batch_id);
CREATE INDEX IF NOT EXISTS idx_corpus_index_keys_cid
  ON public.corpus_index_keys(cid);

-- Atomic batch deletion RPC for corpus_uploads + linked index entries (service_role only)
CREATE OR REPLACE FUNCTION public.delete_corpus_uploads_batch(
  p_upload_ids UUID[],
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted_ids UUID[] := ARRAY[]::UUID[];
  v_db_deleted_count INT := 0;
  v_index_batches_deleted INT := 0;
  v_compact_result JSONB := '{}'::jsonb;
BEGIN
  IF p_upload_ids IS NULL OR COALESCE(array_length(p_upload_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'deleted_ids', '[]'::jsonb,
      'db_deleted_count', 0,
      'index_batches_deleted_count', 0
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

  WITH target_uploads AS (
    SELECT id, batch_id, corpus_seq, uploaded_by, storage_path, sha256
    FROM public.corpus_uploads
    WHERE id = ANY(p_upload_ids)
  ),
  deleted_batches AS (
    DELETE FROM public.corpus_index_batches b
    WHERE EXISTS (
      SELECT 1
      FROM target_uploads u
      WHERE (b.uploaded_by IS NULL OR b.uploaded_by = u.uploaded_by)
        AND (
          b.batch_id = u.batch_id::text
          OR (u.corpus_seq IS NOT NULL AND b.published_corpus_seq = u.corpus_seq)
          OR (
            NULLIF(u.storage_path, '') IS NOT NULL
            AND (
              b.candidate_storage_path = u.storage_path
              OR b.original_storage_path = u.storage_path
            )
          )
        )
    )
    RETURNING b.batch_id
  ),
  deleted_uploads AS (
    DELETE FROM public.corpus_uploads u
    WHERE u.id IN (SELECT id FROM target_uploads)
    RETURNING u.id
  )
  SELECT
    COALESCE((SELECT array_agg(id) FROM deleted_uploads), ARRAY[]::UUID[]),
    (SELECT COUNT(*)::INT FROM deleted_uploads),
    (SELECT COUNT(*)::INT FROM deleted_batches)
  INTO v_deleted_ids, v_db_deleted_count, v_index_batches_deleted;

  IF v_db_deleted_count > 0 THEN
    v_compact_result := public.compact_corpus_upload_sequences();
  END IF;

  IF v_index_batches_deleted > 0 THEN
    UPDATE public.corpus_reconciliation_state
    SET
      indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
      last_reconciled_at = now()
    WHERE id = 'primary';
  END IF;

  IF v_db_deleted_count > 0 THEN
    INSERT INTO public.corpus_intake_events (
      batch_id,
      event_type,
      actor_id,
      payload
    )
    VALUES (
      NULL,
      'uploads_deleted',
      p_actor_id,
      jsonb_build_object(
        'db_deleted_count', v_db_deleted_count,
        'index_batches_deleted_count', v_index_batches_deleted,
        'upload_ids', to_jsonb(v_deleted_ids),
        'compaction', v_compact_result
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'deleted_ids', to_jsonb(v_deleted_ids),
    'db_deleted_count', v_db_deleted_count,
    'index_batches_deleted_count', v_index_batches_deleted,
    'compaction', v_compact_result
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_corpus_uploads_batch(UUID[], UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_corpus_uploads_batch(UUID[], UUID) TO service_role;

-- Single-pass SQL aggregation RPC for corpus-api /stats (service_role only)
CREATE OR REPLACE FUNCTION public.get_corpus_upload_stats(p_dataset_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT corpus_seq, file_size_bytes, sha256, status, is_trashed, training_status, in_quality_queue, quality_status
    FROM public.corpus_uploads
    WHERE p_dataset_name IS NULL OR dataset_name = p_dataset_name
  ),
  active_rows AS (
    SELECT corpus_seq, file_size_bytes, sha256, status, training_status, in_quality_queue, quality_status
    FROM scoped
    WHERE is_trashed = false
  ),
  published AS (
    SELECT corpus_seq, file_size_bytes, sha256, status, training_status, in_quality_queue, quality_status
    FROM active_rows
    WHERE status <> 'failed'
  )
  SELECT jsonb_build_object(
    'total_count', (SELECT COUNT(*)::BIGINT FROM published),
    'active_count', (SELECT COUNT(*)::BIGINT FROM active_rows WHERE in_quality_queue = false AND training_status <> 'in_training'),
    'quality_check_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = true),
    'quality_in_review_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = true AND quality_status = 'in_quality_check'),
    'quality_needs_fix_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = true AND quality_status = 'needs_fix'),
    'quality_passed_count', (SELECT COUNT(*)::BIGINT FROM published WHERE quality_status = 'quality_passed'),
    'training_queue_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = false AND training_status = 'in_training'),
    'in_training_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = false AND training_status = 'in_training'),
    'queued_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = false AND training_status <> 'in_training' AND status = 'queued'),
    'processing_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = false AND (training_status = 'in_training' OR status = 'processing')),
    'completed_count', (SELECT COUNT(*)::BIGINT FROM published WHERE training_status = 'completed' OR status = 'completed'),
    'trashed_count', (SELECT COUNT(*)::BIGINT FROM scoped WHERE is_trashed = true),
    'failed_count', (SELECT COUNT(*)::BIGINT FROM active_rows WHERE status = 'failed'),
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

-- Atomic batch Quality Check status & queue transition RPC (service_role only, invoked via corpus-upload / corpus-api)
CREATE OR REPLACE FUNCTION public.set_corpus_quality_status_batch(
  p_upload_ids UUID[],
  p_actor_id UUID DEFAULT NULL,
  p_in_quality_queue BOOLEAN DEFAULT NULL,
  p_quality_status TEXT DEFAULT NULL,
  p_quality_notes TEXT DEFAULT NULL,
  p_update_notes BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated_ids UUID[] := ARRAY[]::UUID[];
  v_updated_count INT := 0;
  v_clean_notes TEXT := NULLIF(trim(COALESCE(p_quality_notes, '')), '');
BEGIN
  IF p_quality_status IS NOT NULL AND p_quality_status NOT IN ('unchecked', 'in_quality_check', 'needs_fix', 'quality_passed') THEN
    RAISE EXCEPTION 'Invalid quality_status: %. Expected unchecked, in_quality_check, needs_fix, or quality_passed.', p_quality_status;
  END IF;

  IF p_upload_ids IS NULL OR COALESCE(array_length(p_upload_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'updated_ids', '[]'::jsonb,
      'updated_count', 0
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  WITH updated_uploads AS (
    UPDATE public.corpus_uploads u
    SET
      in_quality_queue = COALESCE(
        p_in_quality_queue,
        CASE
          WHEN p_quality_status = 'in_quality_check' THEN true
          WHEN p_quality_status = 'unchecked' THEN false
          ELSE u.in_quality_queue
        END
      ),
      quality_status = CASE
        WHEN p_quality_status IS NOT NULL THEN p_quality_status
        WHEN COALESCE(p_in_quality_queue, u.in_quality_queue) = true THEN 'in_quality_check'
        WHEN p_in_quality_queue = false AND u.quality_status = 'in_quality_check' THEN 'unchecked'
        ELSE u.quality_status
      END,
      quality_notes = CASE
        WHEN p_update_notes THEN v_clean_notes
        ELSE u.quality_notes
      END,
      quality_queued_at = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE u.in_quality_queue END
        ) = true THEN COALESCE(u.quality_queued_at, now())
        ELSE u.quality_queued_at
      END,
      quality_queued_by = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE u.in_quality_queue END
        ) = true THEN COALESCE(u.quality_queued_by, p_actor_id)
        ELSE u.quality_queued_by
      END,
      quality_checked_at = CASE
        WHEN p_quality_status IN ('needs_fix', 'quality_passed') THEN now()
        WHEN p_quality_status = 'unchecked' THEN NULL
        ELSE u.quality_checked_at
      END,
      quality_checked_by = CASE
        WHEN p_quality_status IN ('needs_fix', 'quality_passed') THEN COALESCE(p_actor_id, u.quality_checked_by)
        WHEN p_quality_status = 'unchecked' THEN NULL
        ELSE u.quality_checked_by
      END,
      training_status = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE false END
        ) = true AND u.training_status = 'in_training' THEN 'none'
        ELSE u.training_status
      END,
      training_queued_at = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE false END
        ) = true AND u.training_status = 'in_training' THEN NULL
        ELSE u.training_queued_at
      END,
      training_queued_by = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE false END
        ) = true AND u.training_status = 'in_training' THEN NULL
        ELSE u.training_queued_by
      END,
      status = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE false END
        ) = true AND u.training_status = 'in_training' AND u.status = 'processing' THEN 'queued'
        ELSE u.status
      END,
      updated_at = now()
    WHERE u.id = ANY(p_upload_ids)
      AND u.is_trashed = false
      AND u.status <> 'failed'
    RETURNING u.id
  )
  SELECT
    COALESCE((SELECT array_agg(id) FROM updated_uploads), ARRAY[]::UUID[]),
    (SELECT COUNT(*)::INT FROM updated_uploads)
  INTO v_updated_ids, v_updated_count;

  IF v_updated_count > 0 THEN
    INSERT INTO public.corpus_intake_events (
      batch_id,
      event_type,
      actor_id,
      payload
    )
    VALUES (
      NULL,
      'uploads_quality_status_updated',
      p_actor_id,
      jsonb_build_object(
        'in_quality_queue', p_in_quality_queue,
        'quality_status', p_quality_status,
        'updated_count', v_updated_count,
        'upload_ids', to_jsonb(v_updated_ids)
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'updated_ids', to_jsonb(v_updated_ids),
    'updated_count', v_updated_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_corpus_quality_status_batch(UUID[], UUID, BOOLEAN, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_corpus_quality_status_batch(UUID[], UUID, BOOLEAN, TEXT, TEXT, BOOLEAN) TO service_role;

-- Atomic batch Training status transition RPC (service_role only, invoked via corpus-upload Edge Function)
CREATE OR REPLACE FUNCTION public.set_corpus_training_status_batch(
  p_upload_ids UUID[],
  p_actor_id UUID DEFAULT NULL,
  p_training_status TEXT DEFAULT 'in_training'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated_ids UUID[] := ARRAY[]::UUID[];
  v_updated_count INT := 0;
BEGIN
  IF p_training_status NOT IN ('none', 'in_training', 'completed') THEN
    RAISE EXCEPTION 'Invalid training_status: %. Expected none, in_training, or completed.', p_training_status;
  END IF;

  IF p_upload_ids IS NULL OR COALESCE(array_length(p_upload_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'updated_ids', '[]'::jsonb,
      'updated_count', 0
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  WITH updated_uploads AS (
    UPDATE public.corpus_uploads u
    SET
      training_status = p_training_status,
      in_quality_queue = CASE WHEN p_training_status = 'in_training' THEN false ELSE u.in_quality_queue END,
      quality_status = CASE
        WHEN p_training_status = 'in_training' AND u.in_quality_queue = true AND u.quality_status = 'in_quality_check' THEN 'quality_passed'
        ELSE u.quality_status
      END,
      quality_checked_at = CASE
        WHEN p_training_status = 'in_training' AND u.in_quality_queue = true AND u.quality_status = 'in_quality_check' THEN COALESCE(u.quality_checked_at, now())
        ELSE u.quality_checked_at
      END,
      quality_checked_by = CASE
        WHEN p_training_status = 'in_training' AND u.in_quality_queue = true AND u.quality_status = 'in_quality_check' THEN COALESCE(u.quality_checked_by, p_actor_id)
        ELSE u.quality_checked_by
      END,
      training_queued_at = CASE
        WHEN p_training_status = 'in_training' THEN COALESCE(u.training_queued_at, now())
        WHEN p_training_status = 'none' THEN NULL
        ELSE u.training_queued_at
      END,
      training_queued_by = CASE
        WHEN p_training_status = 'in_training' THEN COALESCE(u.training_queued_by, p_actor_id)
        WHEN p_training_status = 'none' THEN NULL
        ELSE u.training_queued_by
      END,
      status = CASE
        WHEN p_training_status = 'in_training' THEN 'processing'
        WHEN p_training_status = 'completed' THEN 'completed'
        ELSE 'queued'
      END,
      completed_at = CASE
        WHEN p_training_status = 'completed' THEN COALESCE(u.completed_at, now()::text)
        WHEN p_training_status = 'none' THEN NULL
        ELSE u.completed_at
      END,
      updated_at = now()
    WHERE u.id = ANY(p_upload_ids)
      AND u.is_trashed = false
      AND u.status <> 'failed'
    RETURNING u.id
  )
  SELECT
    COALESCE((SELECT array_agg(id) FROM updated_uploads), ARRAY[]::UUID[]),
    (SELECT COUNT(*)::INT FROM updated_uploads)
  INTO v_updated_ids, v_updated_count;

  IF v_updated_count > 0 THEN
    INSERT INTO public.corpus_intake_events (
      batch_id,
      event_type,
      actor_id,
      payload
    )
    VALUES (
      NULL,
      'uploads_training_status_updated',
      p_actor_id,
      jsonb_build_object(
        'training_status', p_training_status,
        'updated_count', v_updated_count,
        'upload_ids', to_jsonb(v_updated_ids)
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'updated_ids', to_jsonb(v_updated_ids),
    'updated_count', v_updated_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_corpus_training_status_batch(UUID[], UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_corpus_training_status_batch(UUID[], UUID, TEXT) TO service_role;

-- Atomic batch Trash / Restore RPC (service_role only, invoked via corpus-upload Edge Function)
CREATE OR REPLACE FUNCTION public.trash_corpus_uploads_batch(
  p_upload_ids UUID[],
  p_actor_id UUID DEFAULT NULL,
  p_is_trashed BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated_ids UUID[] := ARRAY[]::UUID[];
  v_updated_count INT := 0;
  v_index_batches_updated INT := 0;
  v_compact_result JSONB := '{}'::jsonb;
BEGIN
  IF p_upload_ids IS NULL OR COALESCE(array_length(p_upload_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'updated_ids', '[]'::jsonb,
      'updated_count', 0,
      'index_batches_updated_count', 0
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

  WITH updated_uploads AS (
    UPDATE public.corpus_uploads u
    SET
      is_trashed = p_is_trashed,
      corpus_seq = CASE WHEN p_is_trashed THEN NULL ELSE u.corpus_seq END,
      trashed_at = CASE WHEN p_is_trashed THEN COALESCE(u.trashed_at, now()) ELSE NULL END,
      trashed_by = CASE WHEN p_is_trashed THEN p_actor_id ELSE NULL END,
      training_status = CASE WHEN p_is_trashed THEN 'none' ELSE u.training_status END,
      training_queued_at = CASE WHEN p_is_trashed THEN NULL ELSE u.training_queued_at END,
      training_queued_by = CASE WHEN p_is_trashed THEN NULL ELSE u.training_queued_by END,
      in_quality_queue = CASE WHEN p_is_trashed THEN false ELSE u.in_quality_queue END,
      quality_status = CASE
        WHEN p_is_trashed AND u.quality_status = 'in_quality_check' THEN 'unchecked'
        ELSE u.quality_status
      END,
      status = CASE WHEN p_is_trashed AND u.status = 'processing' THEN 'queued' ELSE u.status END,
      updated_at = now()
    WHERE u.id = ANY(p_upload_ids)
    RETURNING u.id, u.batch_id, u.corpus_seq, u.uploaded_by, u.storage_path
  ),
  updated_batches AS (
    UPDATE public.corpus_index_batches b
    SET indexed_active = NOT p_is_trashed
    WHERE EXISTS (
      SELECT 1
      FROM updated_uploads u
      WHERE (b.uploaded_by IS NULL OR b.uploaded_by = u.uploaded_by)
        AND (
          b.batch_id = u.batch_id::text
          OR (u.corpus_seq IS NOT NULL AND b.published_corpus_seq = u.corpus_seq)
          OR (
            NULLIF(u.storage_path, '') IS NOT NULL
            AND (
              b.candidate_storage_path = u.storage_path
              OR b.original_storage_path = u.storage_path
            )
          )
        )
    )
    RETURNING b.batch_id
  )
  SELECT
    COALESCE((SELECT array_agg(id) FROM updated_uploads), ARRAY[]::UUID[]),
    (SELECT COUNT(*)::INT FROM updated_uploads),
    (SELECT COUNT(*)::INT FROM updated_batches)
  INTO v_updated_ids, v_updated_count, v_index_batches_updated;

  IF v_updated_count > 0 THEN
    v_compact_result := public.compact_corpus_upload_sequences();
  END IF;

  IF v_index_batches_updated > 0 THEN
    UPDATE public.corpus_reconciliation_state
    SET
      indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
      last_reconciled_at = now()
    WHERE id = 'primary';
  END IF;

  IF v_updated_count > 0 THEN
    INSERT INTO public.corpus_intake_events (
      batch_id,
      event_type,
      actor_id,
      payload
    )
    VALUES (
      NULL,
      CASE WHEN p_is_trashed THEN 'uploads_trashed' ELSE 'uploads_restored' END,
      p_actor_id,
      jsonb_build_object(
        'updated_count', v_updated_count,
        'index_batches_updated_count', v_index_batches_updated,
        'upload_ids', to_jsonb(v_updated_ids),
        'compaction', v_compact_result
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'updated_ids', to_jsonb(v_updated_ids),
    'updated_count', v_updated_count,
    'index_batches_updated_count', v_index_batches_updated,
    'compaction', v_compact_result
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trash_corpus_uploads_batch(UUID[], UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trash_corpus_uploads_batch(UUID[], UUID, BOOLEAN) TO service_role;


-- ==============================================================================
-- 6. Dedicated Admin-Only Audit Reference Archives (Isolated from Active Corpus)
-- ==============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'corpus-audit-references',
  'corpus-audit-references',
  false,
  33554432,
  ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 33554432,
  allowed_mime_types = ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip'];

CREATE TABLE IF NOT EXISTS public.audit_reference_archives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploaded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 33554432),
  sha256 TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/zip',
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_audit_ref_zip_path CHECK (
    storage_path !~ '(^|/)\.\.(/|$)'
    AND lower(storage_path) LIKE '%.zip'
    AND lower(original_filename) LIKE '%.zip'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_audit_reference_archives_single_active
  ON public.audit_reference_archives(is_active)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_audit_reference_archives_created_at
  ON public.audit_reference_archives(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_reference_archives_uploaded_by
  ON public.audit_reference_archives(uploaded_by)
  WHERE uploaded_by IS NOT NULL;

REVOKE ALL ON public.audit_reference_archives FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.audit_reference_archives TO authenticated;
GRANT ALL ON public.audit_reference_archives TO service_role;

ALTER TABLE public.audit_reference_archives ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage audit reference archives select" ON public.audit_reference_archives;
CREATE POLICY "Admins manage audit reference archives select"
  ON public.audit_reference_archives
  FOR SELECT
  TO authenticated
  USING ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins manage audit reference archives insert" ON public.audit_reference_archives;
CREATE POLICY "Admins manage audit reference archives insert"
  ON public.audit_reference_archives
  FOR INSERT
  TO authenticated
  WITH CHECK ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins manage audit reference archives update" ON public.audit_reference_archives;
CREATE POLICY "Admins manage audit reference archives update"
  ON public.audit_reference_archives
  FOR UPDATE
  TO authenticated
  USING ((select private.is_current_user_admin()))
  WITH CHECK ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins manage audit reference archives delete" ON public.audit_reference_archives;
CREATE POLICY "Admins manage audit reference archives delete"
  ON public.audit_reference_archives
  FOR DELETE
  TO authenticated
  USING ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins select audit reference objects" ON storage.objects;
CREATE POLICY "Admins select audit reference objects"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'corpus-audit-references'
    AND (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Admins insert audit reference objects" ON storage.objects;
CREATE POLICY "Admins insert audit reference objects"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'corpus-audit-references'
    AND (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Admins update audit reference objects" ON storage.objects;
CREATE POLICY "Admins update audit reference objects"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'corpus-audit-references'
    AND (select private.is_current_user_admin())
  )
  WITH CHECK (
    bucket_id = 'corpus-audit-references'
    AND (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Admins delete audit reference objects" ON storage.objects;
CREATE POLICY "Admins delete audit reference objects"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'corpus-audit-references'
    AND (select private.is_current_user_admin())
  );

-- ============================================================================
-- 1M-SCALE SEARCH INDEXES, O(1) OVERSIGHT COUNTERS & SERVER-SIDE PAGINATION
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_filename_trgm
  ON public.corpus_uploads USING gin (original_filename extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_quality_notes_trgm
  ON public.corpus_uploads USING gin (quality_notes extensions.gin_trgm_ops)
  WHERE quality_notes IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_sha256_prefix
  ON public.corpus_uploads (lower(sha256) text_pattern_ops)
  WHERE sha256 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_batch_id_text_trgm
  ON public.corpus_uploads USING gin ((batch_id::text) extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_tab_created_at
  ON public.corpus_uploads (created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status <> 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_tab_uploader_created_at
  ON public.corpus_uploads (uploaded_by, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status <> 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_tab_status_created_at
  ON public.corpus_uploads (status, training_status, quality_status, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status <> 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_qc_tab_sort
  ON public.corpus_uploads (quality_queued_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_qc_tab_status_sort
  ON public.corpus_uploads (quality_status, quality_queued_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_qc_tab_uploader_sort
  ON public.corpus_uploads (uploaded_by, quality_queued_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_training_tab_sort
  ON public.corpus_uploads (training_queued_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status = 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_training_tab_uploader_sort
  ON public.corpus_uploads (uploaded_by, training_queued_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status = 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_trash_tab_sort
  ON public.corpus_uploads (trashed_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_trash_tab_uploader_sort
  ON public.corpus_uploads (uploaded_by, trashed_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_dataset_active_sort
  ON public.corpus_uploads (dataset_name, is_trashed, created_at DESC, id DESC);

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

CREATE TABLE IF NOT EXISTS public.corpus_oversight_counters (
  id TEXT PRIMARY KEY DEFAULT 'global',
  total_count BIGINT NOT NULL DEFAULT 0,
  active_count BIGINT NOT NULL DEFAULT 0,
  quality_check_count BIGINT NOT NULL DEFAULT 0,
  training_count BIGINT NOT NULL DEFAULT 0,
  trashed_count BIGINT NOT NULL DEFAULT 0,
  active_queued_count BIGINT NOT NULL DEFAULT 0,
  active_completed_count BIGINT NOT NULL DEFAULT 0,
  active_failed_count BIGINT NOT NULL DEFAULT 0,
  active_qc_passed_count BIGINT NOT NULL DEFAULT 0,
  active_needs_fix_count BIGINT NOT NULL DEFAULT 0,
  qc_review_count BIGINT NOT NULL DEFAULT 0,
  qc_needs_fix_count BIGINT NOT NULL DEFAULT 0,
  qc_passed_count BIGINT NOT NULL DEFAULT 0,
  trash_queued_count BIGINT NOT NULL DEFAULT 0,
  trash_in_training_count BIGINT NOT NULL DEFAULT 0,
  trash_completed_count BIGINT NOT NULL DEFAULT 0,
  trash_failed_count BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

REVOKE ALL ON public.corpus_oversight_counters FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.corpus_oversight_counters TO authenticated;
GRANT ALL ON public.corpus_oversight_counters TO service_role;

ALTER TABLE public.corpus_oversight_counters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read corpus oversight counters" ON public.corpus_oversight_counters;
CREATE POLICY "Admins can read corpus oversight counters"
  ON public.corpus_oversight_counters
  FOR SELECT
  TO authenticated
  USING ((select private.is_current_user_admin()));

CREATE OR REPLACE FUNCTION public.sync_corpus_oversight_counters_ins()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.corpus_oversight_counters c
  SET
    total_count = c.total_count + d.total_d,
    active_count = c.active_count + d.active_d,
    quality_check_count = c.quality_check_count + d.qc_d,
    training_count = c.training_count + d.train_d,
    trashed_count = c.trashed_count + d.trash_d,
    active_queued_count = c.active_queued_count + d.a_queued_d,
    active_completed_count = c.active_completed_count + d.a_comp_d,
    active_failed_count = c.active_failed_count + d.a_fail_d,
    active_qc_passed_count = c.active_qc_passed_count + d.a_qcp_d,
    active_needs_fix_count = c.active_needs_fix_count + d.a_qcf_d,
    qc_review_count = c.qc_review_count + d.q_rev_d,
    qc_needs_fix_count = c.qc_needs_fix_count + d.q_fix_d,
    qc_passed_count = c.qc_passed_count + d.q_pas_d,
    trash_queued_count = c.trash_queued_count + d.t_queued_d,
    trash_in_training_count = c.trash_in_training_count + d.t_train_d,
    trash_completed_count = c.trash_completed_count + d.t_comp_d,
    trash_failed_count = c.trash_failed_count + d.t_fail_d,
    updated_at = now()
  FROM (
    SELECT
      COUNT(*)::BIGINT AS total_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training')::BIGINT AS active_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue)::BIGINT AS qc_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status = 'in_training')::BIGINT AS train_d,
      COUNT(*) FILTER (WHERE is_trashed)::BIGINT AS trash_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS a_queued_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS a_comp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'failed')::BIGINT AS a_fail_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'quality_passed')::BIGINT AS a_qcp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'needs_fix')::BIGINT AS a_qcf_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'in_quality_check')::BIGINT AS q_rev_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'needs_fix')::BIGINT AS q_fix_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'quality_passed')::BIGINT AS q_pas_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS t_queued_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND (training_status = 'in_training' OR status = 'processing'))::BIGINT AS t_train_d,
      COUNT(*) FILTER (WHERE is_trashed AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS t_comp_d,
      COUNT(*) FILTER (WHERE is_trashed AND status = 'failed')::BIGINT AS t_fail_d
    FROM new_rows
  ) d
  WHERE c.id = 'global' AND d.total_d <> 0;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_corpus_oversight_counters_del()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.corpus_oversight_counters c
  SET
    total_count = GREATEST(0, c.total_count - d.total_d),
    active_count = GREATEST(0, c.active_count - d.active_d),
    quality_check_count = GREATEST(0, c.quality_check_count - d.qc_d),
    training_count = GREATEST(0, c.training_count - d.train_d),
    trashed_count = GREATEST(0, c.trashed_count - d.trash_d),
    active_queued_count = GREATEST(0, c.active_queued_count - d.a_queued_d),
    active_completed_count = GREATEST(0, c.active_completed_count - d.a_comp_d),
    active_failed_count = GREATEST(0, c.active_failed_count - d.a_fail_d),
    active_qc_passed_count = GREATEST(0, c.active_qc_passed_count - d.a_qcp_d),
    active_needs_fix_count = GREATEST(0, c.active_needs_fix_count - d.a_qcf_d),
    qc_review_count = GREATEST(0, c.qc_review_count - d.q_rev_d),
    qc_needs_fix_count = GREATEST(0, c.qc_needs_fix_count - d.q_fix_d),
    qc_passed_count = GREATEST(0, c.qc_passed_count - d.q_pas_d),
    trash_queued_count = GREATEST(0, c.trash_queued_count - d.t_queued_d),
    trash_in_training_count = GREATEST(0, c.trash_in_training_count - d.t_train_d),
    trash_completed_count = GREATEST(0, c.trash_completed_count - d.t_comp_d),
    trash_failed_count = GREATEST(0, c.trash_failed_count - d.t_fail_d),
    updated_at = now()
  FROM (
    SELECT
      COUNT(*)::BIGINT AS total_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training')::BIGINT AS active_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue)::BIGINT AS qc_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status = 'in_training')::BIGINT AS train_d,
      COUNT(*) FILTER (WHERE is_trashed)::BIGINT AS trash_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS a_queued_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS a_comp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'failed')::BIGINT AS a_fail_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'quality_passed')::BIGINT AS a_qcp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'needs_fix')::BIGINT AS a_qcf_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'in_quality_check')::BIGINT AS q_rev_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'needs_fix')::BIGINT AS q_fix_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'quality_passed')::BIGINT AS q_pas_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS t_queued_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND (training_status = 'in_training' OR status = 'processing'))::BIGINT AS t_train_d,
      COUNT(*) FILTER (WHERE is_trashed AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS t_comp_d,
      COUNT(*) FILTER (WHERE is_trashed AND status = 'failed')::BIGINT AS t_fail_d
    FROM old_rows
  ) d
  WHERE c.id = 'global' AND d.total_d <> 0;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_corpus_oversight_counters_upd()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.corpus_oversight_counters c
  SET
    active_count = GREATEST(0, c.active_count + n.active_d - o.active_d),
    quality_check_count = GREATEST(0, c.quality_check_count + n.qc_d - o.qc_d),
    training_count = GREATEST(0, c.training_count + n.train_d - o.train_d),
    trashed_count = GREATEST(0, c.trashed_count + n.trash_d - o.trash_d),
    active_queued_count = GREATEST(0, c.active_queued_count + n.a_queued_d - o.a_queued_d),
    active_completed_count = GREATEST(0, c.active_completed_count + n.a_comp_d - o.a_comp_d),
    active_failed_count = GREATEST(0, c.active_failed_count + n.a_fail_d - o.a_fail_d),
    active_qc_passed_count = GREATEST(0, c.active_qc_passed_count + n.a_qcp_d - o.a_qcp_d),
    active_needs_fix_count = GREATEST(0, c.active_needs_fix_count + n.a_qcf_d - o.a_qcf_d),
    qc_review_count = GREATEST(0, c.qc_review_count + n.q_rev_d - o.q_rev_d),
    qc_needs_fix_count = GREATEST(0, c.qc_needs_fix_count + n.q_fix_d - o.q_fix_d),
    qc_passed_count = GREATEST(0, c.qc_passed_count + n.q_pas_d - o.q_pas_d),
    trash_queued_count = GREATEST(0, c.trash_queued_count + n.t_queued_d - o.t_queued_d),
    trash_in_training_count = GREATEST(0, c.trash_in_training_count + n.t_train_d - o.t_train_d),
    trash_completed_count = GREATEST(0, c.trash_completed_count + n.t_comp_d - o.t_comp_d),
    trash_failed_count = GREATEST(0, c.trash_failed_count + n.t_fail_d - o.t_fail_d),
    updated_at = now()
  FROM (
    SELECT
      COUNT(*)::BIGINT AS rows_n,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training')::BIGINT AS active_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue)::BIGINT AS qc_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status = 'in_training')::BIGINT AS train_d,
      COUNT(*) FILTER (WHERE is_trashed)::BIGINT AS trash_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS a_queued_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS a_comp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'failed')::BIGINT AS a_fail_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'quality_passed')::BIGINT AS a_qcp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'needs_fix')::BIGINT AS a_qcf_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'in_quality_check')::BIGINT AS q_rev_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'needs_fix')::BIGINT AS q_fix_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'quality_passed')::BIGINT AS q_pas_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS t_queued_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND (training_status = 'in_training' OR status = 'processing'))::BIGINT AS t_train_d,
      COUNT(*) FILTER (WHERE is_trashed AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS t_comp_d,
      COUNT(*) FILTER (WHERE is_trashed AND status = 'failed')::BIGINT AS t_fail_d
    FROM new_rows
  ) n,
  (
    SELECT
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training')::BIGINT AS active_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue)::BIGINT AS qc_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status = 'in_training')::BIGINT AS train_d,
      COUNT(*) FILTER (WHERE is_trashed)::BIGINT AS trash_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS a_queued_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS a_comp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'failed')::BIGINT AS a_fail_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'quality_passed')::BIGINT AS a_qcp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'needs_fix')::BIGINT AS a_qcf_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'in_quality_check')::BIGINT AS q_rev_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'needs_fix')::BIGINT AS q_fix_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'quality_passed')::BIGINT AS q_pas_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS t_queued_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND (training_status = 'in_training' OR status = 'processing'))::BIGINT AS t_train_d,
      COUNT(*) FILTER (WHERE is_trashed AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS t_comp_d,
      COUNT(*) FILTER (WHERE is_trashed AND status = 'failed')::BIGINT AS t_fail_d
    FROM old_rows
  ) o
  WHERE c.id = 'global' AND n.rows_n <> 0;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE TRIGGER trg_corpus_uploads_counters_ins
  AFTER INSERT ON public.corpus_uploads
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_corpus_oversight_counters_ins();

CREATE OR REPLACE TRIGGER trg_corpus_uploads_counters_del
  AFTER DELETE ON public.corpus_uploads
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_corpus_oversight_counters_del();

CREATE OR REPLACE TRIGGER trg_corpus_uploads_counters_upd
  AFTER UPDATE ON public.corpus_uploads
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_corpus_oversight_counters_upd();

REVOKE ALL ON FUNCTION public.sync_corpus_oversight_counters_ins() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_corpus_oversight_counters_del() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_corpus_oversight_counters_upd() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.matches_corpus_status_filter(
  p_status TEXT,
  p_training_status TEXT,
  p_quality_status TEXT,
  p_in_quality_queue BOOLEAN,
  p_status_filter TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE COALESCE(NULLIF(trim(p_status_filter), ''), 'all')
    WHEN 'all' THEN true
    WHEN 'quality_check' THEN p_in_quality_queue OR p_quality_status = 'in_quality_check'
    WHEN 'in_quality_check' THEN p_in_quality_queue OR p_quality_status = 'in_quality_check'
    WHEN 'needs_fix' THEN p_quality_status = 'needs_fix'
    WHEN 'quality_passed' THEN p_quality_status = 'quality_passed'
    WHEN 'in_training' THEN NOT p_in_quality_queue AND (p_training_status = 'in_training' OR p_status = 'processing')
    WHEN 'processing' THEN NOT p_in_quality_queue AND (p_training_status = 'in_training' OR p_status = 'processing')
    WHEN 'completed' THEN p_training_status = 'completed' OR p_status = 'completed'
    WHEN 'queued' THEN p_status = 'queued' AND NOT p_in_quality_queue AND p_training_status <> 'in_training'
    ELSE p_status = p_status_filter
  END;
$$;

REVOKE ALL ON FUNCTION public.matches_corpus_status_filter(TEXT, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.matches_corpus_status_filter(TEXT, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated, service_role;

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

REVOKE ALL ON FUNCTION public.list_corpus_uploads_page(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_corpus_uploads_page(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_corpus_upload_ids(
  p_scope TEXT DEFAULT 'active',
  p_mine_only BOOLEAN DEFAULT false,
  p_include_all_non_trashed_in_active BOOLEAN DEFAULT false,
  p_contributor_id UUID DEFAULT NULL,
  p_status_filter TEXT DEFAULT 'all',
  p_dataset_name TEXT DEFAULT 'all',
  p_search TEXT DEFAULT '',
  p_matching_contributor_ids UUID[] DEFAULT NULL,
  p_sort_order TEXT DEFAULT 'desc',
  p_limit INT DEFAULT 5000
)
RETURNS TABLE (id UUID)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_scope TEXT := COALESCE(NULLIF(trim(p_scope), ''), 'active');
  v_sort TEXT := CASE WHEN lower(trim(COALESCE(p_sort_order, 'desc'))) = 'asc' THEN 'asc' ELSE 'desc' END;
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 5000), 1), 5000);
  v_search TEXT := trim(COALESCE(p_search, ''));
  v_search_nohash TEXT := CASE WHEN v_search LIKE '#%' THEN substr(v_search, 2) ELSE v_search END;
  v_seq_target INTEGER := CASE WHEN v_search_nohash ~ '^[0-9]{1,9}$' THEN v_search_nohash::INTEGER ELSE NULL END;
  v_search_like TEXT := CASE WHEN v_search <> '' THEN '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%' ELSE NULL END;
  v_sha_prefix TEXT := CASE WHEN length(v_search) >= 4 AND v_search ~ '^[0-9a-fA-F]+$' THEN lower(v_search) || '%' ELSE NULL END;
  v_status TEXT := COALESCE(NULLIF(trim(p_status_filter), ''), 'all');
  v_dataset TEXT := COALESCE(NULLIF(trim(p_dataset_name), ''), 'all');
  v_uid UUID := auth.uid();
BEGIN
  RETURN QUERY
  SELECT cu.id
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
      v_status = 'all'
      OR public.matches_corpus_status_filter(cu.status, cu.training_status, cu.quality_status, cu.in_quality_queue, v_status)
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
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.list_corpus_upload_ids(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_corpus_upload_ids(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT) TO authenticated;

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

REVOKE ALL ON FUNCTION public.get_corpus_oversight_summary(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_corpus_oversight_summary(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.run_corpus_storage_and_index_audit()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_storage_audit JSONB;
  v_missing_from_storage JSONB;
  v_orphaned_storage JSONB;
  v_storage_count INT := 0;
  v_total_uploads BIGINT := 0;
  v_published_uploads BIGINT := 0;
  v_failed_uploads BIGINT := 0;
  v_missing_seq_uploads BIGINT := 0;
  v_indexed_batches BIGINT := 0;
  v_unindexed_batches TEXT[] := ARRAY[]::TEXT[];
  v_removed_batches TEXT[] := ARRAY[]::TEXT[];
  v_has_drift BOOLEAN := false;
BEGIN
  v_storage_audit := public.get_corpus_storage_audit();
  v_storage_count := COALESCE((v_storage_audit->>'storage_objects_count')::INT, 0);
  v_total_uploads := COALESCE((v_storage_audit->>'db_total_uploads')::BIGINT, 0);
  v_published_uploads := COALESCE((v_storage_audit->>'db_published_uploads')::BIGINT, 0);
  v_failed_uploads := COALESCE((v_storage_audit->>'db_failed_uploads')::BIGINT, 0);
  v_missing_seq_uploads := COALESCE((v_storage_audit->>'db_missing_seq_uploads')::BIGINT, 0);
  v_indexed_batches := COALESCE((v_storage_audit->>'indexed_archives_count')::BIGINT, 0);
  v_missing_from_storage := COALESCE(v_storage_audit->'missing_from_storage', '[]'::jsonb);
  v_orphaned_storage := COALESCE(v_storage_audit->'orphaned_storage_objects', '[]'::jsonb);

  SELECT COALESCE(ARRAY(
    SELECT u.batch_id::TEXT
    FROM public.corpus_uploads u
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND NOT EXISTS (
        SELECT 1
        FROM public.corpus_index_batches b
        WHERE b.indexed_active = true
          AND (
            b.batch_id = u.batch_id::TEXT
            OR (u.corpus_seq IS NOT NULL AND b.published_corpus_seq = u.corpus_seq)
            OR (u.sha256 IS NOT NULL AND (b.source_sha256 = u.sha256 OR b.candidate_sha256 = u.sha256))
          )
      )
    ORDER BY u.created_at ASC
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_unindexed_batches;

  SELECT COALESCE(ARRAY(
    SELECT b.batch_id
    FROM public.corpus_index_batches b
    WHERE b.indexed_active = true
      AND NOT EXISTS (
        SELECT 1
        FROM public.corpus_uploads u
        WHERE u.is_trashed = false
          AND u.status <> 'failed'
          AND (
            (b.published_corpus_seq IS NOT NULL AND u.corpus_seq = b.published_corpus_seq)
            OR (b.published_corpus_seq IS NULL AND u.batch_id::TEXT = b.batch_id)
          )
      )
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_removed_batches;

  v_has_drift := (
    jsonb_array_length(v_missing_from_storage) > 0
    OR COALESCE(array_length(v_unindexed_batches, 1), 0) > 0
    OR COALESCE(array_length(v_removed_batches, 1), 0) > 0
    OR v_missing_seq_uploads > 0
  );

  UPDATE public.corpus_reconciliation_state
  SET
    storage_objects_count = v_storage_count,
    indexed_archives_count = v_indexed_batches,
    missing_archives = v_missing_from_storage,
    index_status = CASE
      WHEN jsonb_array_length(v_missing_from_storage) > 0 THEN 'partial'
      WHEN v_has_drift THEN 'stale'
      ELSE 'ready'
    END,
    unindexed_archives = CASE WHEN v_has_drift THEN to_jsonb(v_unindexed_batches) ELSE unindexed_archives END,
    removed_archives = CASE WHEN v_has_drift THEN to_jsonb(v_removed_batches) ELSE removed_archives END,
    audit_summary = jsonb_build_object(
      'storage_objects_count', v_storage_count,
      'db_total_uploads', v_total_uploads,
      'db_published_uploads', v_published_uploads,
      'db_failed_uploads', v_failed_uploads,
      'db_missing_seq_uploads', v_missing_seq_uploads,
      'indexed_archives_count', v_indexed_batches,
      'missing_from_storage_count', jsonb_array_length(v_missing_from_storage),
      'orphaned_storage_objects_count', jsonb_array_length(v_orphaned_storage),
      'orphaned_storage_objects', (
        SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
        FROM (SELECT elem FROM jsonb_array_elements(v_orphaned_storage) AS elem LIMIT 100) sub
      )
    )
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'has_drift', v_has_drift,
    'storage_objects_count', v_storage_count,
    'db_published_uploads', v_published_uploads,
    'indexed_archives_count', v_indexed_batches
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_corpus_storage_and_index_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_corpus_storage_and_index_audit() TO service_role;


-- ============================================================================
-- 10. Profile Display Name & Avatar Storage Support
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

CREATE OR REPLACE FUNCTION public.touch_profiles_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_profiles_updated_at();

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'profile-avatars',
  'profile-avatars',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
SET
  public = true,
  file_size_limit = 2097152,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users read own avatar objects or admins read all'
  ) THEN
    CREATE POLICY "Users read own avatar objects or admins read all"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'profile-avatars'
        AND (
          lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
          OR (select private.is_current_user_admin())
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users upload own avatar objects'
  ) THEN
    CREATE POLICY "Users upload own avatar objects"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'profile-avatars'
        AND lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
        AND name !~ '(^|/)\.\.(/|$)'
        AND name ~* '\.(jpe?g|png|webp|gif)$'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users update own avatar objects'
  ) THEN
    CREATE POLICY "Users update own avatar objects"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'profile-avatars'
        AND lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
      )
      WITH CHECK (
        bucket_id = 'profile-avatars'
        AND lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
        AND name !~ '(^|/)\.\.(/|$)'
        AND name ~* '\.(jpe?g|png|webp|gif)$'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users delete own avatar objects or admins delete any'
  ) THEN
    CREATE POLICY "Users delete own avatar objects or admins delete any"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'profile-avatars'
        AND (
          lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
          OR (select private.is_current_user_admin())
        )
      );
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;
END $$;


-- ============================================================================
-- 11. Five Canonical Departments & CEO vs. Assigned-Department Access
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT 'operations',
  ADD COLUMN IF NOT EXISTS position_title TEXT NOT NULL DEFAULT 'Contributor',
  ADD COLUMN IF NOT EXISTS is_ceo BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reports_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_department_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_department_check
      CHECK (department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_department_role
  ON public.profiles (department, role);

CREATE INDEX IF NOT EXISTS idx_profiles_is_ceo
  ON public.profiles (id)
  WHERE is_ceo = true;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    avatar_url,
    role,
    department,
    position_title,
    is_ceo
  )
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1)),
    NULLIF(trim(NEW.raw_user_meta_data->>'avatar_url'), ''),
    'contributor',
    'operations',
    'Contributor',
    false
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    avatar_url = COALESCE(NULLIF(trim(public.profiles.avatar_url), ''), NULLIF(trim(EXCLUDED.avatar_url), '')),
    role = public.profiles.role,
    department = public.profiles.department,
    position_title = public.profiles.position_title,
    is_ceo = public.profiles.is_ceo,
    updated_at = now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;

CREATE OR REPLACE FUNCTION private.is_current_user_ceo()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (select auth.uid())
      AND (
        is_ceo = true
        OR lower(trim(position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman')
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.current_user_department()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT department
      FROM public.profiles
      WHERE id = (select auth.uid())
    ),
    'operations'
  );
$$;

CREATE OR REPLACE FUNCTION private.current_user_position_title()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT position_title
      FROM public.profiles
      WHERE id = (select auth.uid())
    ),
    'Contributor'
  );
$$;

CREATE OR REPLACE FUNCTION private.current_user_is_ceo()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT is_ceo
      FROM public.profiles
      WHERE id = (select auth.uid())
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION private.current_user_reports_to()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT reports_to
  FROM public.profiles
  WHERE id = (select auth.uid());
$$;

CREATE OR REPLACE FUNCTION private.target_profile_is_ceo(target_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT is_ceo
      FROM public.profiles
      WHERE id = target_id
    ),
    false
  );
$$;

REVOKE ALL ON FUNCTION private.is_current_user_ceo() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_user_department() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_user_position_title() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_user_is_ceo() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_user_reports_to() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.target_profile_is_ceo(UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.is_current_user_ceo() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_user_department() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_user_position_title() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_user_is_ceo() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_user_reports_to() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.target_profile_is_ceo(UUID) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users update own non-role profile or admins update any" ON public.profiles;
CREATE POLICY "Users update own non-role profile or admins update any"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (
    (select auth.uid()) = id
    OR (select private.is_current_user_ceo())
    OR (select private.is_current_user_admin())
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND is_ceo = (select private.target_profile_is_ceo(id))
    )
    OR (
      (select auth.uid()) = id
      AND role = (select private.current_user_profile_role())
      AND department = (select private.current_user_department())
      AND position_title = (select private.current_user_position_title())
      AND is_ceo = (select private.current_user_is_ceo())
      AND reports_to IS NOT DISTINCT FROM (select private.current_user_reports_to())
    )
  );

CREATE TABLE IF NOT EXISTS public.departments (
  id TEXT PRIMARY KEY CHECK (
    id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  lead_title TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.departments (id, name, description, lead_title, sort_order)
VALUES
  ('operations', 'Operations', 'Delivery execution, corpus training workflows, and operational cadence.', 'Chief Operational Officer', 1),
  ('marketing', 'Marketing', 'Campaign planning, audience growth, and acquisition experiments.', 'Head of Marketing', 2),
  ('human_resources', 'Human Resources', 'Hiring pipelines, onboarding playbooks, and contributor readiness.', 'Head of People & HR', 3),
  ('finance', 'Finance', 'Operating budgets, vendor approvals, and contributor payouts.', 'Head of Finance', 4),
  ('public_relations', 'Public Relations', 'Press announcements, brand partnerships, and external communications.', 'Head of Public Relations', 5)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  lead_title = EXCLUDED.lead_title,
  sort_order = EXCLUDED.sort_order;

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.departments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.departments TO authenticated;
GRANT ALL ON TABLE public.departments TO service_role;

DROP POLICY IF EXISTS "CEO reads all departments or member reads assigned department" ON public.departments;
CREATE POLICY "CEO reads all departments or member reads assigned department"
  ON public.departments
  FOR SELECT
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR id = (select private.current_user_department())
  );

CREATE TABLE IF NOT EXISTS public.department_resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id TEXT NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('analytics', 'projects', 'applicants', 'playbook', 'blockers')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  owner_name TEXT,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_department_resources_dept_type
  ON public.department_resources (department_id, resource_type, created_at DESC);

ALTER TABLE public.department_resources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.department_resources FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.department_resources TO authenticated;
GRANT ALL ON TABLE public.department_resources TO service_role;

DROP POLICY IF EXISTS "CEO reads all department resources or scoped member reads assigned" ON public.department_resources;
CREATE POLICY "CEO reads all department resources or scoped member reads assigned"
  ON public.department_resources
  FOR SELECT
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      department_id = (select private.current_user_department())
      AND (
        resource_type <> 'applicants'
        OR (select private.is_current_user_admin())
      )
    )
  );

DROP POLICY IF EXISTS "CEO or department admins manage department resources" ON public.department_resources;
CREATE POLICY "CEO or department admins manage department resources"
  ON public.department_resources
  FOR ALL
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

CREATE OR REPLACE FUNCTION public.get_department_members(target_department TEXT DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  full_name TEXT,
  email TEXT,
  avatar_url TEXT,
  role TEXT,
  department TEXT,
  position_title TEXT,
  is_ceo BOOLEAN,
  reports_to UUID,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (select auth.uid());
  v_is_ceo BOOLEAN := (select private.is_current_user_ceo());
  v_is_admin BOOLEAN := (select private.is_current_user_admin());
  v_assigned_dept TEXT := (select private.current_user_department());
  v_effective_dept TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_is_ceo THEN
    v_effective_dept := COALESCE(NULLIF(lower(trim(target_department)), ''), v_assigned_dept);
  ELSE
    v_effective_dept := v_assigned_dept;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.full_name,
    CASE WHEN v_is_ceo OR v_is_admin OR p.id = v_uid THEN p.email ELSE NULL END AS email,
    p.avatar_url,
    p.role,
    p.department,
    p.position_title,
    p.is_ceo,
    p.reports_to,
    p.created_at
  FROM public.profiles p
  WHERE p.department = v_effective_dept
  ORDER BY p.is_ceo DESC, (p.role = 'admin') DESC, p.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_department_members(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_department_members(TEXT) TO authenticated, service_role;


-- ============================================================================
-- 12. Department Analytics Support & Executive Playbook PDF Storage
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.department_playbooks (
  department_id TEXT PRIMARY KEY REFERENCES public.departments(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.department_playbooks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.department_playbooks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.department_playbooks TO authenticated;
GRANT ALL ON TABLE public.department_playbooks TO service_role;

DROP POLICY IF EXISTS "CEO reads all playbooks or member reads assigned department" ON public.department_playbooks;
CREATE POLICY "CEO reads all playbooks or member reads assigned department"
  ON public.department_playbooks
  FOR SELECT
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR department_id = (select private.current_user_department())
  );

DROP POLICY IF EXISTS "CEO or department admins manage playbooks" ON public.department_playbooks;
CREATE POLICY "CEO or department admins manage playbooks"
  ON public.department_playbooks
  FOR ALL
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'department-playbooks',
  'department-playbooks',
  false,
  26214400,
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = ARRAY['application/pdf'];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'CEO reads all playbook PDFs or member reads assigned department'
  ) THEN
    CREATE POLICY "CEO reads all playbook PDFs or member reads assigned department"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'department-playbooks'
        AND (
          (select private.is_current_user_ceo())
          OR lower((storage.foldername(name))[1]) = lower((select private.current_user_department()))
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'CEO or department admins upload playbook PDFs'
  ) THEN
    CREATE POLICY "CEO or department admins upload playbook PDFs"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'department-playbooks'
        AND name !~ '(^|/)\.\.(/|$)'
        AND name ~* '\.pdf$'
        AND (
          (select private.is_current_user_ceo())
          OR (
            (select private.is_current_user_admin())
            AND lower((storage.foldername(name))[1]) = lower((select private.current_user_department()))
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'CEO or department admins update playbook PDFs'
  ) THEN
    CREATE POLICY "CEO or department admins update playbook PDFs"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'department-playbooks'
        AND (
          (select private.is_current_user_ceo())
          OR (
            (select private.is_current_user_admin())
            AND lower((storage.foldername(name))[1]) = lower((select private.current_user_department()))
          )
        )
      )
      WITH CHECK (
        bucket_id = 'department-playbooks'
        AND name !~ '(^|/)\.\.(/|$)'
        AND name ~* '\.pdf$'
        AND (
          (select private.is_current_user_ceo())
          OR (
            (select private.is_current_user_admin())
            AND lower((storage.foldername(name))[1]) = lower((select private.current_user_department()))
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'CEO or department admins delete playbook PDFs'
  ) THEN
    CREATE POLICY "CEO or department admins delete playbook PDFs"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'department-playbooks'
        AND (
          (select private.is_current_user_ceo())
          OR (
            (select private.is_current_user_admin())
            AND lower((storage.foldername(name))[1]) = lower((select private.current_user_department()))
          )
        )
      );
  END IF;
END $$;


-- ============================================================================
-- 13. Live Workspace Bug Reports & Feature Requests (Realtime)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workspace_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('bug_report', 'feature_request')),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 3 AND 160),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'in_review', 'planned', 'in_progress', 'resolved', 'closed')
  ),
  admin_note TEXT,
  department_id TEXT NOT NULL DEFAULT 'operations' CHECK (
    department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  submitted_by UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  submitter_name TEXT NOT NULL DEFAULT 'Member',
  submitter_role_title TEXT NOT NULL DEFAULT 'Contributor',
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workspace_feedback_kind_created
  ON public.workspace_feedback (kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_feedback_submitted_by
  ON public.workspace_feedback (submitted_by, created_at DESC);

CREATE OR REPLACE FUNCTION public.touch_workspace_feedback_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_workspace_feedback_updated_at
  BEFORE UPDATE ON public.workspace_feedback
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_workspace_feedback_updated_at();

ALTER TABLE public.workspace_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_feedback FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_feedback TO authenticated;
GRANT ALL ON TABLE public.workspace_feedback TO service_role;

DROP POLICY IF EXISTS "Authenticated workspace users read feedback" ON public.workspace_feedback;
CREATE POLICY "Authenticated workspace users read feedback"
  ON public.workspace_feedback
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "Users insert own open feedback" ON public.workspace_feedback;
CREATE POLICY "Users insert own open feedback"
  ON public.workspace_feedback
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = submitted_by
    AND status = 'open'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS "CEO or admins triage feedback" ON public.workspace_feedback;
CREATE POLICY "CEO or admins triage feedback"
  ON public.workspace_feedback
  FOR UPDATE
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (select private.is_current_user_admin())
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Submitters delete own open feedback or CEO/admins delete any" ON public.workspace_feedback;
CREATE POLICY "Submitters delete own open feedback or CEO/admins delete any"
  ON public.workspace_feedback
  FOR DELETE
  TO authenticated
  USING (
    (
      (select auth.uid()) = submitted_by
      AND status = 'open'
    )
    OR (select private.is_current_user_ceo())
    OR (select private.is_current_user_admin())
  );

ALTER TABLE public.workspace_feedback REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'workspace_feedback'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.workspace_feedback;
  END IF;
END $$;


-- ============================================================================
-- 14. Account Profile Phone & Department Shift Requests
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone TEXT;

CREATE TABLE IF NOT EXISTS public.department_shift_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  requester_name TEXT NOT NULL DEFAULT 'Member',
  from_department TEXT NOT NULL CHECK (
    from_department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  to_department TEXT NOT NULL CHECK (
    to_department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
    AND to_department <> from_department
  ),
  reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 2000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'approved', 'declined', 'cancelled')
  ),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_department_shift_requests_requester
  ON public.department_shift_requests (requester_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.touch_department_shift_requests_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_department_shift_requests_updated_at
  BEFORE UPDATE ON public.department_shift_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_department_shift_requests_updated_at();

ALTER TABLE public.department_shift_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.department_shift_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.department_shift_requests TO authenticated;
GRANT ALL ON TABLE public.department_shift_requests TO service_role;

DROP POLICY IF EXISTS "Users read own shift requests or CEO/admins read all" ON public.department_shift_requests;
CREATE POLICY "Users read own shift requests or CEO/admins read all"
  ON public.department_shift_requests
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = requester_id
    OR (select private.is_current_user_ceo())
    OR (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Users submit own pending shift request" ON public.department_shift_requests;
CREATE POLICY "Users submit own pending shift request"
  ON public.department_shift_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = requester_id
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS "CEO reviews shift requests or requester cancels pending" ON public.department_shift_requests;
CREATE POLICY "CEO reviews shift requests or requester cancels pending"
  ON public.department_shift_requests
  FOR UPDATE
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      (select auth.uid()) = requester_id
      AND status = 'pending'
    )
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select auth.uid()) = requester_id
      AND status = 'cancelled'
      AND reviewed_by IS NULL
      AND reviewed_at IS NULL
    )
  );

-- ============================================================================
-- 15. Interim CEO Role Recognition & Full Control RLS
-- ============================================================================

UPDATE public.profiles
SET
  role = 'admin',
  department = 'operations',
  position_title = 'Interim CEO',
  is_ceo = true,
  updated_at = now()
WHERE lower(trim(email)) = 'iammahmudhasanofficial@gmail.com'
   OR id = '417bebd0-cdbd-4ef5-8ee5-3160ffdc5f12'::uuid;

-- ============================================================================
-- 16. Work Workspace: Tasks, Attendance Check-Ins, Leave Requests & Attachments
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.work_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submitted_by UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  submitter_name TEXT NOT NULL DEFAULT 'Member',
  department_id TEXT NOT NULL DEFAULT 'operations' CHECK (
    department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  notes TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 5000),
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (
    status IN ('submitted', 'in_review', 'accepted', 'needs_revision')
  ),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_work_tasks_submitted_by_created
  ON public.work_tasks (submitted_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_work_tasks_dept_created
  ON public.work_tasks (department_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.touch_work_tasks_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_work_tasks_updated_at
  BEFORE UPDATE ON public.work_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_work_tasks_updated_at();

ALTER TABLE public.work_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.work_tasks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.work_tasks TO authenticated;
GRANT ALL ON TABLE public.work_tasks TO service_role;

DROP POLICY IF EXISTS "Users read own work tasks or CEO/dept admins read scoped" ON public.work_tasks;
CREATE POLICY "Users read own work tasks or CEO/dept admins read scoped"
  ON public.work_tasks
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = submitted_by
    OR (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

DROP POLICY IF EXISTS "Users submit own work tasks" ON public.work_tasks;
CREATE POLICY "Users submit own work tasks"
  ON public.work_tasks
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = submitted_by
    AND status = 'submitted'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS "CEO or dept admins review work tasks" ON public.work_tasks;
CREATE POLICY "CEO or dept admins review work tasks"
  ON public.work_tasks
  FOR UPDATE
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

DROP POLICY IF EXISTS "Submitters delete own unreviewed tasks or CEO deletes any" ON public.work_tasks;
CREATE POLICY "Submitters delete own unreviewed tasks or CEO deletes any"
  ON public.work_tasks
  FOR DELETE
  TO authenticated
  USING (
    (
      (select auth.uid()) = submitted_by
      AND status = 'submitted'
    )
    OR (select private.is_current_user_ceo())
  );

CREATE TABLE IF NOT EXISTS public.work_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL DEFAULT 'Member',
  department_id TEXT NOT NULL DEFAULT 'operations' CHECK (
    department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  attendance_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'remote', 'half_day')),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  marked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_work_attendance_user_date
  ON public.work_attendance (user_id, attendance_date DESC);

ALTER TABLE public.work_attendance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.work_attendance FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.work_attendance TO authenticated;
GRANT ALL ON TABLE public.work_attendance TO service_role;

DROP POLICY IF EXISTS "Users read own attendance or CEO/dept admins read scoped" ON public.work_attendance;
CREATE POLICY "Users read own attendance or CEO/dept admins read scoped"
  ON public.work_attendance
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

DROP POLICY IF EXISTS "Users mark own attendance" ON public.work_attendance;
CREATE POLICY "Users mark own attendance"
  ON public.work_attendance
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users update own attendance or CEO updates" ON public.work_attendance;
CREATE POLICY "Users update own attendance or CEO updates"
  ON public.work_attendance
  FOR UPDATE
  TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR (select private.is_current_user_ceo())
  )
  WITH CHECK (
    (select auth.uid()) = user_id
    OR (select private.is_current_user_ceo())
  );

CREATE TABLE IF NOT EXISTS public.work_leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  requester_name TEXT NOT NULL DEFAULT 'Member',
  department_id TEXT NOT NULL DEFAULT 'operations' CHECK (
    department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  leave_type TEXT NOT NULL DEFAULT 'casual' CHECK (leave_type IN ('casual', 'sick', 'annual', 'unpaid')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date >= start_date),
  reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 2000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'cancelled')),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_work_leave_requests_requester_created
  ON public.work_leave_requests (requester_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.touch_work_leave_requests_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_work_leave_requests_updated_at
  BEFORE UPDATE ON public.work_leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_work_leave_requests_updated_at();

ALTER TABLE public.work_leave_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.work_leave_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.work_leave_requests TO authenticated;
GRANT ALL ON TABLE public.work_leave_requests TO service_role;

DROP POLICY IF EXISTS "Users read own leave requests or CEO/dept admins read scoped" ON public.work_leave_requests;
CREATE POLICY "Users read own leave requests or CEO/dept admins read scoped"
  ON public.work_leave_requests
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = requester_id
    OR (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

DROP POLICY IF EXISTS "Users submit own pending leave request" ON public.work_leave_requests;
CREATE POLICY "Users submit own pending leave request"
  ON public.work_leave_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = requester_id
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS "CEO/dept admins review leave requests or requester cancels" ON public.work_leave_requests;
CREATE POLICY "CEO/dept admins review leave requests or requester cancels"
  ON public.work_leave_requests
  FOR UPDATE
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
    OR (
      (select auth.uid()) = requester_id
      AND status = 'pending'
    )
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
    OR (
      (select auth.uid()) = requester_id
      AND status = 'cancelled'
      AND reviewed_by IS NULL
      AND reviewed_at IS NULL
    )
  );

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES (
  'work-attachments',
  'work-attachments',
  false,
  15728640
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 15728640;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users read own work attachments or CEO/admins read all'
  ) THEN
    CREATE POLICY "Users read own work attachments or CEO/admins read all"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'work-attachments'
        AND (
          lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
          OR (select private.is_current_user_ceo())
          OR (select private.is_current_user_admin())
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users upload own work attachments'
  ) THEN
    CREATE POLICY "Users upload own work attachments"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'work-attachments'
        AND name !~ '(^|/)\.\.(/|$)'
        AND lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users delete own work attachments or CEO deletes any'
  ) THEN
    CREATE POLICY "Users delete own work attachments or CEO deletes any"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'work-attachments'
        AND (
          lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
          OR (select private.is_current_user_ceo())
        )
      );
  END IF;
END $$;

DO $$
DECLARE
  t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['work_tasks', 'work_attendance', 'work_leave_requests'] LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;

-- ============================================================================
-- 17. Hierarchical Unit Chat (Realtime Threads, Replies, Bumps & Seen State)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.unit_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_key TEXT NOT NULL CHECK (char_length(trim(unit_key)) BETWEEN 3 AND 160),
  unit_title TEXT NOT NULL DEFAULT '',
  sender_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL DEFAULT 'Member',
  sender_avatar_url TEXT,
  sender_role_title TEXT NOT NULL DEFAULT 'Contributor',
  body TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 4000),
  reply_to_id UUID REFERENCES public.unit_chat_messages(id) ON DELETE SET NULL,
  reply_preview TEXT,
  bump_count INTEGER NOT NULL DEFAULT 0 CHECK (bump_count >= 0),
  bumped_by UUID[] NOT NULL DEFAULT '{}'::uuid[],
  seen_by UUID[] NOT NULL DEFAULT '{}'::uuid[],
  bumped_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_unit_chat_messages_unit_created
  ON public.unit_chat_messages (unit_key, created_at ASC);

CREATE OR REPLACE FUNCTION public.touch_unit_chat_messages_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_unit_chat_messages_updated_at
  BEFORE UPDATE ON public.unit_chat_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_unit_chat_messages_updated_at();

ALTER TABLE public.unit_chat_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.unit_chat_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.unit_chat_messages TO authenticated;
GRANT ALL ON TABLE public.unit_chat_messages TO service_role;

DROP POLICY IF EXISTS "Authorized unit members read unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Authorized unit members read unit chat messages"
  ON public.unit_chat_messages
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) IS NOT NULL
    AND (
      unit_key NOT IN ('unit:chairman_wasif', 'unit:chairman_asif')
      OR (select private.is_current_user_ceo())
      OR (select private.is_current_user_admin())
    )
  );

DROP POLICY IF EXISTS "Authorized unit members send unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Authorized unit members send unit chat messages"
  ON public.unit_chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = sender_id
    AND (
      unit_key NOT IN ('unit:chairman_wasif', 'unit:chairman_asif')
      OR (select private.is_current_user_ceo())
      OR (select private.is_current_user_admin())
    )
  );

DROP POLICY IF EXISTS "Senders or CEO delete unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Senders or CEO delete unit chat messages"
  ON public.unit_chat_messages
  FOR DELETE
  TO authenticated
  USING (
    (select auth.uid()) = sender_id
    OR (select private.is_current_user_ceo())
  );

CREATE OR REPLACE FUNCTION public.bump_unit_chat_message(target_message_id UUID)
RETURNS public.unit_chat_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (select auth.uid());
  v_row public.unit_chat_messages;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT *
  INTO v_row
  FROM public.unit_chat_messages
  WHERE id = target_message_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  IF v_row.unit_key IN ('unit:chairman_wasif', 'unit:chairman_asif')
     AND NOT (select private.is_current_user_ceo())
     AND NOT (select private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Not authorized for executive unit';
  END IF;

  UPDATE public.unit_chat_messages
  SET
    bump_count = bump_count + 1,
    bumped_by = CASE
      WHEN v_uid = ANY(bumped_by) THEN bumped_by
      ELSE array_append(bumped_by, v_uid)
    END,
    bumped_at = now()
  WHERE id = target_message_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_unit_chat_seen(target_unit_key TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (select auth.uid());
  v_updated INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;

  IF target_unit_key IN ('unit:chairman_wasif', 'unit:chairman_asif')
     AND NOT (select private.is_current_user_ceo())
     AND NOT (select private.is_current_user_admin()) THEN
    RETURN 0;
  END IF;

  UPDATE public.unit_chat_messages
  SET seen_by = array_append(seen_by, v_uid)
  WHERE unit_key = target_unit_key
    AND sender_id <> v_uid
    AND NOT (v_uid = ANY(seen_by));

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.bump_unit_chat_message(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_unit_chat_seen(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bump_unit_chat_message(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_unit_chat_seen(TEXT) TO authenticated, service_role;

ALTER TABLE public.unit_chat_messages REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'unit_chat_messages'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.unit_chat_messages;
  END IF;
END $$;

-- ============================================================================
-- 19. Live Corpus Generation Leaderboard (Visible to All Authenticated Users)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.corpus_leaderboard_stats (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT 'Contributor',
  avatar_url TEXT,
  position_title TEXT NOT NULL DEFAULT 'Contributor',
  active_count BIGINT NOT NULL DEFAULT 0 CHECK (active_count >= 0),
  training_count BIGINT NOT NULL DEFAULT 0 CHECK (training_count >= 0),
  completed_count BIGINT NOT NULL DEFAULT 0 CHECK (completed_count >= 0),
  qc_passed_count BIGINT NOT NULL DEFAULT 0 CHECK (qc_passed_count >= 0),
  total_size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (total_size_bytes >= 0),
  last_upload_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_corpus_leaderboard_active_rank
  ON public.corpus_leaderboard_stats (active_count DESC, completed_count DESC, total_size_bytes DESC)
  WHERE active_count > 0;

ALTER TABLE public.corpus_leaderboard_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.corpus_leaderboard_stats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.corpus_leaderboard_stats TO authenticated;
GRANT ALL ON TABLE public.corpus_leaderboard_stats TO service_role;

-- Both Admins and Contributors can view live leaderboard stats (no email/PII stored here)
DROP POLICY IF EXISTS "Authenticated users read live corpus leaderboard" ON public.corpus_leaderboard_stats;
CREATE POLICY "Authenticated users read live corpus leaderboard"
  ON public.corpus_leaderboard_stats
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) IS NOT NULL);

CREATE OR REPLACE FUNCTION public.recompute_corpus_leaderboard_for_users(target_user_ids UUID[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
BEGIN
  IF target_user_ids IS NULL OR array_length(target_user_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  FOREACH v_uid IN ARRAY target_user_ids LOOP
    IF v_uid IS NULL THEN
      CONTINUE;
    END IF;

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
      COALESCE(NULLIF(trim(p.position_title), ''), CASE WHEN lower(trim(COALESCE(p.role, ''))) = 'admin' THEN 'Admin' ELSE 'Contributor' END),
      COALESCE(s.active_count, 0),
      COALESCE(s.training_count, 0),
      COALESCE(s.completed_count, 0),
      COALESCE(s.qc_passed_count, 0),
      COALESCE(s.total_size_bytes, 0),
      s.last_upload_at,
      now()
    FROM public.profiles p
    LEFT JOIN LATERAL (
      SELECT
        COUNT(*) FILTER (WHERE NOT u.is_trashed AND u.status <> 'failed')::BIGINT AS active_count,
        COUNT(*) FILTER (WHERE NOT u.is_trashed AND u.training_status = 'in_training')::BIGINT AS training_count,
        COUNT(*) FILTER (WHERE NOT u.is_trashed AND (u.training_status = 'completed' OR u.status = 'completed'))::BIGINT AS completed_count,
        COUNT(*) FILTER (WHERE NOT u.is_trashed AND u.quality_status = 'quality_passed')::BIGINT AS qc_passed_count,
        COALESCE(SUM(u.file_size_bytes) FILTER (WHERE NOT u.is_trashed AND u.status <> 'failed'), 0)::BIGINT AS total_size_bytes,
        MAX(u.created_at) FILTER (WHERE NOT u.is_trashed AND u.status <> 'failed') AS last_upload_at
      FROM public.corpus_uploads u
      WHERE u.uploaded_by = p.id
    ) s ON true
    WHERE p.id = v_uid
    ON CONFLICT (user_id) DO UPDATE
    SET
      display_name = EXCLUDED.display_name,
      avatar_url = EXCLUDED.avatar_url,
      position_title = EXCLUDED.position_title,
      active_count = EXCLUDED.active_count,
      training_count = EXCLUDED.training_count,
      completed_count = EXCLUDED.completed_count,
      qc_passed_count = EXCLUDED.qc_passed_count,
      total_size_bytes = EXCLUDED.total_size_bytes,
      last_upload_at = EXCLUDED.last_upload_at,
      updated_at = now();
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.trigger_sync_leaderboard_on_uploads_ins()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ids UUID[];
BEGIN
  SELECT array_agg(DISTINCT uploaded_by) INTO v_ids FROM new_rows WHERE uploaded_by IS NOT NULL;
  PERFORM public.recompute_corpus_leaderboard_for_users(v_ids);
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.trigger_sync_leaderboard_on_uploads_del()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ids UUID[];
BEGIN
  SELECT array_agg(DISTINCT uploaded_by) INTO v_ids FROM old_rows WHERE uploaded_by IS NOT NULL;
  PERFORM public.recompute_corpus_leaderboard_for_users(v_ids);
  RETURN NULL;
END;
$$;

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
    SELECT uploaded_by AS uid FROM new_rows WHERE uploaded_by IS NOT NULL
    UNION
    SELECT uploaded_by AS uid FROM old_rows WHERE uploaded_by IS NOT NULL
  ) u;
  PERFORM public.recompute_corpus_leaderboard_for_users(v_ids);
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.trigger_sync_leaderboard_on_profile_upd()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.corpus_leaderboard_stats
  SET
    display_name = COALESCE(NULLIF(trim(NEW.full_name), ''), split_part(COALESCE(NEW.email, ''), '@', 1), 'Contributor'),
    avatar_url = NEW.avatar_url,
    position_title = COALESCE(NULLIF(trim(NEW.position_title), ''), CASE WHEN lower(trim(COALESCE(NEW.role, ''))) = 'admin' THEN 'Admin' ELSE 'Contributor' END),
    updated_at = now()
  WHERE user_id = NEW.id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.recompute_corpus_leaderboard_for_users(UUID[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trigger_sync_leaderboard_on_uploads_ins() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trigger_sync_leaderboard_on_uploads_del() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trigger_sync_leaderboard_on_uploads_upd() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trigger_sync_leaderboard_on_profile_upd() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_corpus_uploads_leaderboard_ins ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_leaderboard_ins
  AFTER INSERT ON public.corpus_uploads
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trigger_sync_leaderboard_on_uploads_ins();

DROP TRIGGER IF EXISTS trg_corpus_uploads_leaderboard_del ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_leaderboard_del
  AFTER DELETE ON public.corpus_uploads
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trigger_sync_leaderboard_on_uploads_del();

DROP TRIGGER IF EXISTS trg_corpus_uploads_leaderboard_upd ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_leaderboard_upd
  AFTER UPDATE ON public.corpus_uploads
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trigger_sync_leaderboard_on_uploads_upd();

DROP TRIGGER IF EXISTS trg_profiles_sync_leaderboard ON public.profiles;
CREATE TRIGGER trg_profiles_sync_leaderboard
  AFTER UPDATE OF full_name, avatar_url, position_title, role ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trigger_sync_leaderboard_on_profile_upd();

-- Publicly readable (authenticated-only) RPC helper returning ranked live entries + totals
CREATE OR REPLACE FUNCTION public.get_corpus_leaderboard()
RETURNS TABLE (
  user_id UUID,
  display_name TEXT,
  avatar_url TEXT,
  position_title TEXT,
  active_count BIGINT,
  training_count BIGINT,
  completed_count BIGINT,
  qc_passed_count BIGINT,
  total_size_bytes BIGINT,
  last_upload_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    l.user_id,
    l.display_name,
    l.avatar_url,
    l.position_title,
    l.active_count,
    l.training_count,
    l.completed_count,
    l.qc_passed_count,
    l.total_size_bytes,
    l.last_upload_at,
    l.updated_at
  FROM public.corpus_leaderboard_stats l
  WHERE (select auth.uid()) IS NOT NULL
    AND l.active_count > 0
  ORDER BY l.active_count DESC, l.completed_count DESC, l.total_size_bytes DESC, l.display_name ASC;
$$;

REVOKE ALL ON FUNCTION public.get_corpus_leaderboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_corpus_leaderboard() TO authenticated, service_role;

ALTER TABLE public.corpus_leaderboard_stats REPLICA IDENTITY DEFAULT;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'corpus_leaderboard_stats'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.corpus_leaderboard_stats;
  END IF;
END $$;

-- ============================================================================
-- 20. Fast O(1) Leaderboard Triggers, Atomic Content Dedupe & Preflight RPC
-- ============================================================================

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS content_sha256 TEXT;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_content_sha256
  ON public.corpus_uploads (content_sha256)
  WHERE content_sha256 IS NOT NULL AND status <> 'failed' AND is_trashed = false;

CREATE INDEX IF NOT EXISTS idx_corpus_index_batches_candidate_sha256
  ON public.corpus_index_batches (candidate_sha256)
  WHERE indexed_active = true;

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

-- ============================================================================
-- 22. Drop Redundant Unused Indexes, Remove Temp-Table Catalog Locks, &
--     Apply Explicit Batch Function Timeouts
-- ============================================================================

DROP INDEX IF EXISTS public.idx_corpus_uploads_active_tab_status_created_at;
DROP INDEX IF EXISTS public.idx_corpus_uploads_sha256_prefix;
DROP INDEX IF EXISTS public.idx_corpus_uploads_dataset_active_sort;
DROP INDEX IF EXISTS public.idx_corpus_uploads_quality_notes_trgm;
DROP INDEX IF EXISTS public.idx_corpus_uploads_qc_tab_uploader_sort;
DROP INDEX IF EXISTS public.idx_corpus_uploads_training_tab_uploader_sort;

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
SET statement_timeout = '30s'
AS $$
DECLARE
  v_ids TEXT[];
  v_shas TEXT[];
  v_contents TEXT[];
  v_v21_batches TEXT[];
  v_case_raw_json JSONB[];
  v_case_id_json JSONB[];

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

  SELECT
    array_agg(t.elem->>'id' ORDER BY t.ord),
    array_agg(NULLIF(lower(trim(t.elem->>'sha256')), '') ORDER BY t.ord),
    array_agg(NULLIF(lower(trim(t.elem->>'content_sha256')), '') ORDER BY t.ord),
    array_agg(NULLIF(trim(t.elem->>'batch_id'), '') ORDER BY t.ord),
    array_agg(CASE WHEN jsonb_typeof(t.elem->'case_raw_hashes') = 'array' THEN t.elem->'case_raw_hashes' ELSE '[]'::jsonb END ORDER BY t.ord),
    array_agg(CASE WHEN jsonb_typeof(t.elem->'case_ids') = 'array' THEN t.elem->'case_ids' ELSE '[]'::jsonb END ORDER BY t.ord)
  INTO v_ids, v_shas, v_contents, v_v21_batches, v_case_raw_json, v_case_id_json
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
  WHERE t.ord <= 500;

  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_shas) x WHERE x IS NOT NULL) INTO v_all_shas;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_contents) x WHERE x IS NOT NULL) INTO v_all_contents;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_v21_batches) x WHERE x IS NOT NULL) INTO v_all_v21_batches;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_case_raw_json) j, LATERAL jsonb_array_elements_text(j) x WHERE NULLIF(trim(x), '') IS NOT NULL) INTO v_all_case_hashes;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_case_id_json) j, LATERAL jsonb_array_elements_text(j) x WHERE NULLIF(trim(x), '') IS NOT NULL) INTO v_all_case_ids;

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
  WITH parsed AS (
    SELECT
      u.ord,
      u.item_id,
      u.sha256,
      u.content_sha256,
      u.v21_batch_id,
      ARRAY(SELECT jsonb_array_elements_text(u.case_raw_json)) AS case_raw_hashes,
      ARRAY(SELECT jsonb_array_elements_text(u.case_id_json)) AS case_ids
    FROM unnest(v_ids, v_shas, v_contents, v_v21_batches, v_case_raw_json, v_case_id_json)
      WITH ORDINALITY AS u(item_id, sha256, content_sha256, v21_batch_id, case_raw_json, case_id_json, ord)
  )
  SELECT
    i.item_id,
    (m.match_type IS NOT NULL) AS is_duplicate,
    m.match_type,
    m.reason
  FROM parsed i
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
SET statement_timeout = '45s'
AS $$
DECLARE
  v_caller_uid UUID := (SELECT auth.uid());
  v_is_service BOOLEAN :=
    COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin', 'service_role');
  v_base_seq BIGINT := 0;

  v_dup_ids TEXT[] := ARRAY[]::TEXT[];
  v_dup_reasons TEXT[] := ARRAY[]::TEXT[];

  v_seen_shas TEXT[] := ARRAY[]::TEXT[];
  v_seen_contents TEXT[] := ARRAY[]::TEXT[];
  v_seen_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_seen_case_hashes TEXT[] := ARRAY[]::TEXT[];

  v_late_shas TEXT[] := ARRAY[]::TEXT[];
  v_late_contents TEXT[] := ARRAY[]::TEXT[];
  v_late_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_late_case_hashes TEXT[] := ARRAY[]::TEXT[];

  v_out_ids TEXT[] := ARRAY[]::TEXT[];
  v_out_statuses TEXT[] := ARRAY[]::TEXT[];
  v_out_reasons TEXT[] := ARRAY[]::TEXT[];
  v_out_upload_ids UUID[] := ARRAY[]::UUID[];
  v_out_seqs INTEGER[] := ARRAY[]::INTEGER[];
  v_out_paths TEXT[] := ARRAY[]::TEXT[];

  v_ins_idx INT[] := ARRAY[]::INT[];
  v_ins_upload_ids UUID[] := ARRAY[]::UUID[];
  v_ins_batch_uuids UUID[] := ARRAY[]::UUID[];
  v_ins_owners UUID[] := ARRAY[]::UUID[];
  v_ins_filenames TEXT[] := ARRAY[]::TEXT[];
  v_ins_paths TEXT[] := ARRAY[]::TEXT[];
  v_ins_sizes BIGINT[] := ARRAY[]::BIGINT[];
  v_ins_shas TEXT[] := ARRAY[]::TEXT[];
  v_ins_contents TEXT[] := ARRAY[]::TEXT[];
  v_ins_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_ins_case_json JSONB[] := ARRAY[]::JSONB[];
  v_ins_mimes TEXT[] := ARRAY[]::TEXT[];
  v_ins_datasets TEXT[] := ARRAY[]::TEXT[];
  v_ins_models TEXT[] := ARRAY[]::TEXT[];

  v_final_idx INT[] := ARRAY[]::INT[];
  v_final_upload_ids UUID[] := ARRAY[]::UUID[];
  v_final_batch_uuids UUID[] := ARRAY[]::UUID[];
  v_final_owners UUID[] := ARRAY[]::UUID[];
  v_final_filenames TEXT[] := ARRAY[]::TEXT[];
  v_final_paths TEXT[] := ARRAY[]::TEXT[];
  v_final_sizes BIGINT[] := ARRAY[]::BIGINT[];
  v_final_shas TEXT[] := ARRAY[]::TEXT[];
  v_final_contents TEXT[] := ARRAY[]::TEXT[];
  v_final_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_final_case_json JSONB[] := ARRAY[]::JSONB[];
  v_final_mimes TEXT[] := ARRAY[]::TEXT[];
  v_final_datasets TEXT[] := ARRAY[]::TEXT[];
  v_final_models TEXT[] := ARRAY[]::TEXT[];
  v_final_seqs INTEGER[] := ARRAY[]::INTEGER[];

  v_rec RECORD;
  v_pos INT;
  v_dup_pos INT;
  v_next_seq INT := 0;
  v_uid_new UUID;
  v_case_arr TEXT[];
  v_late_reason TEXT;
BEGIN
  IF v_caller_uid IS NULL AND NOT v_is_service THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  -- Step 1 (NO LOCK): Run global preflight duplicate check across uploads + indexed V21 cases
  SELECT
    COALESCE(array_agg(d.item_id), ARRAY[]::TEXT[]),
    COALESCE(array_agg(d.reason), ARRAY[]::TEXT[])
  INTO v_dup_ids, v_dup_reasons
  FROM public.check_corpus_duplicates_batch(
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', t2.elem->>'id',
            'sha256', t2.elem->>'sha256',
            'content_sha256', t2.elem->>'content_sha256',
            'batch_id', t2.elem->>'v21_batch_id',
            'case_raw_hashes', COALESCE(t2.elem->'case_raw_hashes', '[]'::jsonb),
            'case_ids', COALESCE(t2.elem->'case_ids', '[]'::jsonb)
          )
          ORDER BY t2.ord2
        )
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t2(elem, ord2)
        WHERE t2.ord2 <= 100
      ),
      '[]'::JSONB
    )
  ) d
  WHERE d.is_duplicate = true;

  -- Step 2 (NO LOCK): Classify items and deduplicate intra-batch in memory
  FOR v_rec IN
    SELECT
      t.ord::INT AS ord,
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
    ORDER BY t.ord
  LOOP
    v_out_ids := array_append(v_out_ids, v_rec.item_id);
    v_out_paths := array_append(v_out_paths, v_rec.storage_path);
    v_pos := array_length(v_out_ids, 1);

    IF v_rec.owner_uid IS NULL OR v_rec.storage_path IS NULL OR v_rec.batch_uuid IS NULL THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Invalid upload metadata');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF NOT v_is_service AND (
      left(v_rec.storage_path, length(v_rec.owner_uid::TEXT) + 1) <> v_rec.owner_uid::TEXT || '/'
      OR position('..' IN v_rec.storage_path) > 0
    ) THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Forbidden storage path');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.file_size_bytes <= 0 OR v_rec.file_size_bytes > 153600 THEN
      v_out_statuses := array_append(v_out_statuses, 'rejected_size');
      v_out_reasons := array_append(v_out_reasons, 'Exceeds 150 KB limit');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    v_dup_pos := array_position(v_dup_ids, v_rec.item_id);
    IF v_dup_pos IS NOT NULL THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, v_dup_reasons[v_dup_pos]);
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL AND v_rec.sha256 = ANY(v_seen_shas) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate file content (SHA-256)');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.content_sha256 IS NOT NULL AND v_rec.content_sha256 = ANY(v_seen_contents) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate inner archive data (matching ZIP contents)');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.v21_batch_id IS NOT NULL AND v_rec.v21_batch_id = ANY(v_seen_v21_batches) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate batch ID in submission');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF array_length(v_rec.case_raw_hashes, 1) > 0 AND v_rec.case_raw_hashes && v_seen_case_hashes THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate inner corpus case data in batch');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL THEN v_seen_shas := array_append(v_seen_shas, v_rec.sha256); END IF;
    IF v_rec.content_sha256 IS NOT NULL THEN v_seen_contents := array_append(v_seen_contents, v_rec.content_sha256); END IF;
    IF v_rec.v21_batch_id IS NOT NULL THEN v_seen_v21_batches := array_append(v_seen_v21_batches, v_rec.v21_batch_id); END IF;
    IF array_length(v_rec.case_raw_hashes, 1) > 0 THEN v_seen_case_hashes := v_seen_case_hashes || v_rec.case_raw_hashes; END IF;

    v_uid_new := gen_random_uuid();
    v_out_statuses := array_append(v_out_statuses, 'pending');
    v_out_reasons := array_append(v_out_reasons, NULL::TEXT);
    v_out_upload_ids := array_append(v_out_upload_ids, v_uid_new);
    v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);

    v_ins_idx := array_append(v_ins_idx, v_pos);
    v_ins_upload_ids := array_append(v_ins_upload_ids, v_uid_new);
    v_ins_batch_uuids := array_append(v_ins_batch_uuids, v_rec.batch_uuid);
    v_ins_owners := array_append(v_ins_owners, v_rec.owner_uid);
    v_ins_filenames := array_append(v_ins_filenames, v_rec.original_filename);
    v_ins_paths := array_append(v_ins_paths, v_rec.storage_path);
    v_ins_sizes := array_append(v_ins_sizes, v_rec.file_size_bytes);
    v_ins_shas := array_append(v_ins_shas, v_rec.sha256);
    v_ins_contents := array_append(v_ins_contents, v_rec.content_sha256);
    v_ins_v21_batches := array_append(v_ins_v21_batches, v_rec.v21_batch_id);
    v_ins_case_json := array_append(v_ins_case_json, to_jsonb(NULLIF(v_rec.case_raw_hashes, ARRAY[]::TEXT[])));
    v_ins_mimes := array_append(v_ins_mimes, v_rec.mime_type);
    v_ins_datasets := array_append(v_ins_datasets, v_rec.dataset_name);
    v_ins_models := array_append(v_ins_models, v_rec.model_version);
  END LOOP;

  -- Step 3 (BRIEF LOCK): Re-verify against corpus_uploads only, assign serials, bulk INSERT
  IF COALESCE(array_length(v_ins_idx, 1), 0) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

    IF COALESCE(array_length(v_seen_shas, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.sha256), ARRAY[]::TEXT[]) INTO v_late_shas
      FROM public.corpus_uploads u WHERE u.sha256 = ANY(v_seen_shas) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_contents, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.content_sha256), ARRAY[]::TEXT[]) INTO v_late_contents
      FROM public.corpus_uploads u WHERE u.content_sha256 = ANY(v_seen_contents) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_v21_batches, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.v21_batch_id), ARRAY[]::TEXT[]) INTO v_late_v21_batches
      FROM public.corpus_uploads u WHERE u.v21_batch_id = ANY(v_seen_v21_batches) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_case_hashes, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT h), ARRAY[]::TEXT[]) INTO v_late_case_hashes
      FROM public.corpus_uploads u, LATERAL unnest(u.v21_case_raw_hashes) h
      WHERE u.v21_case_raw_hashes && v_seen_case_hashes AND NOT u.is_trashed AND u.status <> 'failed' AND h = ANY(v_seen_case_hashes);
    END IF;

    SELECT COALESCE(MAX(cu.corpus_seq), 0) INTO v_base_seq
    FROM public.corpus_uploads cu
    WHERE cu.corpus_seq IS NOT NULL;

    FOR i IN 1 .. array_length(v_ins_idx, 1) LOOP
      v_pos := v_ins_idx[i];
      v_case_arr := CASE WHEN v_ins_case_json[i] IS NULL OR jsonb_typeof(v_ins_case_json[i]) <> 'array' THEN ARRAY[]::TEXT[] ELSE ARRAY(SELECT jsonb_array_elements_text(v_ins_case_json[i])) END;
      v_late_reason := NULL;

      IF v_ins_shas[i] IS NOT NULL AND v_ins_shas[i] = ANY(v_late_shas) THEN
        v_late_reason := 'Already uploaded (exact file match)';
      ELSIF v_ins_contents[i] IS NOT NULL AND v_ins_contents[i] = ANY(v_late_contents) THEN
        v_late_reason := 'Already uploaded (identical inner archive data)';
      ELSIF v_ins_v21_batches[i] IS NOT NULL AND v_ins_v21_batches[i] = ANY(v_late_v21_batches) THEN
        v_late_reason := 'Already uploaded (duplicate batch ID)';
      ELSIF array_length(v_case_arr, 1) > 0 AND v_case_arr && v_late_case_hashes THEN
        v_late_reason := 'Already uploaded (identical inner corpus case data)';
      END IF;

      IF v_late_reason IS NOT NULL THEN
        v_out_statuses[v_pos] := 'skipped_duplicate';
        v_out_reasons[v_pos] := v_late_reason;
        v_out_upload_ids[v_pos] := NULL;
        v_out_seqs[v_pos] := NULL;
      ELSE
        v_next_seq := v_next_seq + 1;
        v_out_statuses[v_pos] := 'uploaded';
        v_out_seqs[v_pos] := (v_base_seq + v_next_seq)::INTEGER;

        v_final_idx := array_append(v_final_idx, v_pos);
        v_final_upload_ids := array_append(v_final_upload_ids, v_ins_upload_ids[i]);
        v_final_batch_uuids := array_append(v_final_batch_uuids, v_ins_batch_uuids[i]);
        v_final_owners := array_append(v_final_owners, v_ins_owners[i]);
        v_final_filenames := array_append(v_final_filenames, v_ins_filenames[i]);
        v_final_paths := array_append(v_final_paths, v_ins_paths[i]);
        v_final_sizes := array_append(v_final_sizes, v_ins_sizes[i]);
        v_final_shas := array_append(v_final_shas, v_ins_shas[i]);
        v_final_contents := array_append(v_final_contents, v_ins_contents[i]);
        v_final_v21_batches := array_append(v_final_v21_batches, v_ins_v21_batches[i]);
        v_final_case_json := array_append(v_final_case_json, v_ins_case_json[i]);
        v_final_mimes := array_append(v_final_mimes, v_ins_mimes[i]);
        v_final_datasets := array_append(v_final_datasets, v_ins_datasets[i]);
        v_final_models := array_append(v_final_models, v_ins_models[i]);
        v_final_seqs := array_append(v_final_seqs, v_out_seqs[v_pos]);
      END IF;
    END LOOP;

    IF COALESCE(array_length(v_final_idx, 1), 0) > 0 THEN
      PERFORM set_config('craftly.batch_assigning_seq', 'on', true);

      INSERT INTO public.corpus_uploads (
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, v21_case_raw_hashes,
        mime_type, dataset_name, model_version, status, corpus_seq
      )
      SELECT
        u.id,
        u.batch_id,
        u.uploaded_by,
        u.original_filename,
        u.storage_path,
        u.file_size_bytes,
        u.sha256,
        u.content_sha256,
        u.v21_batch_id,
        CASE WHEN u.case_json IS NULL OR jsonb_typeof(u.case_json) <> 'array' THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(u.case_json)) END,
        u.mime_type,
        u.dataset_name,
        u.model_version,
        'queued',
        u.corpus_seq
      FROM unnest(
        v_final_upload_ids, v_final_batch_uuids, v_final_owners, v_final_filenames,
        v_final_paths, v_final_sizes, v_final_shas, v_final_contents,
        v_final_v21_batches, v_final_case_json, v_final_mimes, v_final_datasets,
        v_final_models, v_final_seqs
      ) AS u(
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, case_json, mime_type, dataset_name, model_version, corpus_seq
      );
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    o.item_id,
    o.status,
    o.reason,
    o.upload_id,
    o.corpus_seq,
    o.storage_path
  FROM unnest(v_out_ids, v_out_statuses, v_out_reasons, v_out_upload_ids, v_out_seqs, v_out_paths)
    WITH ORDINALITY AS o(item_id, status, reason, upload_id, corpus_seq, storage_path, ord)
  ORDER BY o.ord;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_corpus_uploads_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_corpus_uploads_batch(JSONB) TO authenticated, service_role;
-- ============================================================================
-- 23. Sync Inner Fingerprints to corpus_uploads During Reconcile & Backfill
-- ============================================================================

CREATE OR REPLACE FUNCTION public.commit_screened_corpus_batch(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch_id TEXT := p_payload->>'batch_id';
  v_source_sha TEXT := p_payload->>'source_sha256';
  v_candidate_sha TEXT := p_payload->>'candidate_sha256';
  v_content_sha TEXT := NULLIF(lower(trim(p_payload->>'content_sha256')), '');
  v_projection TEXT := p_payload->>'projection_hash';
  v_mode TEXT := COALESCE(p_payload->>'mode', 'admit');
  v_uploaded_by UUID := NULLIF(p_payload->>'uploaded_by', '')::UUID;
  v_orig_filename TEXT := COALESCE(NULLIF(p_payload->>'original_filename', ''), 'corpus.zip');
  v_dataset_name TEXT := COALESCE(NULLIF(p_payload->>'dataset_name', ''), 'default-corpus');
  v_model_version TEXT := COALESCE(NULLIF(p_payload->>'model_version', ''), 'v1.0');
  v_storage_path TEXT := p_payload->>'storage_path';
  v_orig_storage_path TEXT := p_payload->>'original_storage_path';
  v_cand_storage_path TEXT := p_payload->>'candidate_storage_path';
  v_file_size BIGINT := COALESCE((p_payload->>'file_size_bytes')::BIGINT, 0);
  v_upload_batch_uuid UUID := COALESCE(NULLIF(p_payload->>'upload_batch_uuid', '')::UUID, gen_random_uuid());
  v_raw_batch_uuid_present BOOLEAN := NULLIF(trim(COALESCE(p_payload->>'upload_batch_uuid', '')), '') IS NOT NULL;
  v_effective_v21_batch TEXT;
  v_case_raw_hashes TEXT[];
  v_index_status TEXT;
  v_existing RECORD;
  v_dup_case RECORD;
  v_case JSONB;
  v_key TEXT;
  v_role JSONB;
  v_role_conflict INT;
  v_seq BIGINT := NULLIF(p_payload->>'published_corpus_seq', '')::BIGINT;
  v_upload_id UUID := NULL;
  v_event_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  v_effective_v21_batch := NULLIF(
    CASE
      WHEN v_batch_id IS NOT NULL AND trim(v_batch_id) <> ''
           AND (NOT v_raw_batch_uuid_present OR trim(v_batch_id) <> v_upload_batch_uuid::TEXT)
      THEN trim(v_batch_id)
      ELSE NULL
    END,
    ''
  );

  SELECT NULLIF(
    ARRAY(
      SELECT DISTINCT h
      FROM (
        SELECT NULLIF(lower(trim(x)), '') AS h
        FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(p_payload->'case_raw_hashes') = 'array' THEN p_payload->'case_raw_hashes' ELSE '[]'::JSONB END
        ) AS x
        UNION ALL
        SELECT NULLIF(lower(trim(c->>'raw_sha256')), '') AS h
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(p_payload->'cases') = 'array' THEN p_payload->'cases' ELSE '[]'::JSONB END
        ) AS c
      ) s
      WHERE h IS NOT NULL
    ),
    ARRAY[]::TEXT[]
  )
  INTO v_case_raw_hashes;

  SELECT index_status INTO v_index_status
  FROM public.corpus_reconciliation_state
  WHERE id = 'primary';

  IF v_mode = 'admit' AND COALESCE(v_index_status, 'partial') <> 'ready' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'http_status', 503,
      'code', 'index_incomplete',
      'message', 'Index scan is partial or stale; publication is withheld until reconciliation completes.'
    );
  END IF;

  -- Check idempotency or identity conflict
  SELECT batch_id, source_sha256, projection_hash, receipt, published_corpus_seq, decision, code
  INTO v_existing
  FROM public.corpus_index_batches
  WHERE (batch_id = v_batch_id OR source_sha256 = v_source_sha)
    AND indexed_active = true
  LIMIT 1;

  IF FOUND THEN
    IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
      UPDATE public.corpus_uploads
      SET
        sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
        content_sha256 = COALESCE(content_sha256, v_content_sha),
        v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
        v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes)
      WHERE is_trashed = false
        AND status <> 'failed'
        AND (
          (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
          OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
        )
        AND (
          sha256 IS NULL
          OR content_sha256 IS NULL
          OR v21_batch_id IS NULL
          OR v21_case_raw_hashes IS NULL
        );
    END IF;

    IF v_existing.batch_id = v_batch_id
       AND v_existing.source_sha256 = v_source_sha
       AND v_existing.projection_hash = v_projection THEN
      RETURN jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'http_status', 200,
        'code', 'already_indexed',
        'corpus_seq', v_existing.published_corpus_seq,
        'receipt', v_existing.receipt
      );
    ELSE
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'identity_conflict',
        'message', 'Batch ID or archive digest conflicts with a previously registered archive.'
      );
    END IF;
  END IF;

  -- Re-check exact duplicate inside transaction lock to block simultaneous duplicate copies
  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    SELECT cid, batch_id INTO v_dup_case
    FROM public.corpus_index_cases c
    WHERE c.cid = v_case->>'cid'
       OR c.raw_sha256 = v_case->>'raw_sha256'
       OR c.norm_sha256 = v_case->>'norm_sha256'
    LIMIT 1;

    IF FOUND THEN
      IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
        UPDATE public.corpus_uploads
        SET
          sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
          content_sha256 = COALESCE(content_sha256, v_content_sha),
          v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
          v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes)
        WHERE is_trashed = false
          AND status <> 'failed'
          AND (
            (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
            OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
          )
          AND (
            sha256 IS NULL
            OR content_sha256 IS NULL
            OR v21_batch_id IS NULL
            OR v21_case_raw_hashes IS NULL
          );
      END IF;

      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'repeated_workflow',
        'colliding_case_id', v_case->>'cid',
        'existing_case_id', v_dup_case.cid,
        'existing_batch_id', v_dup_case.batch_id
      );
    END IF;
  END LOOP;

  -- Re-check deterministic EXTRACT/TRACE target conflicts under lock
  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    SELECT COUNT(*) INTO v_role_conflict
    FROM public.corpus_role_targets rt
    WHERE rt.input_sha256 = v_role->>'input_sha256'
      AND rt.target_sha256 <> v_role->>'target_sha256';

    IF v_role_conflict > 0 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 422,
        'code', 'conflicting_role_targets',
        'input_sha256', v_role->>'input_sha256'
      );
    END IF;
  END LOOP;

  IF v_mode = 'admit' THEN
    INSERT INTO public.corpus_uploads (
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
      status
    )
    VALUES (
      v_upload_batch_uuid,
      v_uploaded_by,
      v_orig_filename,
      v_storage_path,
      v_file_size,
      COALESCE(v_candidate_sha, v_source_sha),
      v_content_sha,
      v_effective_v21_batch,
      v_case_raw_hashes,
      'application/zip',
      v_dataset_name,
      v_model_version,
      'queued'
    )
    RETURNING id, corpus_seq INTO v_upload_id, v_seq;

    v_storage_path := public.canonical_corpus_storage_path(v_uploaded_by, v_seq);
    UPDATE public.corpus_uploads
    SET storage_path = v_storage_path
    WHERE id = v_upload_id;
  ELSIF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
    UPDATE public.corpus_uploads
    SET
      sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
      content_sha256 = COALESCE(content_sha256, v_content_sha),
      v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
      v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes)
    WHERE is_trashed = false
      AND status <> 'failed'
      AND (
        (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
        OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
      )
      AND (
        sha256 IS NULL
        OR content_sha256 IS NULL
        OR v21_batch_id IS NULL
        OR v21_case_raw_hashes IS NULL
      );
  END IF;

  INSERT INTO public.corpus_index_batches (
    batch_id,
    uploaded_by,
    original_filename,
    source_sha256,
    candidate_sha256,
    original_storage_path,
    candidate_storage_path,
    partition,
    mode,
    decision,
    code,
    projection_hash,
    case_count,
    role_row_count,
    events,
    receipt,
    published_corpus_seq,
    indexed_active
  )
  VALUES (
    v_batch_id,
    v_uploaded_by,
    v_orig_filename,
    v_source_sha,
    v_candidate_sha,
    v_orig_storage_path,
    COALESCE(v_storage_path, v_cand_storage_path),
    'train',
    v_mode,
    'PASS',
    CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    v_projection,
    COALESCE((p_payload->>'case_count')::INT, 0),
    COALESCE((p_payload->>'role_row_count')::INT, 0),
    COALESCE(p_payload->'events', '[]'::JSONB),
    jsonb_set(
      COALESCE(p_payload->'receipt', '{}'::JSONB),
      '{corpus_seq}',
      COALESCE(to_jsonb(v_seq), 'null'::JSONB),
      true
    ),
    v_seq,
    true
  );

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_index_cases (
      cid, batch_id, root_cid, is_root, variant_relation,
      track, language, difficulty, family, domain,
      keywords, novelty_signals, raw_sha256, norm_sha256, view_json
    )
    VALUES (
      v_case->>'cid',
      v_batch_id,
      v_case->>'root_cid',
      COALESCE((v_case->>'is_root')::BOOLEAN, true),
      COALESCE(v_case->>'variant_relation', 'primary'),
      COALESCE(v_case->>'track', 'unspecified'),
      COALESCE(v_case->>'language', 'unspecified'),
      COALESCE(v_case->>'difficulty', 'unspecified'),
      COALESCE(v_case->>'family', 'unspecified'),
      COALESCE(v_case->>'domain', 'unspecified'),
      COALESCE(v_case->'keywords', '[]'::JSONB),
      COALESCE(v_case->'novelty_signals', '{}'::JSONB),
      v_case->>'raw_sha256',
      v_case->>'norm_sha256',
      COALESCE(v_case->'view_json', '{}'::JSONB)
    );

    FOR v_key IN SELECT jsonb_array_elements_text(COALESCE(v_case->'keys', '[]'::JSONB))
    LOOP
      INSERT INTO public.corpus_index_keys (key, cid)
      VALUES (v_key, v_case->>'cid')
      ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;

  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_role_targets (
      input_sha256, target_sha256, batch_id, case_id, row_id, operation
    )
    VALUES (
      v_role->>'input_sha256',
      v_role->>'target_sha256',
      v_batch_id,
      v_role->>'case_id',
      v_role->>'row_id',
      v_role->>'operation'
    )
    ON CONFLICT DO NOTHING;
  END LOOP;

  INSERT INTO public.corpus_intake_events (
    batch_id, event_type, actor_id, source_sha256, payload
  )
  VALUES (
    v_batch_id,
    CASE WHEN v_mode = 'baseline' THEN 'baseline_indexed' ELSE 'candidate_committed' END,
    v_uploaded_by,
    v_source_sha,
    jsonb_build_object('corpus_seq', v_seq, 'candidate_sha256', v_candidate_sha)
  )
  RETURNING event_id INTO v_event_id;

  UPDATE public.corpus_reconciliation_state
  SET
    indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
    last_reconciled_at = now()
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'http_status', CASE WHEN v_mode = 'baseline' THEN 200 ELSE 201 END,
    'code', CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    'upload_id', v_upload_id,
    'corpus_seq', v_seq,
    'storage_path', v_storage_path,
    'event_id', v_event_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_screened_corpus_batch(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_screened_corpus_batch(JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_corpus_upload_fingerprints(
  p_upload_id UUID,
  p_sha256 TEXT DEFAULT NULL,
  p_content_sha256 TEXT DEFAULT NULL,
  p_v21_batch_id TEXT DEFAULT NULL,
  p_case_raw_hashes TEXT[] DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_upload_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.corpus_uploads
  SET
    sha256 = COALESCE(sha256, NULLIF(lower(trim(p_sha256)), '')),
    content_sha256 = COALESCE(content_sha256, NULLIF(lower(trim(p_content_sha256)), '')),
    v21_batch_id = COALESCE(v21_batch_id, NULLIF(trim(p_v21_batch_id), '')),
    v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, NULLIF(p_case_raw_hashes, ARRAY[]::TEXT[]))
  WHERE id = p_upload_id
    AND is_trashed = false
    AND status <> 'failed'
    AND (
      sha256 IS NULL
      OR content_sha256 IS NULL
      OR v21_batch_id IS NULL
      OR v21_case_raw_hashes IS NULL
    );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_corpus_upload_fingerprints(UUID, TEXT, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_corpus_upload_fingerprints(UUID, TEXT, TEXT, TEXT, TEXT[]) TO service_role;
-- ============================================================================
-- 24. Optimize get_unindexed_corpus_uploads with Single-Pass CTE & Partial Index
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_corpus_index_batches_source_sha256_active
  ON public.corpus_index_batches (source_sha256)
  WHERE indexed_active = true;

CREATE OR REPLACE FUNCTION public.get_unindexed_corpus_uploads(
  p_limit INT DEFAULT 1,
  p_after_seq BIGINT DEFAULT NULL,
  p_after_created_at TIMESTAMPTZ DEFAULT NULL,
  p_after_id UUID DEFAULT NULL,
  p_offset INT DEFAULT 0,
  p_min_seq BIGINT DEFAULT NULL,
  p_max_seq BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 1), 1), 20);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_total_unindexed INT := 0;
  v_indexed_count INT := 0;
  v_rows JSONB := '[]'::jsonb;
  v_has_more BOOLEAN := false;
BEGIN
  SELECT COUNT(*) INTO v_indexed_count
  FROM public.corpus_index_batches b
  WHERE b.indexed_active = true
    AND (p_min_seq IS NULL OR b.published_corpus_seq >= p_min_seq)
    AND (p_max_seq IS NULL OR b.published_corpus_seq <= p_max_seq);

  WITH base_unindexed AS MATERIALIZED (
    SELECT
      u.id,
      u.batch_id,
      u.uploaded_by,
      u.original_filename,
      u.storage_path,
      u.sha256,
      u.corpus_seq,
      u.dataset_name,
      u.model_version,
      u.file_size_bytes,
      u.status,
      u.created_at
    FROM public.corpus_uploads u
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND u.corpus_seq IS NOT NULL
      AND u.corpus_seq >= COALESCE(p_min_seq, 1)
      AND (p_max_seq IS NULL OR u.corpus_seq <= p_max_seq)
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_index_batches b
        WHERE b.indexed_active = true AND b.published_corpus_seq = u.corpus_seq
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_index_batches b
        WHERE b.indexed_active = true AND b.batch_id = u.batch_id::text
      )
      AND (
        u.sha256 IS NULL
        OR (
          NOT EXISTS (
            SELECT 1 FROM public.corpus_index_batches b
            WHERE b.indexed_active = true AND b.source_sha256 = u.sha256
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.corpus_index_batches b
            WHERE b.indexed_active = true AND b.candidate_sha256 = u.sha256
          )
        )
      )
  ),
  matched AS (
    SELECT *
    FROM base_unindexed u
    WHERE (
      p_after_seq IS NULL
      OR u.corpus_seq > p_after_seq
      OR (
        u.corpus_seq = p_after_seq
        AND (
          (p_after_created_at IS NOT NULL AND u.created_at > p_after_created_at)
          OR (p_after_created_at IS NOT NULL AND u.created_at = p_after_created_at AND p_after_id IS NOT NULL AND u.id > p_after_id)
        )
      )
    )
    ORDER BY u.corpus_seq ASC, u.created_at ASC, u.id ASC
    LIMIT (v_limit + 1)
    OFFSET CASE WHEN p_after_seq IS NULL THEN v_offset ELSE 0 END
  )
  SELECT
    (SELECT COUNT(*) FROM base_unindexed),
    (SELECT COUNT(*) > v_limit FROM matched),
    COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (SELECT * FROM matched LIMIT v_limit) s), '[]'::jsonb)
  INTO v_total_unindexed, v_has_more, v_rows;

  RETURN jsonb_build_object(
    'total_unindexed_before', v_total_unindexed,
    'indexed_count_before', v_indexed_count,
    'has_more', COALESCE(v_has_more, false),
    'rows', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_unindexed_corpus_uploads(INT, BIGINT, TIMESTAMPTZ, UUID, INT, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_unindexed_corpus_uploads(INT, BIGINT, TIMESTAMPTZ, UUID, INT, BIGINT, BIGINT) TO service_role;
-- ============================================================================
-- 25. Upgrade Corpus Limit to 5 MB & Add r12.1-zip/1 Format Telemetry & Mix Stats
-- ============================================================================

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_150kb;

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_170kb;

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_250kb;

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_5mb;

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_max_size_200mb;

ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_max_size_200mb
  CHECK (file_size_bytes > 0 AND file_size_bytes <= 209715200) NOT VALID;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS format_version TEXT;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS r12_summary JSONB;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_format_version_active
  ON public.corpus_uploads (format_version)
  WHERE is_trashed = false AND status <> 'failed' AND format_version IS NOT NULL;

UPDATE storage.buckets
SET file_size_limit = 209715200
WHERE id = 'corpus-archives';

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
SET statement_timeout = '45s'
AS $$
DECLARE
  v_caller_uid UUID := (SELECT auth.uid());
  v_is_service BOOLEAN :=
    COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin', 'service_role');
  v_base_seq BIGINT := 0;

  v_dup_ids TEXT[] := ARRAY[]::TEXT[];
  v_dup_reasons TEXT[] := ARRAY[]::TEXT[];

  v_seen_shas TEXT[] := ARRAY[]::TEXT[];
  v_seen_contents TEXT[] := ARRAY[]::TEXT[];
  v_seen_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_seen_case_hashes TEXT[] := ARRAY[]::TEXT[];

  v_late_shas TEXT[] := ARRAY[]::TEXT[];
  v_late_contents TEXT[] := ARRAY[]::TEXT[];
  v_late_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_late_case_hashes TEXT[] := ARRAY[]::TEXT[];

  v_out_ids TEXT[] := ARRAY[]::TEXT[];
  v_out_statuses TEXT[] := ARRAY[]::TEXT[];
  v_out_reasons TEXT[] := ARRAY[]::TEXT[];
  v_out_upload_ids UUID[] := ARRAY[]::UUID[];
  v_out_seqs INTEGER[] := ARRAY[]::INTEGER[];
  v_out_paths TEXT[] := ARRAY[]::TEXT[];

  v_ins_idx INT[] := ARRAY[]::INT[];
  v_ins_upload_ids UUID[] := ARRAY[]::UUID[];
  v_ins_batch_uuids UUID[] := ARRAY[]::UUID[];
  v_ins_owners UUID[] := ARRAY[]::UUID[];
  v_ins_filenames TEXT[] := ARRAY[]::TEXT[];
  v_ins_paths TEXT[] := ARRAY[]::TEXT[];
  v_ins_sizes BIGINT[] := ARRAY[]::BIGINT[];
  v_ins_shas TEXT[] := ARRAY[]::TEXT[];
  v_ins_contents TEXT[] := ARRAY[]::TEXT[];
  v_ins_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_ins_case_json JSONB[] := ARRAY[]::JSONB[];
  v_ins_mimes TEXT[] := ARRAY[]::TEXT[];
  v_ins_datasets TEXT[] := ARRAY[]::TEXT[];
  v_ins_models TEXT[] := ARRAY[]::TEXT[];
  v_ins_format_versions TEXT[] := ARRAY[]::TEXT[];
  v_ins_r12_summaries JSONB[] := ARRAY[]::JSONB[];

  v_final_idx INT[] := ARRAY[]::INT[];
  v_final_upload_ids UUID[] := ARRAY[]::UUID[];
  v_final_batch_uuids UUID[] := ARRAY[]::UUID[];
  v_final_owners UUID[] := ARRAY[]::UUID[];
  v_final_filenames TEXT[] := ARRAY[]::TEXT[];
  v_final_paths TEXT[] := ARRAY[]::TEXT[];
  v_final_sizes BIGINT[] := ARRAY[]::BIGINT[];
  v_final_shas TEXT[] := ARRAY[]::TEXT[];
  v_final_contents TEXT[] := ARRAY[]::TEXT[];
  v_final_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_final_case_json JSONB[] := ARRAY[]::JSONB[];
  v_final_mimes TEXT[] := ARRAY[]::TEXT[];
  v_final_datasets TEXT[] := ARRAY[]::TEXT[];
  v_final_models TEXT[] := ARRAY[]::TEXT[];
  v_final_format_versions TEXT[] := ARRAY[]::TEXT[];
  v_final_r12_summaries JSONB[] := ARRAY[]::JSONB[];
  v_final_seqs INTEGER[] := ARRAY[]::INTEGER[];

  v_rec RECORD;
  v_pos INT;
  v_dup_pos INT;
  v_next_seq INT := 0;
  v_uid_new UUID;
  v_case_arr TEXT[];
  v_late_reason TEXT;
BEGIN
  IF v_caller_uid IS NULL AND NOT v_is_service THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  -- Step 1 (NO LOCK): Run global preflight duplicate check across uploads + indexed cases
  SELECT
    COALESCE(array_agg(d.item_id), ARRAY[]::TEXT[]),
    COALESCE(array_agg(d.reason), ARRAY[]::TEXT[])
  INTO v_dup_ids, v_dup_reasons
  FROM public.check_corpus_duplicates_batch(
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', t2.elem->>'id',
            'sha256', t2.elem->>'sha256',
            'content_sha256', t2.elem->>'content_sha256',
            'batch_id', t2.elem->>'v21_batch_id',
            'case_raw_hashes', COALESCE(t2.elem->'case_raw_hashes', '[]'::jsonb),
            'case_ids', COALESCE(t2.elem->'case_ids', '[]'::jsonb)
          )
          ORDER BY t2.ord2
        )
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t2(elem, ord2)
        WHERE t2.ord2 <= 100
      ),
      '[]'::JSONB
    )
  ) d
  WHERE d.is_duplicate = true;

  -- Step 2 (NO LOCK): Classify items and deduplicate intra-batch in memory
  FOR v_rec IN
    SELECT
      t.ord::INT AS ord,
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
      COALESCE(NULLIF(trim(t.elem->>'model_version'), ''), 'v1.0') AS model_version,
      NULLIF(trim(t.elem->>'format_version'), '') AS format_version,
      CASE
        WHEN jsonb_typeof(t.elem->'r12_summary') = 'object' THEN t.elem->'r12_summary'
        ELSE NULL::JSONB
      END AS r12_summary
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
    WHERE t.ord <= 100
    ORDER BY t.ord
  LOOP
    v_out_ids := array_append(v_out_ids, v_rec.item_id);
    v_out_paths := array_append(v_out_paths, v_rec.storage_path);
    v_pos := array_length(v_out_ids, 1);

    IF v_rec.owner_uid IS NULL OR v_rec.storage_path IS NULL OR v_rec.batch_uuid IS NULL THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Invalid upload metadata');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF NOT v_is_service AND (
      left(v_rec.storage_path, length(v_rec.owner_uid::TEXT) + 1) <> v_rec.owner_uid::TEXT || '/'
      OR position('..' IN v_rec.storage_path) > 0
    ) THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Forbidden storage path');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.file_size_bytes <= 0 OR v_rec.file_size_bytes > 5242880 THEN
      v_out_statuses := array_append(v_out_statuses, 'rejected_size');
      v_out_reasons := array_append(v_out_reasons, 'Exceeds 5 MB limit');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    v_dup_pos := array_position(v_dup_ids, v_rec.item_id);
    IF v_dup_pos IS NOT NULL THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, v_dup_reasons[v_dup_pos]);
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL AND v_rec.sha256 = ANY(v_seen_shas) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate file content (SHA-256)');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.content_sha256 IS NOT NULL AND v_rec.content_sha256 = ANY(v_seen_contents) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate inner archive data (matching ZIP contents)');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.v21_batch_id IS NOT NULL AND v_rec.v21_batch_id = ANY(v_seen_v21_batches) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate batch ID in submission');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF array_length(v_rec.case_raw_hashes, 1) > 0 AND v_rec.case_raw_hashes && v_seen_case_hashes THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate inner corpus case data in batch');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL THEN v_seen_shas := array_append(v_seen_shas, v_rec.sha256); END IF;
    IF v_rec.content_sha256 IS NOT NULL THEN v_seen_contents := array_append(v_seen_contents, v_rec.content_sha256); END IF;
    IF v_rec.v21_batch_id IS NOT NULL THEN v_seen_v21_batches := array_append(v_seen_v21_batches, v_rec.v21_batch_id); END IF;
    IF array_length(v_rec.case_raw_hashes, 1) > 0 THEN v_seen_case_hashes := v_seen_case_hashes || v_rec.case_raw_hashes; END IF;

    v_uid_new := gen_random_uuid();
    v_out_statuses := array_append(v_out_statuses, 'pending');
    v_out_reasons := array_append(v_out_reasons, NULL::TEXT);
    v_out_upload_ids := array_append(v_out_upload_ids, v_uid_new);
    v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);

    v_ins_idx := array_append(v_ins_idx, v_pos);
    v_ins_upload_ids := array_append(v_ins_upload_ids, v_uid_new);
    v_ins_batch_uuids := array_append(v_ins_batch_uuids, v_rec.batch_uuid);
    v_ins_owners := array_append(v_ins_owners, v_rec.owner_uid);
    v_ins_filenames := array_append(v_ins_filenames, v_rec.original_filename);
    v_ins_paths := array_append(v_ins_paths, v_rec.storage_path);
    v_ins_sizes := array_append(v_ins_sizes, v_rec.file_size_bytes);
    v_ins_shas := array_append(v_ins_shas, v_rec.sha256);
    v_ins_contents := array_append(v_ins_contents, v_rec.content_sha256);
    v_ins_v21_batches := array_append(v_ins_v21_batches, v_rec.v21_batch_id);
    v_ins_case_json := array_append(v_ins_case_json, to_jsonb(NULLIF(v_rec.case_raw_hashes, ARRAY[]::TEXT[])));
    v_ins_mimes := array_append(v_ins_mimes, v_rec.mime_type);
    v_ins_datasets := array_append(v_ins_datasets, v_rec.dataset_name);
    v_ins_models := array_append(v_ins_models, v_rec.model_version);
    v_ins_format_versions := array_append(v_ins_format_versions, v_rec.format_version);
    v_ins_r12_summaries := array_append(v_ins_r12_summaries, v_rec.r12_summary);
  END LOOP;

  -- Step 3 (BRIEF LOCK): Re-verify against corpus_uploads only, assign serials, bulk INSERT
  IF COALESCE(array_length(v_ins_idx, 1), 0) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

    IF COALESCE(array_length(v_seen_shas, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.sha256), ARRAY[]::TEXT[]) INTO v_late_shas
      FROM public.corpus_uploads u WHERE u.sha256 = ANY(v_seen_shas) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_contents, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.content_sha256), ARRAY[]::TEXT[]) INTO v_late_contents
      FROM public.corpus_uploads u WHERE u.content_sha256 = ANY(v_seen_contents) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_v21_batches, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.v21_batch_id), ARRAY[]::TEXT[]) INTO v_late_v21_batches
      FROM public.corpus_uploads u WHERE u.v21_batch_id = ANY(v_seen_v21_batches) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_case_hashes, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT h), ARRAY[]::TEXT[]) INTO v_late_case_hashes
      FROM public.corpus_uploads u, LATERAL unnest(u.v21_case_raw_hashes) h
      WHERE u.v21_case_raw_hashes && v_seen_case_hashes AND NOT u.is_trashed AND u.status <> 'failed' AND h = ANY(v_seen_case_hashes);
    END IF;

    SELECT COALESCE(MAX(cu.corpus_seq), 0) INTO v_base_seq
    FROM public.corpus_uploads cu
    WHERE cu.corpus_seq IS NOT NULL;

    FOR i IN 1 .. array_length(v_ins_idx, 1) LOOP
      v_pos := v_ins_idx[i];
      v_case_arr := CASE WHEN v_ins_case_json[i] IS NULL OR jsonb_typeof(v_ins_case_json[i]) <> 'array' THEN ARRAY[]::TEXT[] ELSE ARRAY(SELECT jsonb_array_elements_text(v_ins_case_json[i])) END;
      v_late_reason := NULL;

      IF v_ins_shas[i] IS NOT NULL AND v_ins_shas[i] = ANY(v_late_shas) THEN
        v_late_reason := 'Already uploaded (exact file match)';
      ELSIF v_ins_contents[i] IS NOT NULL AND v_ins_contents[i] = ANY(v_late_contents) THEN
        v_late_reason := 'Already uploaded (identical inner archive data)';
      ELSIF v_ins_v21_batches[i] IS NOT NULL AND v_ins_v21_batches[i] = ANY(v_late_v21_batches) THEN
        v_late_reason := 'Already uploaded (duplicate batch ID)';
      ELSIF array_length(v_case_arr, 1) > 0 AND v_case_arr && v_late_case_hashes THEN
        v_late_reason := 'Already uploaded (identical inner corpus case data)';
      END IF;

      IF v_late_reason IS NOT NULL THEN
        v_out_statuses[v_pos] := 'skipped_duplicate';
        v_out_reasons[v_pos] := v_late_reason;
        v_out_upload_ids[v_pos] := NULL;
        v_out_seqs[v_pos] := NULL;
      ELSE
        v_next_seq := v_next_seq + 1;
        v_out_statuses[v_pos] := 'uploaded';
        v_out_seqs[v_pos] := (v_base_seq + v_next_seq)::INTEGER;

        v_final_idx := array_append(v_final_idx, v_pos);
        v_final_upload_ids := array_append(v_final_upload_ids, v_ins_upload_ids[i]);
        v_final_batch_uuids := array_append(v_final_batch_uuids, v_ins_batch_uuids[i]);
        v_final_owners := array_append(v_final_owners, v_ins_owners[i]);
        v_final_filenames := array_append(v_final_filenames, v_ins_filenames[i]);
        v_final_paths := array_append(v_final_paths, v_ins_paths[i]);
        v_final_sizes := array_append(v_final_sizes, v_ins_sizes[i]);
        v_final_shas := array_append(v_final_shas, v_ins_shas[i]);
        v_final_contents := array_append(v_final_contents, v_ins_contents[i]);
        v_final_v21_batches := array_append(v_final_v21_batches, v_ins_v21_batches[i]);
        v_final_case_json := array_append(v_final_case_json, v_ins_case_json[i]);
        v_final_mimes := array_append(v_final_mimes, v_ins_mimes[i]);
        v_final_datasets := array_append(v_final_datasets, v_ins_datasets[i]);
        v_final_models := array_append(v_final_models, v_ins_models[i]);
        v_final_format_versions := array_append(v_final_format_versions, v_ins_format_versions[i]);
        v_final_r12_summaries := array_append(v_final_r12_summaries, v_ins_r12_summaries[i]);
        v_final_seqs := array_append(v_final_seqs, v_out_seqs[v_pos]);
      END IF;
    END LOOP;

    IF COALESCE(array_length(v_final_idx, 1), 0) > 0 THEN
      PERFORM set_config('craftly.batch_assigning_seq', 'on', true);

      INSERT INTO public.corpus_uploads (
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, v21_case_raw_hashes,
        mime_type, dataset_name, model_version, format_version, r12_summary, status, corpus_seq
      )
      SELECT
        u.id,
        u.batch_id,
        u.uploaded_by,
        u.original_filename,
        u.storage_path,
        u.file_size_bytes,
        u.sha256,
        u.content_sha256,
        u.v21_batch_id,
        CASE WHEN u.case_json IS NULL OR jsonb_typeof(u.case_json) <> 'array' THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(u.case_json)) END,
        u.mime_type,
        u.dataset_name,
        u.model_version,
        u.format_version,
        u.r12_summary,
        'queued',
        u.corpus_seq
      FROM unnest(
        v_final_upload_ids, v_final_batch_uuids, v_final_owners, v_final_filenames,
        v_final_paths, v_final_sizes, v_final_shas, v_final_contents,
        v_final_v21_batches, v_final_case_json, v_final_mimes, v_final_datasets,
        v_final_models, v_final_format_versions, v_final_r12_summaries, v_final_seqs
      ) AS u(
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, case_json, mime_type, dataset_name, model_version, format_version, r12_summary, corpus_seq
      );
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    o.item_id,
    o.status,
    o.reason,
    o.upload_id,
    o.corpus_seq,
    o.storage_path
  FROM unnest(v_out_ids, v_out_statuses, v_out_reasons, v_out_upload_ids, v_out_seqs, v_out_paths)
    WITH ORDINALITY AS o(item_id, status, reason, upload_id, corpus_seq, storage_path, ord)
  ORDER BY o.ord;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_corpus_uploads_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_corpus_uploads_batch(JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_corpus_r12_mix_stats()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_total_batches BIGINT := 0;
  v_total_cases BIGINT := 0;
  v_multiturn_10plus BIGINT := 0;
  v_tools_with_recovery BIGINT := 0;
  v_noise_cases BIGINT := 0;
  v_noise_late_correction BIGINT := 0;
  v_program_test_cases BIGINT := 0;
  v_long_doc_cases BIGINT := 0;
  v_frontier_32k_cases BIGINT := 0;
  v_multi_exhibit_cases BIGINT := 0;
  v_multi_file_repo_cases BIGINT := 0;
  v_total_tool_turns BIGINT := 0;
  v_reasoned_tool_turns BIGINT := 0;
  v_tool_reasoning_cases BIGINT := 0;
  v_tasks JSONB := '{}'::JSONB;
  v_languages JSONB := '{}'::JSONB;
BEGIN
  IF (SELECT auth.uid()) IS NULL
     AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT
    COUNT(*),
    COALESCE(SUM(COALESCE((u.r12_summary->>'case_count')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'multiturn_10plus')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'tools_with_recovery')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'noise_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'noise_late_correction')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'program_test_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'long_doc_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'frontier_32k_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'multi_exhibit_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'multi_file_repo_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'total_tool_turns')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'reasoned_tool_turns')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'tool_reasoning_cases')::BIGINT, 0)), 0)
  INTO
    v_total_batches,
    v_total_cases,
    v_multiturn_10plus,
    v_tools_with_recovery,
    v_noise_cases,
    v_noise_late_correction,
    v_program_test_cases,
    v_long_doc_cases,
    v_frontier_32k_cases,
    v_multi_exhibit_cases,
    v_multi_file_repo_cases,
    v_total_tool_turns,
    v_reasoned_tool_turns,
    v_tool_reasoning_cases
  FROM public.corpus_uploads u
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
    AND u.format_version = 'r12.1-zip/1'
    AND u.r12_summary IS NOT NULL;

  SELECT COALESCE(jsonb_object_agg(k, cnt), '{}'::JSONB) INTO v_tasks
  FROM (
    SELECT e.key AS k, SUM((e.value)::BIGINT) AS cnt
    FROM public.corpus_uploads u,
         LATERAL jsonb_each_text(COALESCE(u.r12_summary->'tasks', '{}'::JSONB)) AS e
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND u.format_version = 'r12.1-zip/1'
      AND u.r12_summary IS NOT NULL
    GROUP BY e.key
  ) t;

  SELECT COALESCE(jsonb_object_agg(k, cnt), '{}'::JSONB) INTO v_languages
  FROM (
    SELECT e.key AS k, SUM((e.value)::BIGINT) AS cnt
    FROM public.corpus_uploads u,
         LATERAL jsonb_each_text(COALESCE(u.r12_summary->'languages', '{}'::JSONB)) AS e
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND u.format_version = 'r12.1-zip/1'
      AND u.r12_summary IS NOT NULL
    GROUP BY e.key
  ) l;

  RETURN jsonb_build_object(
    'format_version', 'r12.1-zip/1',
    'total_batches', v_total_batches,
    'total_cases', v_total_cases,
    'tasks', v_tasks,
    'languages', v_languages,
    'multiturn_10plus', v_multiturn_10plus,
    'tools_with_recovery', v_tools_with_recovery,
    'noise_cases', v_noise_cases,
    'noise_late_correction', v_noise_late_correction,
    'program_test_cases', v_program_test_cases,
    'long_doc_cases', v_long_doc_cases,
    'frontier_32k_cases', v_frontier_32k_cases,
    'multi_exhibit_cases', v_multi_exhibit_cases,
    'multi_file_repo_cases', v_multi_file_repo_cases,
    'total_tool_turns', v_total_tool_turns,
    'reasoned_tool_turns', v_reasoned_tool_turns,
    'tool_reasoning_cases', v_tool_reasoning_cases
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_corpus_r12_mix_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_corpus_r12_mix_stats() TO authenticated, service_role;

-- Update commit_screened_corpus_batch(jsonb) so CLI / API admissions and reconcile baselines
-- persist r12.1-zip/1 format_version and r12_summary telemetry on public.corpus_uploads.

CREATE OR REPLACE FUNCTION public.commit_screened_corpus_batch(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_batch_id TEXT := p_payload->>'batch_id';
  v_source_sha TEXT := p_payload->>'source_sha256';
  v_candidate_sha TEXT := p_payload->>'candidate_sha256';
  v_content_sha TEXT := NULLIF(lower(trim(p_payload->>'content_sha256')), '');
  v_projection TEXT := p_payload->>'projection_hash';
  v_mode TEXT := COALESCE(p_payload->>'mode', 'admit');
  v_uploaded_by UUID := NULLIF(p_payload->>'uploaded_by', '')::UUID;
  v_orig_filename TEXT := COALESCE(NULLIF(p_payload->>'original_filename', ''), 'corpus.zip');
  v_dataset_name TEXT := COALESCE(NULLIF(p_payload->>'dataset_name', ''), 'default-corpus');
  v_model_version TEXT := COALESCE(NULLIF(p_payload->>'model_version', ''), 'v1.0');
  v_format_version TEXT := NULLIF(trim(p_payload->>'format_version'), '');
  v_r12_summary JSONB := CASE
    WHEN jsonb_typeof(p_payload->'r12_summary') = 'object' THEN p_payload->'r12_summary'
    ELSE NULL::JSONB
  END;
  v_storage_path TEXT := p_payload->>'storage_path';
  v_orig_storage_path TEXT := p_payload->>'original_storage_path';
  v_cand_storage_path TEXT := p_payload->>'candidate_storage_path';
  v_file_size BIGINT := COALESCE((p_payload->>'file_size_bytes')::BIGINT, 0);
  v_upload_batch_uuid UUID := COALESCE(NULLIF(p_payload->>'upload_batch_uuid', '')::UUID, gen_random_uuid());
  v_raw_batch_uuid_present BOOLEAN := NULLIF(trim(COALESCE(p_payload->>'upload_batch_uuid', '')), '') IS NOT NULL;
  v_effective_v21_batch TEXT;
  v_case_raw_hashes TEXT[];
  v_index_status TEXT;
  v_existing RECORD;
  v_dup_case RECORD;
  v_case JSONB;
  v_key TEXT;
  v_role JSONB;
  v_role_conflict INT;
  v_seq BIGINT := NULLIF(p_payload->>'published_corpus_seq', '')::BIGINT;
  v_upload_id UUID := NULL;
  v_event_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  v_effective_v21_batch := NULLIF(
    CASE
      WHEN v_batch_id IS NOT NULL AND trim(v_batch_id) <> ''
           AND (NOT v_raw_batch_uuid_present OR trim(v_batch_id) <> v_upload_batch_uuid::TEXT)
      THEN trim(v_batch_id)
      ELSE NULL
    END,
    ''
  );

  SELECT NULLIF(
    ARRAY(
      SELECT DISTINCT h
      FROM (
        SELECT NULLIF(lower(trim(x)), '') AS h
        FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(p_payload->'case_raw_hashes') = 'array' THEN p_payload->'case_raw_hashes' ELSE '[]'::JSONB END
        ) AS x
        UNION ALL
        SELECT NULLIF(lower(trim(c->>'raw_sha256')), '') AS h
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(p_payload->'cases') = 'array' THEN p_payload->'cases' ELSE '[]'::JSONB END
        ) AS c
      ) s
      WHERE h IS NOT NULL
    ),
    ARRAY[]::TEXT[]
  )
  INTO v_case_raw_hashes;

  SELECT index_status INTO v_index_status
  FROM public.corpus_reconciliation_state
  WHERE id = 'primary';

  IF v_mode = 'admit' AND COALESCE(v_index_status, 'partial') <> 'ready' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'http_status', 503,
      'code', 'index_incomplete',
      'message', 'Index scan is partial or stale; publication is withheld until reconciliation completes.'
    );
  END IF;

  -- Check idempotency or identity conflict
  SELECT batch_id, source_sha256, projection_hash, receipt, published_corpus_seq, decision, code
  INTO v_existing
  FROM public.corpus_index_batches
  WHERE (batch_id = v_batch_id OR source_sha256 = v_source_sha)
    AND indexed_active = true
  LIMIT 1;

  IF FOUND THEN
    IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
      UPDATE public.corpus_uploads
      SET
        sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
        content_sha256 = COALESCE(content_sha256, v_content_sha),
        v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
        v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
        format_version = COALESCE(format_version, v_format_version),
        r12_summary = COALESCE(r12_summary, v_r12_summary)
      WHERE is_trashed = false
        AND status <> 'failed'
        AND (
          (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
          OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
        )
        AND (
          sha256 IS NULL
          OR content_sha256 IS NULL
          OR v21_batch_id IS NULL
          OR v21_case_raw_hashes IS NULL
          OR (v_format_version IS NOT NULL AND format_version IS NULL)
          OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
        );
    END IF;

    IF v_existing.batch_id = v_batch_id
       AND v_existing.source_sha256 = v_source_sha
       AND v_existing.projection_hash = v_projection THEN
      RETURN jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'http_status', 200,
        'code', 'already_indexed',
        'corpus_seq', v_existing.published_corpus_seq,
        'receipt', v_existing.receipt
      );
    ELSE
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'identity_conflict',
        'message', 'Batch ID or archive digest conflicts with a previously registered archive.'
      );
    END IF;
  END IF;

  -- Re-check exact duplicate inside transaction lock to block simultaneous duplicate copies
  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    SELECT cid, batch_id INTO v_dup_case
    FROM public.corpus_index_cases c
    WHERE c.cid = v_case->>'cid'
       OR c.raw_sha256 = v_case->>'raw_sha256'
       OR c.norm_sha256 = v_case->>'norm_sha256'
    LIMIT 1;

    IF FOUND THEN
      IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
        UPDATE public.corpus_uploads
        SET
          sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
          content_sha256 = COALESCE(content_sha256, v_content_sha),
          v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
          v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
          format_version = COALESCE(format_version, v_format_version),
          r12_summary = COALESCE(r12_summary, v_r12_summary)
        WHERE is_trashed = false
          AND status <> 'failed'
          AND (
            (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
            OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
          )
          AND (
            sha256 IS NULL
            OR content_sha256 IS NULL
            OR v21_batch_id IS NULL
            OR v21_case_raw_hashes IS NULL
            OR (v_format_version IS NOT NULL AND format_version IS NULL)
            OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
          );
      END IF;

      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'repeated_workflow',
        'colliding_case_id', v_case->>'cid',
        'existing_case_id', v_dup_case.cid,
        'existing_batch_id', v_dup_case.batch_id
      );
    END IF;
  END LOOP;

  -- Re-check deterministic EXTRACT/TRACE target conflicts under lock
  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    SELECT COUNT(*) INTO v_role_conflict
    FROM public.corpus_role_targets rt
    WHERE rt.input_sha256 = v_role->>'input_sha256'
      AND rt.target_sha256 <> v_role->>'target_sha256';

    IF v_role_conflict > 0 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 422,
        'code', 'conflicting_role_targets',
        'input_sha256', v_role->>'input_sha256'
      );
    END IF;
  END LOOP;

  IF v_mode = 'admit' THEN
    INSERT INTO public.corpus_uploads (
      batch_id,
      uploaded_by,
      original_filename,
      storage_path,
      file_size_bytes,
      sha256,
      content_sha256,
      v21_batch_id,
      v21_case_raw_hashes,
      format_version,
      r12_summary,
      mime_type,
      dataset_name,
      model_version,
      status
    )
    VALUES (
      v_upload_batch_uuid,
      v_uploaded_by,
      v_orig_filename,
      v_storage_path,
      v_file_size,
      COALESCE(v_candidate_sha, v_source_sha),
      v_content_sha,
      v_effective_v21_batch,
      v_case_raw_hashes,
      v_format_version,
      v_r12_summary,
      'application/zip',
      v_dataset_name,
      v_model_version,
      'queued'
    )
    RETURNING id, corpus_seq INTO v_upload_id, v_seq;

    v_storage_path := public.canonical_corpus_storage_path(v_uploaded_by, v_seq);
    UPDATE public.corpus_uploads
    SET storage_path = v_storage_path
    WHERE id = v_upload_id;
  ELSIF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
    UPDATE public.corpus_uploads
    SET
      sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
      content_sha256 = COALESCE(content_sha256, v_content_sha),
      v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
      v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
      format_version = COALESCE(format_version, v_format_version),
      r12_summary = COALESCE(r12_summary, v_r12_summary)
    WHERE is_trashed = false
      AND status <> 'failed'
      AND (
        (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
        OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
      )
      AND (
        sha256 IS NULL
        OR content_sha256 IS NULL
        OR v21_batch_id IS NULL
        OR v21_case_raw_hashes IS NULL
        OR (v_format_version IS NOT NULL AND format_version IS NULL)
        OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
      );
  END IF;

  INSERT INTO public.corpus_index_batches (
    batch_id,
    uploaded_by,
    original_filename,
    source_sha256,
    candidate_sha256,
    original_storage_path,
    candidate_storage_path,
    partition,
    mode,
    decision,
    code,
    projection_hash,
    case_count,
    role_row_count,
    events,
    receipt,
    published_corpus_seq,
    indexed_active
  )
  VALUES (
    v_batch_id,
    v_uploaded_by,
    v_orig_filename,
    v_source_sha,
    v_candidate_sha,
    v_orig_storage_path,
    COALESCE(v_storage_path, v_cand_storage_path),
    'train',
    v_mode,
    'PASS',
    CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    v_projection,
    COALESCE((p_payload->>'case_count')::INT, 0),
    COALESCE((p_payload->>'role_row_count')::INT, 0),
    COALESCE(p_payload->'events', '[]'::JSONB),
    jsonb_set(
      COALESCE(p_payload->'receipt', '{}'::JSONB),
      '{corpus_seq}',
      COALESCE(to_jsonb(v_seq), 'null'::JSONB),
      true
    ),
    v_seq,
    true
  );

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_index_cases (
      cid, batch_id, root_cid, is_root, variant_relation,
      track, language, difficulty, family, domain,
      keywords, novelty_signals, raw_sha256, norm_sha256, view_json
    )
    VALUES (
      v_case->>'cid',
      v_batch_id,
      v_case->>'root_cid',
      COALESCE((v_case->>'is_root')::BOOLEAN, true),
      COALESCE(v_case->>'variant_relation', 'primary'),
      COALESCE(v_case->>'track', 'unspecified'),
      COALESCE(v_case->>'language', 'unspecified'),
      COALESCE(v_case->>'difficulty', 'unspecified'),
      COALESCE(v_case->>'family', 'unspecified'),
      COALESCE(v_case->>'domain', 'unspecified'),
      COALESCE(v_case->'keywords', '[]'::JSONB),
      COALESCE(v_case->'novelty_signals', '{}'::JSONB),
      v_case->>'raw_sha256',
      v_case->>'norm_sha256',
      COALESCE(v_case->'view_json', '{}'::JSONB)
    );

    FOR v_key IN SELECT jsonb_array_elements_text(COALESCE(v_case->'keys', '[]'::JSONB))
    LOOP
      INSERT INTO public.corpus_index_keys (key, cid)
      VALUES (v_key, v_case->>'cid')
      ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;

  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_role_targets (
      input_sha256, target_sha256, batch_id, case_id, row_id, operation
    )
    VALUES (
      v_role->>'input_sha256',
      v_role->>'target_sha256',
      v_batch_id,
      v_role->>'case_id',
      v_role->>'row_id',
      v_role->>'operation'
    )
    ON CONFLICT DO NOTHING;
  END LOOP;

  INSERT INTO public.corpus_intake_events (
    batch_id, event_type, actor_id, source_sha256, payload
  )
  VALUES (
    v_batch_id,
    CASE WHEN v_mode = 'baseline' THEN 'baseline_indexed' ELSE 'candidate_committed' END,
    v_uploaded_by,
    v_source_sha,
    jsonb_build_object('corpus_seq', v_seq, 'candidate_sha256', v_candidate_sha)
  )
  RETURNING event_id INTO v_event_id;

  UPDATE public.corpus_reconciliation_state
  SET
    indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
    last_reconciled_at = now()
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'http_status', CASE WHEN v_mode = 'baseline' THEN 200 ELSE 201 END,
    'code', CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    'upload_id', v_upload_id,
    'corpus_seq', v_seq,
    'storage_path', v_storage_path,
    'event_id', v_event_id
  );
END;
$function$;


-- ============================================================================
-- 18. Automated Upload Failure Diagnostics Pipeline (Web, CLI, and Server)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.upload_diagnostics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint TEXT NOT NULL CHECK (char_length(fingerprint) BETWEEN 6 AND 128),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contributor_name TEXT NOT NULL DEFAULT 'Member' CHECK (char_length(contributor_name) <= 160),
  contributor_email TEXT CHECK (contributor_email IS NULL OR char_length(contributor_email) <= 256),
  source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'cli', 'server')),
  stage TEXT NOT NULL CHECK (
    stage IN ('prepare', 'preflight', 'storage', 'db_commit', 'finalize', 'cli_upload')
  ),
  error_code TEXT CHECK (error_code IS NULL OR char_length(error_code) <= 80),
  file_name TEXT NOT NULL DEFAULT 'corpus.zip' CHECK (char_length(file_name) <= 260),
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  file_sha256 TEXT CHECK (file_sha256 IS NULL OR char_length(file_sha256) <= 128),
  batch_id TEXT CHECK (batch_id IS NULL OR char_length(batch_id) <= 128),
  case_id TEXT CHECK (case_id IS NULL OR char_length(case_id) <= 128),
  error_message TEXT NOT NULL CHECK (
    char_length(trim(error_message)) >= 1 AND char_length(error_message) <= 4000
  ),
  failed_count INTEGER NOT NULL DEFAULT 1 CHECK (failed_count >= 1),
  occurrence_count INTEGER NOT NULL DEFAULT 1 CHECK (occurrence_count >= 1),
  sample_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  diagnostics JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'ignored')),
  resolution_note TEXT CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 1000),
  resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_upload_diagnostics_status_last_seen
  ON public.upload_diagnostics (status, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_upload_diagnostics_user_last_seen
  ON public.upload_diagnostics (user_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_upload_diagnostics_resolved_by
  ON public.upload_diagnostics (resolved_by)
  WHERE resolved_by IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_upload_diagnostics_open_user_fingerprint
  ON public.upload_diagnostics (user_id, fingerprint)
  WHERE status = 'open';

CREATE OR REPLACE FUNCTION public.touch_upload_diagnostics_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_upload_diagnostics_updated_at
  BEFORE UPDATE ON public.upload_diagnostics
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_upload_diagnostics_updated_at();

CREATE OR REPLACE FUNCTION public.upsert_upload_diagnostic(
  p_fingerprint TEXT,
  p_user_id UUID,
  p_contributor_name TEXT,
  p_contributor_email TEXT,
  p_source TEXT,
  p_stage TEXT,
  p_error_code TEXT,
  p_file_name TEXT,
  p_file_size_bytes BIGINT,
  p_file_sha256 TEXT,
  p_batch_id TEXT,
  p_case_id TEXT,
  p_error_message TEXT,
  p_failed_count INTEGER DEFAULT 1,
  p_sample_items JSONB DEFAULT '[]'::jsonb,
  p_diagnostics JSONB DEFAULT '{}'::jsonb
)
RETURNS public.upload_diagnostics
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.upload_diagnostics;
  v_failed_inc INTEGER := GREATEST(COALESCE(p_failed_count, 1), 1);
BEGIN
  INSERT INTO public.upload_diagnostics (
    fingerprint,
    user_id,
    contributor_name,
    contributor_email,
    source,
    stage,
    error_code,
    file_name,
    file_size_bytes,
    file_sha256,
    batch_id,
    case_id,
    error_message,
    failed_count,
    occurrence_count,
    sample_items,
    diagnostics,
    status,
    first_seen_at,
    last_seen_at
  )
  VALUES (
    p_fingerprint,
    p_user_id,
    COALESCE(NULLIF(trim(p_contributor_name), ''), 'Member'),
    NULLIF(trim(p_contributor_email), ''),
    p_source,
    p_stage,
    NULLIF(trim(p_error_code), ''),
    COALESCE(NULLIF(trim(p_file_name), ''), 'corpus.zip'),
    p_file_size_bytes,
    NULLIF(trim(p_file_sha256), ''),
    NULLIF(trim(p_batch_id), ''),
    NULLIF(trim(p_case_id), ''),
    p_error_message,
    v_failed_inc,
    1,
    COALESCE(p_sample_items, '[]'::jsonb),
    COALESCE(p_diagnostics, '{}'::jsonb),
    'open',
    now(),
    now()
  )
  ON CONFLICT (user_id, fingerprint) WHERE status = 'open'
  DO UPDATE SET
    contributor_name = COALESCE(NULLIF(trim(EXCLUDED.contributor_name), ''), public.upload_diagnostics.contributor_name),
    contributor_email = COALESCE(EXCLUDED.contributor_email, public.upload_diagnostics.contributor_email),
    source = EXCLUDED.source,
    stage = EXCLUDED.stage,
    error_code = COALESCE(EXCLUDED.error_code, public.upload_diagnostics.error_code),
    file_name = COALESCE(NULLIF(trim(EXCLUDED.file_name), ''), public.upload_diagnostics.file_name),
    file_size_bytes = COALESCE(EXCLUDED.file_size_bytes, public.upload_diagnostics.file_size_bytes),
    file_sha256 = COALESCE(EXCLUDED.file_sha256, public.upload_diagnostics.file_sha256),
    batch_id = COALESCE(EXCLUDED.batch_id, public.upload_diagnostics.batch_id),
    case_id = COALESCE(EXCLUDED.case_id, public.upload_diagnostics.case_id),
    error_message = EXCLUDED.error_message,
    failed_count = public.upload_diagnostics.failed_count + v_failed_inc,
    occurrence_count = public.upload_diagnostics.occurrence_count + 1,
    sample_items = CASE
      WHEN jsonb_array_length(COALESCE(EXCLUDED.sample_items, '[]'::jsonb)) > 0
        THEN EXCLUDED.sample_items
      ELSE public.upload_diagnostics.sample_items
    END,
    diagnostics = public.upload_diagnostics.diagnostics || COALESCE(EXCLUDED.diagnostics, '{}'::jsonb),
    last_seen_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_upload_diagnostic(
  TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_upload_diagnostic(
  TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB
) TO service_role;

ALTER TABLE public.upload_diagnostics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.upload_diagnostics FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.upload_diagnostics TO authenticated;
GRANT ALL ON TABLE public.upload_diagnostics TO service_role;

DROP POLICY IF EXISTS "Admins read all upload diagnostics or contributors read own" ON public.upload_diagnostics;
CREATE POLICY "Admins read all upload diagnostics or contributors read own"
  ON public.upload_diagnostics
  FOR SELECT
  TO authenticated
  USING (
    (select private.is_current_user_admin())
    OR (select auth.uid()) = user_id
  );

DROP POLICY IF EXISTS "Contributors insert own open upload diagnostics" ON public.upload_diagnostics;
CREATE POLICY "Contributors insert own open upload diagnostics"
  ON public.upload_diagnostics
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = user_id
    AND status = 'open'
    AND resolved_by IS NULL
    AND resolved_at IS NULL
  );

DROP POLICY IF EXISTS "Admins manage upload diagnostics" ON public.upload_diagnostics;
CREATE POLICY "Admins manage upload diagnostics"
  ON public.upload_diagnostics
  FOR UPDATE
  TO authenticated
  USING ((select private.is_current_user_admin()))
  WITH CHECK ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins delete upload diagnostics" ON public.upload_diagnostics;
CREATE POLICY "Admins delete upload diagnostics"
  ON public.upload_diagnostics
  FOR DELETE
  TO authenticated
  USING ((select private.is_current_user_admin()));

ALTER TABLE public.upload_diagnostics REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'upload_diagnostics'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.upload_diagnostics;
  END IF;
END $$;


-- ============================================================================
-- 19. Instant Browser Upload Failure Capture RPC (No Edge Cold-Start Wait)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.report_own_upload_diagnostic(
  p_fingerprint TEXT,
  p_source TEXT,
  p_stage TEXT,
  p_error_code TEXT,
  p_file_name TEXT,
  p_file_size_bytes BIGINT,
  p_file_sha256 TEXT,
  p_batch_id TEXT,
  p_case_id TEXT,
  p_error_message TEXT,
  p_failed_count INTEGER DEFAULT 1,
  p_sample_items JSONB DEFAULT '[]'::jsonb,
  p_diagnostics JSONB DEFAULT '{}'::jsonb
)
RETURNS public.upload_diagnostics
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (select auth.uid());
  v_name TEXT := 'Member';
  v_email TEXT := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to report upload diagnostics'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    COALESCE(NULLIF(trim(full_name), ''), 'Member'),
    NULLIF(trim(email), '')
  INTO v_name, v_email
  FROM public.profiles
  WHERE id = v_uid;

  RETURN public.upsert_upload_diagnostic(
    p_fingerprint,
    v_uid,
    COALESCE(v_name, 'Member'),
    v_email,
    COALESCE(NULLIF(trim(p_source), ''), 'web'),
    COALESCE(NULLIF(trim(p_stage), ''), 'preflight'),
    p_error_code,
    COALESCE(NULLIF(trim(p_file_name), ''), 'corpus.zip'),
    p_file_size_bytes,
    p_file_sha256,
    p_batch_id,
    p_case_id,
    p_error_message,
    COALESCE(p_failed_count, 1),
    COALESCE(p_sample_items, '[]'::jsonb),
    COALESCE(p_diagnostics, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_own_upload_diagnostic(
  TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_own_upload_diagnostic(
  TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB
) TO authenticated, service_role;



-- ============================================================================
-- 20. Permanent Storage Integrity Guards & Stage-First Commit Consistency
-- ============================================================================

CREATE OR REPLACE FUNCTION public.verify_corpus_upload_storage_object()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_obj_size BIGINT;
BEGIN
  IF COALESCE(current_setting('craftly.bypass_storage_check', true), 'off') = 'on' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.is_trashed, false) = false
     AND NEW.status <> 'failed'
     AND NEW.storage_path IS NOT NULL
  THEN
    SELECT NULLIF(o.metadata->>'size', '')::BIGINT
    INTO v_obj_size
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.name = NEW.storage_path
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Storage object missing in corpus-archives for storage_path=%', NEW.storage_path
        USING ERRCODE = '23514';
    END IF;

    IF v_obj_size IS NOT NULL
       AND COALESCE(NEW.file_size_bytes, 0) > 0
       AND v_obj_size <> NEW.file_size_bytes
    THEN
      RAISE EXCEPTION 'Storage object size mismatch in corpus-archives (% != %) for storage_path=%',
        v_obj_size, NEW.file_size_bytes, NEW.storage_path
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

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

CREATE OR REPLACE FUNCTION public.submit_corpus_uploads_batch(p_items jsonb)
RETURNS TABLE(item_id text, status text, reason text, upload_id uuid, corpus_seq integer, storage_path text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET statement_timeout = '45s'
AS $$
DECLARE
  v_caller_uid UUID := (SELECT auth.uid());
  v_is_service BOOLEAN :=
    COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin', 'service_role');
  v_base_seq BIGINT := 0;

  v_dup_ids TEXT[] := ARRAY[]::TEXT[];
  v_dup_reasons TEXT[] := ARRAY[]::TEXT[];

  v_seen_shas TEXT[] := ARRAY[]::TEXT[];
  v_seen_contents TEXT[] := ARRAY[]::TEXT[];
  v_seen_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_seen_case_hashes TEXT[] := ARRAY[]::TEXT[];

  v_late_shas TEXT[] := ARRAY[]::TEXT[];
  v_late_contents TEXT[] := ARRAY[]::TEXT[];
  v_late_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_late_case_hashes TEXT[] := ARRAY[]::TEXT[];

  v_out_ids TEXT[] := ARRAY[]::TEXT[];
  v_out_statuses TEXT[] := ARRAY[]::TEXT[];
  v_out_reasons TEXT[] := ARRAY[]::TEXT[];
  v_out_upload_ids UUID[] := ARRAY[]::UUID[];
  v_out_seqs INTEGER[] := ARRAY[]::INTEGER[];
  v_out_paths TEXT[] := ARRAY[]::TEXT[];

  v_ins_idx INT[] := ARRAY[]::INT[];
  v_ins_upload_ids UUID[] := ARRAY[]::UUID[];
  v_ins_batch_uuids UUID[] := ARRAY[]::UUID[];
  v_ins_owners UUID[] := ARRAY[]::UUID[];
  v_ins_filenames TEXT[] := ARRAY[]::TEXT[];
  v_ins_paths TEXT[] := ARRAY[]::TEXT[];
  v_ins_sizes BIGINT[] := ARRAY[]::BIGINT[];
  v_ins_shas TEXT[] := ARRAY[]::TEXT[];
  v_ins_contents TEXT[] := ARRAY[]::TEXT[];
  v_ins_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_ins_case_json JSONB[] := ARRAY[]::JSONB[];
  v_ins_mimes TEXT[] := ARRAY[]::TEXT[];
  v_ins_datasets TEXT[] := ARRAY[]::TEXT[];
  v_ins_models TEXT[] := ARRAY[]::TEXT[];
  v_ins_format_versions TEXT[] := ARRAY[]::TEXT[];
  v_ins_r12_summaries JSONB[] := ARRAY[]::JSONB[];

  v_final_idx INT[] := ARRAY[]::INT[];
  v_final_upload_ids UUID[] := ARRAY[]::UUID[];
  v_final_batch_uuids UUID[] := ARRAY[]::UUID[];
  v_final_owners UUID[] := ARRAY[]::UUID[];
  v_final_filenames TEXT[] := ARRAY[]::TEXT[];
  v_final_paths TEXT[] := ARRAY[]::TEXT[];
  v_final_sizes BIGINT[] := ARRAY[]::BIGINT[];
  v_final_shas TEXT[] := ARRAY[]::TEXT[];
  v_final_contents TEXT[] := ARRAY[]::TEXT[];
  v_final_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_final_case_json JSONB[] := ARRAY[]::JSONB[];
  v_final_mimes TEXT[] := ARRAY[]::TEXT[];
  v_final_datasets TEXT[] := ARRAY[]::TEXT[];
  v_final_models TEXT[] := ARRAY[]::TEXT[];
  v_final_format_versions TEXT[] := ARRAY[]::TEXT[];
  v_final_r12_summaries JSONB[] := ARRAY[]::JSONB[];
  v_final_seqs INTEGER[] := ARRAY[]::INTEGER[];

  v_rec RECORD;
  v_pos INT;
  v_dup_pos INT;
  v_next_seq INT := 0;
  v_uid_new UUID;
  v_case_arr TEXT[];
  v_late_reason TEXT;
  v_obj_size BIGINT;
BEGIN
  IF v_caller_uid IS NULL AND NOT v_is_service THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  SELECT
    COALESCE(array_agg(d.item_id), ARRAY[]::TEXT[]),
    COALESCE(array_agg(d.reason), ARRAY[]::TEXT[])
  INTO v_dup_ids, v_dup_reasons
  FROM public.check_corpus_duplicates_batch(
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', t2.elem->>'id',
            'sha256', t2.elem->>'sha256',
            'content_sha256', t2.elem->>'content_sha256',
            'batch_id', t2.elem->>'v21_batch_id',
            'case_raw_hashes', COALESCE(t2.elem->'case_raw_hashes', '[]'::jsonb),
            'case_ids', COALESCE(t2.elem->'case_ids', '[]'::jsonb)
          )
          ORDER BY t2.ord2
        )
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t2(elem, ord2)
        WHERE t2.ord2 <= 100
      ),
      '[]'::JSONB
    )
  ) d
  WHERE d.is_duplicate = true;

  FOR v_rec IN
    SELECT
      t.ord::INT AS ord,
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
      COALESCE(NULLIF(trim(t.elem->>'model_version'), ''), 'v1.0') AS model_version,
      NULLIF(trim(t.elem->>'format_version'), '') AS format_version,
      CASE
        WHEN jsonb_typeof(t.elem->'r12_summary') = 'object' THEN t.elem->'r12_summary'
        ELSE NULL::JSONB
      END AS r12_summary
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
    WHERE t.ord <= 100
    ORDER BY t.ord
  LOOP
    v_out_ids := array_append(v_out_ids, v_rec.item_id);
    v_out_paths := array_append(v_out_paths, v_rec.storage_path);
    v_pos := array_length(v_out_ids, 1);

    IF v_rec.owner_uid IS NULL OR v_rec.storage_path IS NULL OR v_rec.batch_uuid IS NULL THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Invalid upload metadata');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF NOT v_is_service AND (
      left(v_rec.storage_path, length(v_rec.owner_uid::TEXT) + 1) <> v_rec.owner_uid::TEXT || '/'
      OR position('..' IN v_rec.storage_path) > 0
    ) THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Forbidden storage path');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.file_size_bytes <= 0 OR v_rec.file_size_bytes > 5242880 THEN
      v_out_statuses := array_append(v_out_statuses, 'rejected_size');
      v_out_reasons := array_append(v_out_reasons, 'Exceeds 5 MB limit');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    v_dup_pos := array_position(v_dup_ids, v_rec.item_id);
    IF v_dup_pos IS NOT NULL THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, v_dup_reasons[v_dup_pos]);
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL AND v_rec.sha256 = ANY(v_seen_shas) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate file content (SHA-256)');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.content_sha256 IS NOT NULL AND v_rec.content_sha256 = ANY(v_seen_contents) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate inner archive data (matching ZIP contents)');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.v21_batch_id IS NOT NULL AND v_rec.v21_batch_id = ANY(v_seen_v21_batches) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate batch ID in submission');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF array_length(v_rec.case_raw_hashes, 1) > 0 AND v_rec.case_raw_hashes && v_seen_case_hashes THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate inner corpus case data in batch');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    SELECT NULLIF(o.metadata->>'size', '')::BIGINT
    INTO v_obj_size
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.name = v_rec.storage_path
    LIMIT 1;

    IF NOT FOUND THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Staged storage file missing — retry upload');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_obj_size IS NOT NULL AND v_obj_size <> v_rec.file_size_bytes THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Staged storage file size mismatch — retry upload');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL THEN v_seen_shas := array_append(v_seen_shas, v_rec.sha256); END IF;
    IF v_rec.content_sha256 IS NOT NULL THEN v_seen_contents := array_append(v_seen_contents, v_rec.content_sha256); END IF;
    IF v_rec.v21_batch_id IS NOT NULL THEN v_seen_v21_batches := array_append(v_seen_v21_batches, v_rec.v21_batch_id); END IF;
    IF array_length(v_rec.case_raw_hashes, 1) > 0 THEN v_seen_case_hashes := v_seen_case_hashes || v_rec.case_raw_hashes; END IF;

    v_uid_new := gen_random_uuid();
    v_out_statuses := array_append(v_out_statuses, 'pending');
    v_out_reasons := array_append(v_out_reasons, NULL::TEXT);
    v_out_upload_ids := array_append(v_out_upload_ids, v_uid_new);
    v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);

    v_ins_idx := array_append(v_ins_idx, v_pos);
    v_ins_upload_ids := array_append(v_ins_upload_ids, v_uid_new);
    v_ins_batch_uuids := array_append(v_ins_batch_uuids, v_rec.batch_uuid);
    v_ins_owners := array_append(v_ins_owners, v_rec.owner_uid);
    v_ins_filenames := array_append(v_ins_filenames, v_rec.original_filename);
    v_ins_paths := array_append(v_ins_paths, v_rec.storage_path);
    v_ins_sizes := array_append(v_ins_sizes, v_rec.file_size_bytes);
    v_ins_shas := array_append(v_ins_shas, v_rec.sha256);
    v_ins_contents := array_append(v_ins_contents, v_rec.content_sha256);
    v_ins_v21_batches := array_append(v_ins_v21_batches, v_rec.v21_batch_id);
    v_ins_case_json := array_append(v_ins_case_json, to_jsonb(NULLIF(v_rec.case_raw_hashes, ARRAY[]::TEXT[])));
    v_ins_mimes := array_append(v_ins_mimes, v_rec.mime_type);
    v_ins_datasets := array_append(v_ins_datasets, v_rec.dataset_name);
    v_ins_models := array_append(v_ins_models, v_rec.model_version);
    v_ins_format_versions := array_append(v_ins_format_versions, v_rec.format_version);
    v_ins_r12_summaries := array_append(v_ins_r12_summaries, v_rec.r12_summary);
  END LOOP;

  IF COALESCE(array_length(v_ins_idx, 1), 0) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

    IF COALESCE(array_length(v_seen_shas, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.sha256), ARRAY[]::TEXT[]) INTO v_late_shas
      FROM public.corpus_uploads u WHERE u.sha256 = ANY(v_seen_shas) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_contents, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.content_sha256), ARRAY[]::TEXT[]) INTO v_late_contents
      FROM public.corpus_uploads u WHERE u.content_sha256 = ANY(v_seen_contents) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_v21_batches, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.v21_batch_id), ARRAY[]::TEXT[]) INTO v_late_v21_batches
      FROM public.corpus_uploads u WHERE u.v21_batch_id = ANY(v_seen_v21_batches) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_case_hashes, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT h), ARRAY[]::TEXT[]) INTO v_late_case_hashes
      FROM public.corpus_uploads u, LATERAL unnest(u.v21_case_raw_hashes) h
      WHERE u.v21_case_raw_hashes && v_seen_case_hashes AND NOT u.is_trashed AND u.status <> 'failed' AND h = ANY(v_seen_case_hashes);
    END IF;

    SELECT public.corpus_seq_issued_max() INTO v_base_seq;

    FOR i IN 1 .. array_length(v_ins_idx, 1) LOOP
      v_pos := v_ins_idx[i];
      v_case_arr := CASE WHEN v_ins_case_json[i] IS NULL OR jsonb_typeof(v_ins_case_json[i]) <> 'array' THEN ARRAY[]::TEXT[] ELSE ARRAY(SELECT jsonb_array_elements_text(v_ins_case_json[i])) END;
      v_late_reason := NULL;

      IF v_ins_shas[i] IS NOT NULL AND v_ins_shas[i] = ANY(v_late_shas) THEN
        v_late_reason := 'Already uploaded (exact file match)';
      ELSIF v_ins_contents[i] IS NOT NULL AND v_ins_contents[i] = ANY(v_late_contents) THEN
        v_late_reason := 'Already uploaded (identical inner archive data)';
      ELSIF v_ins_v21_batches[i] IS NOT NULL AND v_ins_v21_batches[i] = ANY(v_late_v21_batches) THEN
        v_late_reason := 'Already uploaded (duplicate batch ID)';
      ELSIF array_length(v_case_arr, 1) > 0 AND v_case_arr && v_late_case_hashes THEN
        v_late_reason := 'Already uploaded (identical inner corpus case data)';
      END IF;

      IF v_late_reason IS NOT NULL THEN
        v_out_statuses[v_pos] := 'skipped_duplicate';
        v_out_reasons[v_pos] := v_late_reason;
        v_out_upload_ids[v_pos] := NULL;
        v_out_seqs[v_pos] := NULL;
      ELSE
        v_next_seq := v_next_seq + 1;
        v_out_statuses[v_pos] := 'uploaded';
        v_out_seqs[v_pos] := (v_base_seq + v_next_seq)::INTEGER;

        v_final_idx := array_append(v_final_idx, v_pos);
        v_final_upload_ids := array_append(v_final_upload_ids, v_ins_upload_ids[i]);
        v_final_batch_uuids := array_append(v_final_batch_uuids, v_ins_batch_uuids[i]);
        v_final_owners := array_append(v_final_owners, v_ins_owners[i]);
        v_final_filenames := array_append(v_final_filenames, v_ins_filenames[i]);
        v_final_paths := array_append(v_final_paths, v_ins_paths[i]);
        v_final_sizes := array_append(v_final_sizes, v_ins_sizes[i]);
        v_final_shas := array_append(v_final_shas, v_ins_shas[i]);
        v_final_contents := array_append(v_final_contents, v_ins_contents[i]);
        v_final_v21_batches := array_append(v_final_v21_batches, v_ins_v21_batches[i]);
        v_final_case_json := array_append(v_final_case_json, v_ins_case_json[i]);
        v_final_mimes := array_append(v_final_mimes, v_ins_mimes[i]);
        v_final_datasets := array_append(v_final_datasets, v_ins_datasets[i]);
        v_final_models := array_append(v_final_models, v_ins_models[i]);
        v_final_format_versions := array_append(v_final_format_versions, v_ins_format_versions[i]);
        v_final_r12_summaries := array_append(v_final_r12_summaries, v_ins_r12_summaries[i]);
        v_final_seqs := array_append(v_final_seqs, v_out_seqs[v_pos]);
      END IF;
    END LOOP;

    IF COALESCE(array_length(v_final_idx, 1), 0) > 0 THEN
      PERFORM set_config('craftly.batch_assigning_seq', 'on', true);

      INSERT INTO public.corpus_uploads (
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, v21_case_raw_hashes,
        mime_type, dataset_name, model_version, format_version, r12_summary, status, corpus_seq
      )
      SELECT
        u.id,
        u.batch_id,
        u.uploaded_by,
        u.original_filename,
        u.storage_path,
        u.file_size_bytes,
        u.sha256,
        u.content_sha256,
        u.v21_batch_id,
        CASE WHEN u.case_json IS NULL OR jsonb_typeof(u.case_json) <> 'array' THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(u.case_json)) END,
        u.mime_type,
        u.dataset_name,
        u.model_version,
        u.format_version,
        u.r12_summary,
        'queued',
        u.corpus_seq
      FROM unnest(
        v_final_upload_ids, v_final_batch_uuids, v_final_owners, v_final_filenames,
        v_final_paths, v_final_sizes, v_final_shas, v_final_contents,
        v_final_v21_batches, v_final_case_json, v_final_mimes, v_final_datasets,
        v_final_models, v_final_format_versions, v_final_r12_summaries, v_final_seqs
      ) AS u(
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, case_json, mime_type, dataset_name, model_version, format_version, r12_summary, corpus_seq
      );
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    o.item_id,
    o.status,
    o.reason,
    o.upload_id,
    o.corpus_seq,
    o.storage_path
  FROM unnest(v_out_ids, v_out_statuses, v_out_reasons, v_out_upload_ids, v_out_seqs, v_out_paths)
    WITH ORDINALITY AS o(item_id, status, reason, upload_id, corpus_seq, storage_path, ord)
  ORDER BY o.ord;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_corpus_uploads_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_corpus_uploads_batch(JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.commit_screened_corpus_batch(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_batch_id TEXT := p_payload->>'batch_id';
  v_source_sha TEXT := p_payload->>'source_sha256';
  v_candidate_sha TEXT := p_payload->>'candidate_sha256';
  v_content_sha TEXT := NULLIF(lower(trim(p_payload->>'content_sha256')), '');
  v_projection TEXT := p_payload->>'projection_hash';
  v_mode TEXT := COALESCE(p_payload->>'mode', 'admit');
  v_uploaded_by UUID := NULLIF(p_payload->>'uploaded_by', '')::UUID;
  v_orig_filename TEXT := COALESCE(NULLIF(p_payload->>'original_filename', ''), 'corpus.zip');
  v_dataset_name TEXT := COALESCE(NULLIF(p_payload->>'dataset_name', ''), 'default-corpus');
  v_model_version TEXT := COALESCE(NULLIF(p_payload->>'model_version', ''), 'v1.0');
  v_format_version TEXT := NULLIF(trim(p_payload->>'format_version'), '');
  v_r12_summary JSONB := CASE
    WHEN jsonb_typeof(p_payload->'r12_summary') = 'object' THEN p_payload->'r12_summary'
    ELSE NULL::JSONB
  END;
  v_storage_path TEXT := p_payload->>'storage_path';
  v_target_storage_path TEXT := p_payload->>'storage_path';
  v_stage_first BOOLEAN := COALESCE((p_payload->>'stage_first')::BOOLEAN, false);
  v_orig_storage_path TEXT := p_payload->>'original_storage_path';
  v_cand_storage_path TEXT := p_payload->>'candidate_storage_path';
  v_file_size BIGINT := COALESCE((p_payload->>'file_size_bytes')::BIGINT, 0);
  v_upload_batch_uuid UUID := COALESCE(NULLIF(p_payload->>'upload_batch_uuid', '')::UUID, gen_random_uuid());
  v_raw_batch_uuid_present BOOLEAN := NULLIF(trim(COALESCE(p_payload->>'upload_batch_uuid', '')), '') IS NOT NULL;
  v_effective_v21_batch TEXT;
  v_case_raw_hashes TEXT[];
  v_index_status TEXT;
  v_existing RECORD;
  v_dup_case RECORD;
  v_case JSONB;
  v_key TEXT;
  v_role JSONB;
  v_role_conflict INT;
  v_seq BIGINT := NULLIF(p_payload->>'published_corpus_seq', '')::BIGINT;
  v_upload_id UUID := NULL;
  v_event_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  v_effective_v21_batch := NULLIF(
    CASE
      WHEN v_batch_id IS NOT NULL AND trim(v_batch_id) <> ''
           AND (NOT v_raw_batch_uuid_present OR trim(v_batch_id) <> v_upload_batch_uuid::TEXT)
      THEN trim(v_batch_id)
      ELSE NULL
    END,
    ''
  );

  SELECT NULLIF(
    ARRAY(
      SELECT DISTINCT h
      FROM (
        SELECT NULLIF(lower(trim(x)), '') AS h
        FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(p_payload->'case_raw_hashes') = 'array' THEN p_payload->'case_raw_hashes' ELSE '[]'::JSONB END
        ) AS x
        UNION ALL
        SELECT NULLIF(lower(trim(c->>'raw_sha256')), '') AS h
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(p_payload->'cases') = 'array' THEN p_payload->'cases' ELSE '[]'::JSONB END
        ) AS c
      ) s
      WHERE h IS NOT NULL
    ),
    ARRAY[]::TEXT[]
  )
  INTO v_case_raw_hashes;

  SELECT index_status INTO v_index_status
  FROM public.corpus_reconciliation_state
  WHERE id = 'primary';

  IF v_mode = 'admit' AND COALESCE(v_index_status, 'partial') <> 'ready' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'http_status', 503,
      'code', 'index_incomplete',
      'message', 'Index scan is partial or stale; publication is withheld until reconciliation completes.'
    );
  END IF;

  SELECT batch_id, source_sha256, projection_hash, receipt, published_corpus_seq, decision, code
  INTO v_existing
  FROM public.corpus_index_batches
  WHERE (batch_id = v_batch_id OR source_sha256 = v_source_sha)
    AND indexed_active = true
  LIMIT 1;

  IF FOUND THEN
    IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
      UPDATE public.corpus_uploads
      SET
        sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
        content_sha256 = COALESCE(content_sha256, v_content_sha),
        v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
        v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
        format_version = COALESCE(format_version, v_format_version),
        r12_summary = COALESCE(r12_summary, v_r12_summary)
      WHERE is_trashed = false
        AND status <> 'failed'
        AND (
          (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
          OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
        )
        AND (
          sha256 IS NULL
          OR content_sha256 IS NULL
          OR v21_batch_id IS NULL
          OR v21_case_raw_hashes IS NULL
          OR (v_format_version IS NOT NULL AND format_version IS NULL)
          OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
        );
    END IF;

    IF v_existing.batch_id = v_batch_id
       AND v_existing.source_sha256 = v_source_sha
       AND v_existing.projection_hash = v_projection THEN
      RETURN jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'http_status', 200,
        'code', 'already_indexed',
        'corpus_seq', v_existing.published_corpus_seq,
        'receipt', v_existing.receipt
      );
    ELSE
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'identity_conflict',
        'message', 'Batch ID or archive digest conflicts with a previously registered archive.'
      );
    END IF;
  END IF;

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    SELECT cid, batch_id INTO v_dup_case
    FROM public.corpus_index_cases c
    WHERE c.cid = v_case->>'cid'
       OR c.raw_sha256 = v_case->>'raw_sha256'
       OR c.norm_sha256 = v_case->>'norm_sha256'
    LIMIT 1;

    IF FOUND THEN
      IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
        UPDATE public.corpus_uploads
        SET
          sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
          content_sha256 = COALESCE(content_sha256, v_content_sha),
          v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
          v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
          format_version = COALESCE(format_version, v_format_version),
          r12_summary = COALESCE(r12_summary, v_r12_summary)
        WHERE is_trashed = false
          AND status <> 'failed'
          AND (
            (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
            OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
          )
          AND (
            sha256 IS NULL
            OR content_sha256 IS NULL
            OR v21_batch_id IS NULL
            OR v21_case_raw_hashes IS NULL
            OR (v_format_version IS NOT NULL AND format_version IS NULL)
            OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
          );
      END IF;

      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'repeated_workflow',
        'colliding_case_id', v_case->>'cid',
        'existing_case_id', v_dup_case.cid,
        'existing_batch_id', v_dup_case.batch_id
      );
    END IF;
  END LOOP;

  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    SELECT COUNT(*) INTO v_role_conflict
    FROM public.corpus_role_targets rt
    WHERE rt.input_sha256 = v_role->>'input_sha256'
      AND rt.target_sha256 <> v_role->>'target_sha256';

    IF v_role_conflict > 0 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 422,
        'code', 'conflicting_role_targets',
        'input_sha256', v_role->>'input_sha256'
      );
    END IF;
  END LOOP;

  IF v_mode = 'admit' THEN
    INSERT INTO public.corpus_uploads (
      batch_id,
      uploaded_by,
      original_filename,
      storage_path,
      file_size_bytes,
      sha256,
      content_sha256,
      v21_batch_id,
      v21_case_raw_hashes,
      format_version,
      r12_summary,
      mime_type,
      dataset_name,
      model_version,
      status
    )
    VALUES (
      v_upload_batch_uuid,
      v_uploaded_by,
      v_orig_filename,
      v_storage_path,
      v_file_size,
      COALESCE(v_candidate_sha, v_source_sha),
      v_content_sha,
      v_effective_v21_batch,
      v_case_raw_hashes,
      v_format_version,
      v_r12_summary,
      'application/zip',
      v_dataset_name,
      v_model_version,
      'queued'
    )
    RETURNING id, corpus_seq INTO v_upload_id, v_seq;

    v_target_storage_path := public.canonical_corpus_storage_path(v_uploaded_by, v_seq);
    IF NOT v_stage_first THEN
      v_storage_path := v_target_storage_path;
      UPDATE public.corpus_uploads
      SET storage_path = v_storage_path
      WHERE id = v_upload_id;
    END IF;
  ELSIF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
    UPDATE public.corpus_uploads
    SET
      sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
      content_sha256 = COALESCE(content_sha256, v_content_sha),
      v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
      v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
      format_version = COALESCE(format_version, v_format_version),
      r12_summary = COALESCE(r12_summary, v_r12_summary)
    WHERE is_trashed = false
      AND status <> 'failed'
      AND (
        (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
        OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
      )
      AND (
        sha256 IS NULL
        OR content_sha256 IS NULL
        OR v21_batch_id IS NULL
        OR v21_case_raw_hashes IS NULL
        OR (v_format_version IS NOT NULL AND format_version IS NULL)
        OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
      );
  END IF;

  INSERT INTO public.corpus_index_batches (
    batch_id,
    uploaded_by,
    original_filename,
    source_sha256,
    candidate_sha256,
    original_storage_path,
    candidate_storage_path,
    partition,
    mode,
    decision,
    code,
    projection_hash,
    case_count,
    role_row_count,
    events,
    receipt,
    published_corpus_seq,
    indexed_active
  )
  VALUES (
    v_batch_id,
    v_uploaded_by,
    v_orig_filename,
    v_source_sha,
    v_candidate_sha,
    v_orig_storage_path,
    COALESCE(v_target_storage_path, v_storage_path, v_cand_storage_path),
    'train',
    v_mode,
    'PASS',
    CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    v_projection,
    COALESCE((p_payload->>'case_count')::INT, 0),
    COALESCE((p_payload->>'role_row_count')::INT, 0),
    COALESCE(p_payload->'events', '[]'::JSONB),
    jsonb_set(
      COALESCE(p_payload->'receipt', '{}'::JSONB),
      '{corpus_seq}',
      COALESCE(to_jsonb(v_seq), 'null'::JSONB),
      true
    ),
    v_seq,
    true
  );

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_index_cases (
      cid, batch_id, root_cid, is_root, variant_relation,
      track, language, difficulty, family, domain,
      keywords, novelty_signals, raw_sha256, norm_sha256, view_json
    )
    VALUES (
      v_case->>'cid',
      v_batch_id,
      v_case->>'root_cid',
      COALESCE((v_case->>'is_root')::BOOLEAN, true),
      COALESCE(v_case->>'variant_relation', 'primary'),
      COALESCE(v_case->>'track', 'unspecified'),
      COALESCE(v_case->>'language', 'unspecified'),
      COALESCE(v_case->>'difficulty', 'unspecified'),
      COALESCE(v_case->>'family', 'unspecified'),
      COALESCE(v_case->>'domain', 'unspecified'),
      COALESCE(v_case->'keywords', '[]'::JSONB),
      COALESCE(v_case->'novelty_signals', '{}'::JSONB),
      v_case->>'raw_sha256',
      v_case->>'norm_sha256',
      COALESCE(v_case->'view_json', '{}'::JSONB)
    );

    FOR v_key IN SELECT jsonb_array_elements_text(COALESCE(v_case->'keys', '[]'::JSONB))
    LOOP
      INSERT INTO public.corpus_index_keys (key, cid)
      VALUES (v_key, v_case->>'cid')
      ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;

  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_role_targets (
      input_sha256, target_sha256, batch_id, case_id, row_id, operation
    )
    VALUES (
      v_role->>'input_sha256',
      v_role->>'target_sha256',
      v_batch_id,
      v_role->>'case_id',
      v_role->>'row_id',
      v_role->>'operation'
    )
    ON CONFLICT DO NOTHING;
  END LOOP;

  INSERT INTO public.corpus_intake_events (
    batch_id, event_type, actor_id, source_sha256, payload
  )
  VALUES (
    v_batch_id,
    CASE WHEN v_mode = 'baseline' THEN 'baseline_indexed' ELSE 'candidate_committed' END,
    v_uploaded_by,
    v_source_sha,
    jsonb_build_object('corpus_seq', v_seq, 'candidate_sha256', v_candidate_sha)
  )
  RETURNING event_id INTO v_event_id;

  UPDATE public.corpus_reconciliation_state
  SET
    indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
    last_reconciled_at = now()
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'http_status', CASE WHEN v_mode = 'baseline' THEN 200 ELSE 201 END,
    'code', CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    'upload_id', v_upload_id,
    'corpus_seq', v_seq,
    'storage_path', v_storage_path,
    'target_storage_path', COALESCE(v_target_storage_path, v_storage_path),
    'event_id', v_event_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_screened_corpus_batch(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_screened_corpus_batch(JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_path(
  p_upload_id uuid,
  p_new_storage_path text,
  p_expected_old_path text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row RECORD;
  v_expected_canonical TEXT;
  v_expected_park TEXT;
  v_expected_trashed TEXT;
  v_is_valid_target BOOLEAN := false;
  v_obj_size BIGINT;
BEGIN
  IF p_upload_id IS NULL OR NULLIF(trim(COALESCE(p_new_storage_path, '')), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Missing upload_id or new storage_path');
  END IF;

  SELECT id, batch_id, uploaded_by, corpus_seq, storage_path, status, is_trashed, file_size_bytes
  INTO v_row
  FROM public.corpus_uploads
  WHERE id = p_upload_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Corpus upload row not found');
  END IF;

  v_expected_park := v_row.uploaded_by::text || '/.compact_' || v_row.batch_id::text || '.zip';
  v_expected_trashed := v_row.uploaded_by::text || '/.trashed_' || v_row.batch_id::text || '.zip';

  IF p_new_storage_path = v_expected_park OR p_new_storage_path = v_expected_trashed THEN
    v_is_valid_target := true;
  ELSIF v_row.status <> 'failed' AND COALESCE(v_row.is_trashed, false) = false AND v_row.corpus_seq IS NOT NULL AND v_row.corpus_seq >= 1 THEN
    v_expected_canonical := public.canonical_corpus_storage_path(v_row.uploaded_by, v_row.corpus_seq);
    IF p_new_storage_path = v_expected_canonical THEN
      v_is_valid_target := true;
    END IF;
  END IF;

  IF NOT v_is_valid_target THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Requested storage_path does not match canonical serial or authorized park/trash path'
    );
  END IF;

  SELECT NULLIF(o.metadata->>'size', '')::BIGINT
  INTO v_obj_size
  FROM storage.objects o
  WHERE o.bucket_id = 'corpus-archives'
    AND o.name = p_new_storage_path
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Destination object missing in corpus-archives'
    );
  END IF;

  IF v_obj_size IS NOT NULL
     AND COALESCE(v_row.file_size_bytes, 0) > 0
     AND v_obj_size <> v_row.file_size_bytes
  THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Destination object size mismatch in corpus-archives'
    );
  END IF;

  IF v_row.storage_path = p_new_storage_path THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_canonical', true,
      'storage_path', p_new_storage_path,
      'corpus_seq', v_row.corpus_seq
    );
  END IF;

  IF p_expected_old_path IS NOT NULL AND v_row.storage_path <> p_expected_old_path THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Concurrent storage_path change detected'
    );
  END IF;

  UPDATE public.corpus_uploads
  SET
    storage_path = p_new_storage_path,
    updated_at = now()
  WHERE id = v_row.id;

  UPDATE public.corpus_index_batches
  SET candidate_storage_path = p_new_storage_path
  WHERE batch_id = v_row.batch_id::text;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'corpus_seq', v_row.corpus_seq,
    'previous_storage_path', v_row.storage_path,
    'storage_path', p_new_storage_path
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_corpus_serial_storage_path(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_corpus_serial_storage_path(UUID, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_paths_batch(p_updates jsonb)
RETURNS integer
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
    AND (upd.expected_old_path IS NULL OR u.storage_path = upd.expected_old_path)
    AND EXISTS (
      SELECT 1
      FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives'
        AND o.name = upd.new_path
        AND (
          NULLIF(o.metadata->>'size', '') IS NULL
          OR COALESCE(u.file_size_bytes, 0) <= 0
          OR (o.metadata->>'size')::BIGINT = u.file_size_bytes
        )
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  UPDATE public.corpus_index_batches b
  SET
    candidate_storage_path = u.storage_path,
    original_storage_path = COALESCE(b.original_storage_path, u.storage_path)
  FROM public.corpus_uploads u,
       (
         SELECT (elem->>'upload_id')::UUID AS upload_id
         FROM jsonb_array_elements(p_updates) AS elem
         WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
       ) upd
  WHERE u.id = upd.upload_id
    AND b.batch_id = u.batch_id::text
    AND b.candidate_storage_path IS DISTINCT FROM u.storage_path;

  UPDATE public.corpus_index_batches b
  SET
    candidate_storage_path = u.storage_path,
    original_storage_path = COALESCE(b.original_storage_path, u.storage_path)
  FROM public.corpus_uploads u,
       (
         SELECT (elem->>'upload_id')::UUID AS upload_id
         FROM jsonb_array_elements(p_updates) AS elem
         WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
       ) upd
  WHERE u.id = upd.upload_id
    AND u.corpus_seq IS NOT NULL
    AND b.published_corpus_seq = u.corpus_seq
    AND b.candidate_storage_path IS DISTINCT FROM u.storage_path;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_corpus_serial_storage_paths_batch(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_corpus_serial_storage_paths_batch(JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.list_non_canonical_storage_uploads(
  p_limit integer DEFAULT 100,
  p_include_trashed boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_total_published BIGINT := 0;
  v_non_canonical_count BIGINT := 0;
  v_rows JSONB := '[]'::jsonb;
BEGIN
  SELECT COUNT(*) INTO v_total_published
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND (p_include_trashed OR u.is_trashed = false);

  SELECT COUNT(*) INTO v_non_canonical_count
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND (p_include_trashed OR u.is_trashed = false)
    AND u.storage_path IS DISTINCT FROM public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq)
    -- Leave in-flight stage-first uploads alone: their own request moves them to the
    -- canonical path. Moving them here makes that publish fail and roll back.
    AND NOT (
      (u.storage_path LIKE '%/.staging_%' OR u.storage_path LIKE '%/.staged_commit_%' OR u.storage_path LIKE 'pending/%')
      AND u.created_at > NOW() - INTERVAL '15 minutes'
    );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sub.id,
        'batch_id', sub.batch_id,
        'uploaded_by', sub.uploaded_by,
        'corpus_seq', sub.corpus_seq,
        'original_filename', sub.original_filename,
        'storage_path', sub.storage_path,
        'status', sub.status,
        'is_trashed', sub.is_trashed,
        'file_size_bytes', sub.file_size_bytes
      )
      ORDER BY sub.corpus_seq ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      u.id,
      u.batch_id,
      u.uploaded_by,
      u.corpus_seq,
      u.original_filename,
      u.storage_path,
      u.status,
      u.is_trashed,
      u.file_size_bytes
    FROM public.corpus_uploads u
    WHERE u.status <> 'failed'
      AND u.corpus_seq IS NOT NULL
      AND u.corpus_seq >= 1
      AND (p_include_trashed OR u.is_trashed = false)
      AND u.storage_path IS DISTINCT FROM public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq)
    -- Leave in-flight stage-first uploads alone: their own request moves them to the
    -- canonical path. Moving them here makes that publish fail and roll back.
    AND NOT (
      (u.storage_path LIKE '%/.staging_%' OR u.storage_path LIKE '%/.staged_commit_%' OR u.storage_path LIKE 'pending/%')
      AND u.created_at > NOW() - INTERVAL '15 minutes'
    )
    ORDER BY u.corpus_seq ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'total_published', v_total_published,
    'total_non_canonical', v_non_canonical_count,
    'rows', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_non_canonical_storage_uploads(INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_non_canonical_storage_uploads(INTEGER, BOOLEAN) TO service_role;

CREATE OR REPLACE FUNCTION public.list_orphaned_corpus_storage_objects(
  p_limit integer DEFAULT 100,
  p_min_age_minutes integer DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'storage'
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_min_age INT := LEAST(GREATEST(COALESCE(p_min_age_minutes, 60), 5), 525600);
  v_total_orphans BIGINT := 0;
  v_objects JSONB := '[]'::jsonb;
BEGIN
  SELECT COUNT(*)
  INTO v_total_orphans
  FROM storage.objects o
  WHERE o.bucket_id = 'corpus-archives'
    AND o.created_at <= NOW() - make_interval(mins => v_min_age)
    AND (
      o.name LIKE '%/.staging_%'
      OR o.name LIKE '%/.staged_commit_%'
      OR o.name LIKE '%/.trashed_%'
      OR o.name LIKE 'pending/%'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_staging cs WHERE cs.storage_path = o.name
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.corpus_index_batches cb
      WHERE cb.original_storage_path = o.name OR cb.candidate_storage_path = o.name
    );

  SELECT COALESCE(jsonb_agg(to_jsonb(sub)), '[]'::jsonb)
  INTO v_objects
  FROM (
    SELECT
      o.name AS storage_path,
      COALESCE((o.metadata->>'size')::bigint, 0) AS size_bytes,
      o.created_at
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.created_at <= NOW() - make_interval(mins => v_min_age)
      AND (
        o.name LIKE '%/.staging_%'
        OR o.name LIKE '%/.staged_commit_%'
        OR o.name LIKE '%/.trashed_%'
        OR o.name LIKE 'pending/%'
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_staging cs WHERE cs.storage_path = o.name
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.corpus_index_batches cb
        WHERE cb.original_storage_path = o.name OR cb.candidate_storage_path = o.name
      )
    ORDER BY o.created_at ASC, o.name ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'total_orphans', v_total_orphans,
    'min_age_minutes', v_min_age,
    'objects', v_objects
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_orphaned_corpus_storage_objects(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_orphaned_corpus_storage_objects(INTEGER, INTEGER) TO service_role;

-- ============================================================================
-- 21. Permanent corpus serials (no renumbering, no reuse)
-- ============================================================================
-- Permanent corpus serials (CORPUS-NOTE-16DEC).
-- Once a corpus_seq is given it never changes and is never handed out again:
--   * trashing, failing, restoring or deleting other rows no longer renumbers anything;
--   * a high-water mark remembers the largest number ever issued, so numbers freed by
--     a hard delete are never reused;
--   * compact/repair now only fill in missing numbers for active rows.

CREATE TABLE IF NOT EXISTS public.corpus_seq_high_water (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  max_seq BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.corpus_seq_high_water ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.corpus_seq_high_water FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.corpus_seq_high_water TO service_role;

INSERT INTO public.corpus_seq_high_water (id, max_seq)
SELECT true, COALESCE(MAX(corpus_seq), 0) FROM public.corpus_uploads
ON CONFLICT (id) DO UPDATE
  SET max_seq = GREATEST(public.corpus_seq_high_water.max_seq, EXCLUDED.max_seq),
      updated_at = now();

-- Largest corpus_seq ever issued (live rows or the remembered high-water mark).
CREATE OR REPLACE FUNCTION public.corpus_seq_issued_max()
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT GREATEST(
    COALESCE((SELECT h.max_seq FROM public.corpus_seq_high_water h WHERE h.id), 0),
    COALESCE((SELECT MAX(u.corpus_seq) FROM public.corpus_uploads u), 0)
  )::BIGINT;
$$;
REVOKE ALL ON FUNCTION public.corpus_seq_issued_max() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.corpus_seq_issued_max() TO service_role;

CREATE OR REPLACE FUNCTION public.bump_corpus_seq_high_water(p_seq BIGINT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.corpus_seq_high_water (id, max_seq)
  VALUES (true, GREATEST(COALESCE(p_seq, 0), 0))
  ON CONFLICT (id) DO UPDATE
    SET max_seq = GREATEST(public.corpus_seq_high_water.max_seq, EXCLUDED.max_seq),
        updated_at = now()
    WHERE EXCLUDED.max_seq > public.corpus_seq_high_water.max_seq;
$$;
REVOKE ALL ON FUNCTION public.bump_corpus_seq_high_water(BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_corpus_seq_high_water(BIGINT) TO service_role;

-- Same duplicate rules (and messages) the serial trigger always applied.
CREATE OR REPLACE FUNCTION public.assert_corpus_upload_not_duplicate(
  p_id UUID,
  p_sha256 TEXT,
  p_content_sha256 TEXT,
  p_v21_batch_id TEXT,
  p_case_hashes TEXT[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_sha256 IS NOT NULL AND length(trim(p_sha256)) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.sha256 = p_sha256 AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_sha256: Archive already uploaded' USING ERRCODE = '23505';
  END IF;

  IF p_content_sha256 IS NOT NULL AND length(trim(p_content_sha256)) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.content_sha256 = p_content_sha256 AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_content_sha256: Identical inner archive data already uploaded'
      USING ERRCODE = '23505';
  END IF;

  IF p_v21_batch_id IS NOT NULL AND length(trim(p_v21_batch_id)) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.v21_batch_id = p_v21_batch_id AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_v21_batch_id: Duplicate batch ID already uploaded'
      USING ERRCODE = '23505';
  END IF;

  IF p_case_hashes IS NOT NULL AND array_length(p_case_hashes, 1) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.v21_case_raw_hashes && p_case_hashes AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_v21_case_content: Identical inner corpus case data already uploaded'
      USING ERRCODE = '23505';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_corpus_upload_not_duplicate(UUID, TEXT, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_corpus_upload_not_duplicate(UUID, TEXT, TEXT, TEXT, TEXT[]) TO service_role;

CREATE OR REPLACE FUNCTION public.assign_corpus_upload_serial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next BIGINT;
  v_old_active BOOLEAN;
  v_new_active BOOLEAN;
BEGIN
  IF current_setting('craftly.repairing_seq', true) = 'on' THEN
    RETURN NEW;
  END IF;

  v_new_active := NEW.status IS DISTINCT FROM 'failed' AND COALESCE(NEW.is_trashed, false) = false;

  IF TG_OP = 'INSERT' THEN
    IF current_setting('craftly.batch_assigning_seq', true) = 'on' AND NEW.corpus_seq IS NOT NULL THEN
      PERFORM public.bump_corpus_seq_high_water(NEW.corpus_seq);
      RETURN NEW;
    END IF;

    IF NOT v_new_active THEN
      NEW.corpus_seq := NULL;
      RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
    PERFORM public.assert_corpus_upload_not_duplicate(
      NEW.id, NEW.sha256, NEW.content_sha256, NEW.v21_batch_id, NEW.v21_case_raw_hashes
    );
    v_next := public.corpus_seq_issued_max() + 1;
    PERFORM public.bump_corpus_seq_high_water(v_next);
    NEW.corpus_seq := v_next;
    RETURN NEW;
  END IF;

  -- UPDATE
  v_old_active := OLD.status IS DISTINCT FROM 'failed' AND COALESCE(OLD.is_trashed, false) = false;

  IF v_new_active AND NOT v_old_active THEN
    -- Restoring a trashed/failed row: it must not collide with an active duplicate.
    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
    PERFORM public.assert_corpus_upload_not_duplicate(
      NEW.id, NEW.sha256, NEW.content_sha256, NEW.v21_batch_id, NEW.v21_case_raw_hashes
    );
  END IF;

  IF OLD.corpus_seq IS NOT NULL AND OLD.corpus_seq >= 1 THEN
    -- A given number is permanent: trash, fail, restore and edits all keep it.
    NEW.corpus_seq := OLD.corpus_seq;
    RETURN NEW;
  END IF;

  IF NOT v_new_active THEN
    NEW.corpus_seq := NULL;
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
  IF v_old_active THEN
    PERFORM public.assert_corpus_upload_not_duplicate(
      NEW.id, NEW.sha256, NEW.content_sha256, NEW.v21_batch_id, NEW.v21_case_raw_hashes
    );
  END IF;
  v_next := public.corpus_seq_issued_max() + 1;
  PERFORM public.bump_corpus_seq_high_water(v_next);
  NEW.corpus_seq := v_next;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_corpus_upload_serial() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_corpus_upload_serial() TO service_role;

-- No more renumbering after trash/restore/delete.
DROP TRIGGER IF EXISTS trg_compact_corpus_seq_on_change ON public.corpus_uploads;
DROP FUNCTION IF EXISTS public.trigger_compact_corpus_seq_stmt();

-- Kept under the old name for existing callers. It never changes an existing number;
-- it only gives the next free numbers to active rows that have none.
CREATE OR REPLACE FUNCTION public.compact_corpus_upload_sequences()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prev_flag TEXT;
  v_base BIGINT;
  v_assigned INT := 0;
  v_active_count BIGINT := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
  v_prev_flag := current_setting('craftly.repairing_seq', true);
  PERFORM set_config('craftly.repairing_seq', 'on', true);

  v_base := public.corpus_seq_issued_max();

  CREATE TEMP TABLE IF NOT EXISTS _tmp_corpus_seq_fill (
    id UUID PRIMARY KEY,
    batch_id UUID NOT NULL,
    target_seq BIGINT NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE _tmp_corpus_seq_fill;

  INSERT INTO _tmp_corpus_seq_fill (id, batch_id, target_seq)
  SELECT u.id, u.batch_id,
         v_base + ROW_NUMBER() OVER (ORDER BY u.created_at ASC, u.id ASC)
  FROM public.corpus_uploads u
  WHERE u.corpus_seq IS NULL AND u.is_trashed = false AND u.status <> 'failed';
  GET DIAGNOSTICS v_assigned = ROW_COUNT;

  IF v_assigned > 0 THEN
    UPDATE public.corpus_uploads u
    SET corpus_seq = f.target_seq, updated_at = now()
    FROM _tmp_corpus_seq_fill f
    WHERE u.id = f.id;

    UPDATE public.corpus_index_batches b
    SET published_corpus_seq = f.target_seq,
        receipt = jsonb_set(COALESCE(b.receipt, '{}'::jsonb), '{corpus_seq}', to_jsonb(f.target_seq), true)
    FROM _tmp_corpus_seq_fill f
    WHERE b.batch_id = f.batch_id::text;

    PERFORM public.bump_corpus_seq_high_water(v_base + v_assigned);
  END IF;

  PERFORM set_config('craftly.repairing_seq', COALESCE(v_prev_flag, 'off'), true);

  SELECT COUNT(*) INTO v_active_count
  FROM public.corpus_uploads
  WHERE is_trashed = false AND status <> 'failed';

  RETURN jsonb_build_object(
    'cleared_inactive', 0,
    'compacted_count', 0,
    'assigned_count', v_assigned,
    'active_count', v_active_count,
    'highest_issued_seq', public.corpus_seq_issued_max(),
    'renumbering', false
  );
END;
$$;
REVOKE ALL ON FUNCTION public.compact_corpus_upload_sequences() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compact_corpus_upload_sequences() TO service_role;

-- submit_corpus_uploads_batch (section 20) starts batches at corpus_seq_issued_max().

-- ============================================================================
-- 22. Web Push for prompt updates
-- ============================================================================
-- Web Push for prompt updates.
-- Contributors subscribe their browsers; the prompt-push edge function sends one
-- notification per new prompt version, driven by a pg_cron job (see
-- docs/decisions/0002-prompt-release-and-push.md; the job is scheduled per
-- environment with public.schedule_prompt_push_dispatch()).

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  topics TEXT[] NOT NULL DEFAULT ARRAY['prompt_updates']::TEXT[],
  failure_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_success_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions (user_id);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.push_subscriptions TO authenticated;
GRANT ALL ON TABLE public.push_subscriptions TO service_role;

DROP POLICY IF EXISTS push_subscriptions_select_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS push_subscriptions_delete_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_delete_own ON public.push_subscriptions
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- Saves (or moves to the caller) one browser subscription. A browser endpoint is
-- unique, so a shared computer re-subscribing under another account takes it over.
CREATE OR REPLACE FUNCTION public.upsert_push_subscription(
  p_endpoint TEXT,
  p_p256dh TEXT,
  p_auth TEXT,
  p_user_agent TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_endpoint IS NULL OR p_endpoint !~ '^https://' OR length(p_endpoint) > 2048 THEN
    RAISE EXCEPTION 'invalid_push_endpoint' USING ERRCODE = '22023';
  END IF;
  IF p_p256dh IS NULL OR p_p256dh !~ '^[A-Za-z0-9_-]{80,100}=*$'
     OR p_auth IS NULL OR p_auth !~ '^[A-Za-z0-9_-]{16,32}=*$' THEN
    RAISE EXCEPTION 'invalid_push_keys' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  VALUES (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = v_uid,
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth,
        user_agent = EXCLUDED.user_agent,
        failure_count = 0,
        last_error = NULL,
        updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.upsert_push_subscription(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_push_subscription(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- Dispatcher state: which prompt version was last announced.
CREATE TABLE IF NOT EXISTS public.prompt_release_state (
  id TEXT PRIMARY KEY DEFAULT 'primary' CHECK (id = 'primary'),
  last_seen_hash TEXT,
  last_seen_at TIMESTAMPTZ,
  last_notified_hash TEXT,
  last_notified_at TIMESTAMPTZ,
  last_checked_at TIMESTAMPTZ,
  last_result JSONB
);
ALTER TABLE public.prompt_release_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.prompt_release_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.prompt_release_state TO service_role;
INSERT INTO public.prompt_release_state (id) VALUES ('primary') ON CONFLICT (id) DO NOTHING;

-- Atomically claims the right to announce p_hash, so overlapping runs never double-send.
CREATE OR REPLACE FUNCTION public.claim_prompt_release_notification(p_hash TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH claimed AS (
    UPDATE public.prompt_release_state
    SET last_notified_hash = p_hash, last_notified_at = now()
    WHERE id = 'primary' AND last_notified_hash IS DISTINCT FROM p_hash
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM claimed);
$$;
REVOKE ALL ON FUNCTION public.claim_prompt_release_notification(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_prompt_release_notification(TEXT) TO service_role;

-- Shared secret between the cron job and the edge function, kept in Vault.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'prompt_push_dispatch_secret') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'prompt_push_dispatch_secret');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_prompt_push_dispatch_secret(p_secret TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_secret IS NOT NULL AND length(p_secret) >= 32 AND EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'prompt_push_dispatch_secret' AND decrypted_secret = p_secret
  );
$$;
REVOKE ALL ON FUNCTION public.verify_prompt_push_dispatch_secret(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_prompt_push_dispatch_secret(TEXT) TO service_role;

-- Schedules (or reschedules) the dispatcher every 5 minutes for this environment.
-- Run once per environment with that environment's function URL, e.g.
--   SELECT public.schedule_prompt_push_dispatch('https://<ref>.supabase.co/functions/v1/prompt-push');
CREATE OR REPLACE FUNCTION public.schedule_prompt_push_dispatch(p_function_url TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job BIGINT;
BEGIN
  IF p_function_url IS NULL OR p_function_url !~ '^https://[A-Za-z0-9.-]+/functions/v1/prompt-push$' THEN
    RAISE EXCEPTION 'invalid_function_url' USING ERRCODE = '22023';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'prompt-push-dispatch';
  SELECT cron.schedule(
    'prompt-push-dispatch',
    '*/5 * * * *',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
        ),
        body := '{"action":"dispatch"}'::jsonb,
        timeout_milliseconds := 25000
      );$job$,
      p_function_url || '?action=dispatch'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_prompt_push_dispatch(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_prompt_push_dispatch(TEXT) TO service_role;

-- ============================================================================
-- 23. Admin case review (human QA with rubric scores and contributor quality)
-- ============================================================================
-- Admins sample real cases out of uploaded archives and score them on a rubric.
-- Reviewer identity comes from auth.uid() (never from the case JSON), a reviewer
-- can never review their own archive, and everything is admin-only. Contributor
-- tiers and sample rates are computed here so the UI never duplicates the rule.
-- Design: docs/decisions/0003-admin-case-review.md

CREATE TABLE IF NOT EXISTS public.case_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  corpus_seq INTEGER,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  task TEXT CHECK (task IS NULL OR char_length(task) <= 80),
  language TEXT CHECK (language IS NULL OR char_length(language) <= 16),
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scores JSONB NOT NULL,
  overall NUMERIC(3, 2) NOT NULL CHECK (overall BETWEEN 1 AND 5),
  verdict TEXT NOT NULL CHECK (verdict IN ('approved', 'needs_fix', 'rejected')),
  notes TEXT CHECK (notes IS NULL OR char_length(notes) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT case_reviews_not_self CHECK (author_id <> reviewer_id),
  CONSTRAINT case_reviews_unique_per_reviewer UNIQUE (upload_id, case_id, reviewer_id)
);

CREATE INDEX IF NOT EXISTS idx_case_reviews_upload ON public.case_reviews (upload_id);
CREATE INDEX IF NOT EXISTS idx_case_reviews_author ON public.case_reviews (author_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_case_reviews_created ON public.case_reviews (created_at DESC);

ALTER TABLE public.case_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read case reviews" ON public.case_reviews;
CREATE POLICY "Admins read case reviews" ON public.case_reviews
  FOR SELECT TO authenticated
  USING ((select private.is_current_user_admin()));

-- Writes go through public.submit_case_review() only.
REVOKE ALL ON public.case_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.case_reviews TO authenticated;
GRANT ALL ON public.case_reviews TO service_role;

-- Rubric criteria; every score is an integer 1..5.
CREATE OR REPLACE FUNCTION private.case_review_criteria()
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY['correctness', 'grounding', 'naturalness', 'language', 'difficulty', 'usefulness']::TEXT[];
$$;

-- Per-contributor quality: tier and how often their archives get sampled.
--   new       (< 10 reviewed cases)               -> 20% of archives
--   at_risk   (avg < 3.0 or > 20% rejected)       -> 25%
--   trusted   (avg >= 4.2 and <= 5% rejected)     ->  5%
--   standard  (everyone else)                     -> 10%
CREATE OR REPLACE FUNCTION private.contributor_review_quality()
RETURNS TABLE (
  user_id UUID,
  reviewed_cases BIGINT,
  avg_overall NUMERIC,
  approved BIGINT,
  needs_fix BIGINT,
  rejected BIGINT,
  tier TEXT,
  sample_rate NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH authors AS (
    SELECT DISTINCT u.uploaded_by AS user_id
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.uploaded_by IS NOT NULL
  ),
  agg AS (
    SELECT r.author_id,
           count(*) AS n,
           avg(r.overall) AS avg_overall,
           count(*) FILTER (WHERE r.verdict = 'approved') AS approved,
           count(*) FILTER (WHERE r.verdict = 'needs_fix') AS needs_fix,
           count(*) FILTER (WHERE r.verdict = 'rejected') AS rejected
    FROM public.case_reviews r
    GROUP BY r.author_id
  )
  SELECT a.user_id,
         COALESCE(g.n, 0),
         round(g.avg_overall, 2),
         COALESCE(g.approved, 0),
         COALESCE(g.needs_fix, 0),
         COALESCE(g.rejected, 0),
         CASE
           WHEN COALESCE(g.n, 0) < 10 THEN 'new'
           WHEN g.avg_overall < 3.0 OR g.rejected::NUMERIC / g.n > 0.20 THEN 'at_risk'
           WHEN g.avg_overall >= 4.2 AND g.rejected::NUMERIC / g.n <= 0.05 THEN 'trusted'
           ELSE 'standard'
         END,
         CASE
           WHEN COALESCE(g.n, 0) < 10 THEN 0.20
           WHEN g.avg_overall < 3.0 OR g.rejected::NUMERIC / g.n > 0.20 THEN 0.25
           WHEN g.avg_overall >= 4.2 AND g.rejected::NUMERIC / g.n <= 0.05 THEN 0.05
           ELSE 0.10
         END
  FROM authors a
  LEFT JOIN agg g ON g.author_id = a.user_id;
$$;

REVOKE ALL ON FUNCTION private.contributor_review_quality() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.contributor_review_quality() TO authenticated, service_role;

-- Next archive to review: the contributor furthest behind their sample rate,
-- never the reviewer's own work, never an archive already reviewed.
CREATE OR REPLACE FUNCTION public.next_review_archive(p_skip UUID[] DEFAULT ARRAY[]::UUID[])
RETURNS TABLE (
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT,
  original_filename TEXT,
  author_id UUID,
  author_name TEXT,
  case_count INTEGER,
  uploaded_at TIMESTAMPTZ,
  tier TEXT,
  sample_rate NUMERIC,
  cases_to_review INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH coverage AS (
    SELECT u.uploaded_by AS uid,
           count(*) AS total,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.case_reviews r WHERE r.upload_id = u.id)) AS reviewed
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> (select auth.uid())
    GROUP BY u.uploaded_by
  ),
  target AS (
    SELECT c.uid, q.tier, q.sample_rate,
           c.reviewed::NUMERIC / GREATEST(c.total * q.sample_rate, 1) AS progress
    FROM coverage c
    JOIN private.contributor_review_quality() q ON q.user_id = c.uid
    WHERE c.reviewed < c.total
  ),
  picked AS (
    SELECT t.uid, t.tier, t.sample_rate
    FROM target t
    WHERE EXISTS (
      SELECT 1 FROM public.corpus_uploads u
      WHERE u.uploaded_by = t.uid AND NOT u.is_trashed AND u.corpus_seq IS NOT NULL
        AND u.id <> ALL (COALESCE(p_skip, ARRAY[]::UUID[]))
        AND NOT EXISTS (SELECT 1 FROM public.case_reviews r WHERE r.upload_id = u.id)
    )
    ORDER BY t.progress ASC, random()
    LIMIT 1
  )
  SELECT u.id, u.corpus_seq, u.storage_path, u.original_filename, u.uploaded_by,
         COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Contributor'),
         COALESCE((u.r12_summary->>'case_count')::INTEGER, 0),
         u.created_at, pk.tier, pk.sample_rate,
         CASE WHEN pk.tier IN ('new', 'at_risk') THEN 3 ELSE 2 END
  FROM picked pk
  JOIN public.corpus_uploads u ON u.uploaded_by = pk.uid
  LEFT JOIN public.profiles p ON p.id = u.uploaded_by
  WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL
    AND u.id <> ALL (COALESCE(p_skip, ARRAY[]::UUID[]))
    AND NOT EXISTS (SELECT 1 FROM public.case_reviews r WHERE r.upload_id = u.id)
  ORDER BY random()
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.next_review_archive(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_review_archive(UUID[]) TO authenticated;

-- Save (or update) the current admin's review of one case.
CREATE OR REPLACE FUNCTION public.submit_case_review(
  p_upload_id UUID,
  p_case_id TEXT,
  p_scores JSONB,
  p_verdict TEXT,
  p_notes TEXT DEFAULT NULL,
  p_task TEXT DEFAULT NULL,
  p_language TEXT DEFAULT NULL
)
RETURNS public.case_reviews
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reviewer UUID := (select auth.uid());
  v_upload public.corpus_uploads%ROWTYPE;
  v_key TEXT;
  v_val JSONB;
  v_sum NUMERIC := 0;
  v_clean JSONB := '{}'::JSONB;
  v_row public.case_reviews%ROWTYPE;
  v_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
BEGIN
  IF v_reviewer IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_upload FROM public.corpus_uploads WHERE id = p_upload_id;
  IF NOT FOUND OR v_upload.is_trashed THEN
    RAISE EXCEPTION 'archive_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_upload.uploaded_by = v_reviewer THEN
    RAISE EXCEPTION 'cannot_review_own_archive' USING ERRCODE = '42501';
  END IF;
  IF p_case_id IS NULL OR char_length(trim(p_case_id)) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'invalid_case_id' USING ERRCODE = '22023';
  END IF;
  IF p_verdict IS NULL OR p_verdict NOT IN ('approved', 'needs_fix', 'rejected') THEN
    RAISE EXCEPTION 'invalid_verdict' USING ERRCODE = '22023';
  END IF;
  IF p_verdict <> 'approved' AND v_notes IS NULL THEN
    RAISE EXCEPTION 'notes_required' USING ERRCODE = '22023';
  END IF;

  FOREACH v_key IN ARRAY private.case_review_criteria() LOOP
    v_val := p_scores -> v_key;
    IF v_val IS NULL OR jsonb_typeof(v_val) <> 'number'
       OR (v_val #>> '{}')::NUMERIC NOT IN (1, 2, 3, 4, 5) THEN
      RAISE EXCEPTION 'invalid_score_%', v_key USING ERRCODE = '22023';
    END IF;
    v_sum := v_sum + (v_val #>> '{}')::NUMERIC;
    v_clean := v_clean || jsonb_build_object(v_key, (v_val #>> '{}')::INTEGER);
  END LOOP;

  INSERT INTO public.case_reviews AS cr (
    upload_id, corpus_seq, case_id, task, language, author_id, reviewer_id,
    scores, overall, verdict, notes
  ) VALUES (
    v_upload.id, v_upload.corpus_seq, trim(p_case_id), left(p_task, 80), left(p_language, 16),
    v_upload.uploaded_by, v_reviewer, v_clean,
    round(v_sum / cardinality(private.case_review_criteria()), 2), p_verdict, left(v_notes, 2000)
  )
  ON CONFLICT (upload_id, case_id, reviewer_id) DO UPDATE
    SET scores = EXCLUDED.scores, overall = EXCLUDED.overall, verdict = EXCLUDED.verdict,
        notes = EXCLUDED.notes, task = EXCLUDED.task, language = EXCLUDED.language,
        updated_at = now()
  RETURNING cr.* INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_case_review(UUID, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_case_review(UUID, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- Contributor quality board for admins.
CREATE OR REPLACE FUNCTION public.contributor_review_stats()
RETURNS TABLE (
  user_id UUID,
  contributor_name TEXT,
  archives BIGINT,
  reviewed_archives BIGINT,
  reviewed_cases BIGINT,
  avg_overall NUMERIC,
  approved BIGINT,
  needs_fix BIGINT,
  rejected BIGINT,
  tier TEXT,
  sample_rate NUMERIC,
  last_reviewed_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT q.user_id,
         COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Contributor'),
         (SELECT count(*) FROM public.corpus_uploads u
           WHERE u.uploaded_by = q.user_id AND NOT u.is_trashed AND u.corpus_seq IS NOT NULL),
         (SELECT count(DISTINCT r.upload_id) FROM public.case_reviews r WHERE r.author_id = q.user_id),
         q.reviewed_cases, q.avg_overall, q.approved, q.needs_fix, q.rejected, q.tier, q.sample_rate,
         (SELECT max(r.created_at) FROM public.case_reviews r WHERE r.author_id = q.user_id)
  FROM private.contributor_review_quality() q
  LEFT JOIN public.profiles p ON p.id = q.user_id
  ORDER BY q.avg_overall ASC NULLS FIRST, 3 DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.contributor_review_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contributor_review_stats() TO authenticated;

-- ============================================================================
-- 24. Review pipeline v2: case-level assignments, blind queue, gold cases,
--     double review, adjudication, per-case quality records, review history
-- ============================================================================
-- Design: docs/decisions/0003-admin-case-review.md
--   * Work is handed out per case (review_assignments) and claimed for 45 min.
--   * The queue is blind: it never returns the contributor's identity.
--   * ~10% of tasks are gold cases (known answer) to measure reviewer accuracy.
--   * ~10% of sampled cases get a second, independent review; disagreements
--     become disputes that another admin adjudicates.
--   * case_quality holds the final per-case verdict that training will filter on.
--   * Every edit of a review is kept in case_review_history.

-- --- Allowed error tags (mirrored for labels in src/features/review/review.constants.ts)
CREATE OR REPLACE FUNCTION private.case_review_error_tags()
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY[
    'wrong_answer', 'calculation_error', 'ungrounded_claim', 'wrong_citation',
    'hallucinated_source', 'unnatural_prompt', 'robotic_response', 'translationese',
    'language_errors', 'too_easy', 'templated', 'incomplete', 'unsafe',
    'over_refusal', 'pii', 'formatting'
  ]::TEXT[];
$$;

-- --- Review rows gain kind, error tags, highlighted spans, time spent, rubric version
ALTER TABLE public.case_reviews
  ADD COLUMN IF NOT EXISTS assignment_kind TEXT NOT NULL DEFAULT 'sample'
    CHECK (assignment_kind IN ('sample', 'double', 'gold')),
  ADD COLUMN IF NOT EXISTS error_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS highlights JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS seconds_spent INTEGER CHECK (seconds_spent IS NULL OR seconds_spent >= 0),
  ADD COLUMN IF NOT EXISTS rubric_version TEXT NOT NULL DEFAULT 'v1';

-- --- History: every update keeps the previous version
CREATE TABLE IF NOT EXISTS public.case_review_history (
  id BIGSERIAL PRIMARY KEY,
  review_id UUID NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_by UUID,
  previous JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_case_review_history_review ON public.case_review_history (review_id, changed_at DESC);
ALTER TABLE public.case_review_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read review history" ON public.case_review_history;
CREATE POLICY "Admins read review history" ON public.case_review_history
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.case_review_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.case_review_history TO authenticated;
GRANT ALL ON public.case_review_history TO service_role;

CREATE OR REPLACE FUNCTION private.log_case_review_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.case_review_history (review_id, changed_by, previous)
  VALUES (OLD.id, (select auth.uid()), to_jsonb(OLD));
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_case_review_history ON public.case_reviews;
CREATE TRIGGER trg_case_review_history
  BEFORE UPDATE ON public.case_reviews
  FOR EACH ROW EXECUTE FUNCTION private.log_case_review_change();

-- --- Gold cases: reviewed cases with a known correct outcome
CREATE TABLE IF NOT EXISTS public.review_gold_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  source_review_id UUID REFERENCES public.case_reviews(id) ON DELETE SET NULL,
  source_reviewer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  expected_verdict TEXT NOT NULL CHECK (expected_verdict IN ('approved', 'needs_fix', 'rejected')),
  expected_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  expected_overall NUMERIC(3, 2) CHECK (expected_overall IS NULL OR expected_overall BETWEEN 1 AND 5),
  note TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT review_gold_cases_unique_case UNIQUE (upload_id, case_id)
);
ALTER TABLE public.review_gold_cases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read gold cases" ON public.review_gold_cases;
CREATE POLICY "Admins read gold cases" ON public.review_gold_cases
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.review_gold_cases FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.review_gold_cases TO authenticated;
GRANT ALL ON public.review_gold_cases TO service_role;

-- --- Assignments: one row per (case, reviewer task)
CREATE TABLE IF NOT EXISTS public.review_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  kind TEXT NOT NULL CHECK (kind IN ('sample', 'double', 'gold')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'submitted', 'skipped', 'expired')),
  reviewer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  exclude_reviewer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  gold_id UUID REFERENCES public.review_gold_cases(id) ON DELETE CASCADE,
  gold_passed BOOLEAN,
  claimed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT review_assignments_gold_has_id CHECK ((kind = 'gold') = (gold_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_review_assignments_reviewer ON public.review_assignments (reviewer_id, status);
CREATE INDEX IF NOT EXISTS idx_review_assignments_open ON public.review_assignments (kind, status, created_at);
CREATE INDEX IF NOT EXISTS idx_review_assignments_case ON public.review_assignments (upload_id, case_id);
ALTER TABLE public.review_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read review assignments" ON public.review_assignments;
CREATE POLICY "Admins read review assignments" ON public.review_assignments
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.review_assignments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.review_assignments TO authenticated;
GRANT ALL ON public.review_assignments TO service_role;

-- --- Archives a reviewer chose to skip (e.g. unreadable); never offered to them again
CREATE TABLE IF NOT EXISTS public.review_skips (
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  reason TEXT CHECK (reason IS NULL OR char_length(reason) <= 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (reviewer_id, upload_id)
);
ALTER TABLE public.review_skips ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read review skips" ON public.review_skips;
CREATE POLICY "Admins read review skips" ON public.review_skips
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.review_skips FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.review_skips TO authenticated;
GRANT ALL ON public.review_skips TO service_role;

-- --- Adjudication: final decision on a disputed case
CREATE TABLE IF NOT EXISTS public.case_adjudications (
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  adjudicator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  verdict TEXT NOT NULL CHECK (verdict IN ('approved', 'needs_fix', 'rejected')),
  overall NUMERIC(3, 2) NOT NULL CHECK (overall BETWEEN 1 AND 5),
  notes TEXT NOT NULL CHECK (char_length(trim(notes)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (upload_id, case_id)
);
ALTER TABLE public.case_adjudications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read adjudications" ON public.case_adjudications;
CREATE POLICY "Admins read adjudications" ON public.case_adjudications
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.case_adjudications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.case_adjudications TO authenticated;
GRANT ALL ON public.case_adjudications TO service_role;

-- --- Final per-case quality (the record training filters on)
CREATE TABLE IF NOT EXISTS public.case_quality (
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  corpus_seq INTEGER,
  task TEXT,
  language TEXT,
  review_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('reviewed', 'agreed', 'disputed', 'adjudicated')),
  final_verdict TEXT CHECK (final_verdict IS NULL OR final_verdict IN ('approved', 'needs_fix', 'rejected')),
  final_overall NUMERIC(3, 2) CHECK (final_overall IS NULL OR final_overall BETWEEN 1 AND 5),
  error_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  author_acknowledged_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (upload_id, case_id),
  CONSTRAINT case_quality_disputed_has_no_verdict CHECK ((status = 'disputed') = (final_verdict IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_case_quality_author ON public.case_quality (author_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_case_quality_status ON public.case_quality (status);
ALTER TABLE public.case_quality ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins and authors read case quality" ON public.case_quality;
CREATE POLICY "Admins and authors read case quality" ON public.case_quality
  FOR SELECT TO authenticated
  USING ((select private.is_current_user_admin()) OR author_id = (select auth.uid()));
REVOKE ALL ON public.case_quality FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.case_quality TO authenticated;
GRANT ALL ON public.case_quality TO service_role;

-- Recomputes one case's final quality from its reviews and adjudication.
--   adjudicated            -> the adjudication decides
--   one review             -> that review
--   two+ reviews agreeing  -> same verdict and overall within 1.0 -> 'agreed'
--   otherwise              -> 'disputed' (no final verdict until adjudicated)
CREATE OR REPLACE FUNCTION private.refresh_case_quality(p_upload_id UUID, p_case_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_n INTEGER;
  v_spread NUMERIC;
  v_avg NUMERIC;
  v_verdicts INTEGER;
  v_any_verdict TEXT;
  v_tags TEXT[];
  v_adj public.case_adjudications%ROWTYPE;
  v_last public.case_reviews%ROWTYPE;
  v_status TEXT;
  v_verdict TEXT;
  v_overall NUMERIC;
BEGIN
  SELECT count(*), max(overall) - min(overall), avg(overall), count(DISTINCT verdict), min(verdict)
    INTO v_n, v_spread, v_avg, v_verdicts, v_any_verdict
  FROM public.case_reviews WHERE upload_id = p_upload_id AND case_id = p_case_id;

  SELECT * INTO v_adj FROM public.case_adjudications WHERE upload_id = p_upload_id AND case_id = p_case_id;

  IF v_n = 0 AND v_adj.upload_id IS NULL THEN
    DELETE FROM public.case_quality WHERE upload_id = p_upload_id AND case_id = p_case_id;
    RETURN;
  END IF;

  SELECT * INTO v_last FROM public.case_reviews
  WHERE upload_id = p_upload_id AND case_id = p_case_id ORDER BY created_at DESC LIMIT 1;

  v_tags := ARRAY(
    SELECT DISTINCT t FROM public.case_reviews r, unnest(r.error_tags) t
    WHERE r.upload_id = p_upload_id AND r.case_id = p_case_id ORDER BY t
  );

  IF v_adj.upload_id IS NOT NULL THEN
    v_status := 'adjudicated'; v_verdict := v_adj.verdict; v_overall := v_adj.overall;
  ELSIF v_n = 1 THEN
    v_status := 'reviewed'; v_verdict := v_last.verdict; v_overall := v_last.overall;
  ELSIF v_verdicts = 1 AND v_spread <= 1.0 THEN
    v_status := 'agreed'; v_verdict := v_any_verdict; v_overall := round(v_avg, 2);
  ELSE
    v_status := 'disputed'; v_verdict := NULL; v_overall := round(v_avg, 2);
  END IF;

  INSERT INTO public.case_quality AS cq (
    upload_id, case_id, author_id, corpus_seq, task, language, review_count,
    status, final_verdict, final_overall, error_tags, updated_at
  ) VALUES (
    p_upload_id, p_case_id, COALESCE(v_last.author_id, (SELECT uploaded_by FROM public.corpus_uploads WHERE id = p_upload_id)),
    v_last.corpus_seq, v_last.task, v_last.language, v_n,
    v_status, v_verdict, v_overall, v_tags, now()
  )
  ON CONFLICT (upload_id, case_id) DO UPDATE SET
    review_count = EXCLUDED.review_count, status = EXCLUDED.status,
    final_verdict = EXCLUDED.final_verdict, final_overall = EXCLUDED.final_overall,
    error_tags = EXCLUDED.error_tags, task = COALESCE(EXCLUDED.task, cq.task),
    language = COALESCE(EXCLUDED.language, cq.language), updated_at = now(),
    author_acknowledged_at = CASE
      WHEN cq.final_verdict IS NOT DISTINCT FROM EXCLUDED.final_verdict THEN cq.author_acknowledged_at
    END;
END;
$$;
REVOKE ALL ON FUNCTION private.refresh_case_quality(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- Contributor quality now reads final per-case verdicts (gold and double reviews count once).
CREATE OR REPLACE FUNCTION private.contributor_review_quality()
RETURNS TABLE (
  user_id UUID,
  reviewed_cases BIGINT,
  avg_overall NUMERIC,
  approved BIGINT,
  needs_fix BIGINT,
  rejected BIGINT,
  tier TEXT,
  sample_rate NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH authors AS (
    SELECT DISTINCT u.uploaded_by AS user_id
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.uploaded_by IS NOT NULL
  ),
  agg AS (
    SELECT q.author_id,
           count(*) AS n,
           avg(q.final_overall) AS avg_overall,
           count(*) FILTER (WHERE q.final_verdict = 'approved') AS approved,
           count(*) FILTER (WHERE q.final_verdict = 'needs_fix') AS needs_fix,
           count(*) FILTER (WHERE q.final_verdict = 'rejected') AS rejected
    FROM public.case_quality q
    WHERE q.final_verdict IS NOT NULL
    GROUP BY q.author_id
  )
  SELECT a.user_id,
         COALESCE(g.n, 0),
         round(g.avg_overall, 2),
         COALESCE(g.approved, 0),
         COALESCE(g.needs_fix, 0),
         COALESCE(g.rejected, 0),
         CASE
           WHEN COALESCE(g.n, 0) < 10 THEN 'new'
           WHEN g.avg_overall < 3.0 OR g.rejected::NUMERIC / g.n > 0.20 THEN 'at_risk'
           WHEN g.avg_overall >= 4.2 AND g.rejected::NUMERIC / g.n <= 0.05 THEN 'trusted'
           ELSE 'standard'
         END,
         CASE
           WHEN COALESCE(g.n, 0) < 10 THEN 0.20
           WHEN g.avg_overall < 3.0 OR g.rejected::NUMERIC / g.n > 0.20 THEN 0.25
           WHEN g.avg_overall >= 4.2 AND g.rejected::NUMERIC / g.n <= 0.05 THEN 0.05
           ELSE 0.10
         END
  FROM authors a
  LEFT JOIN agg g ON g.author_id = a.user_id;
$$;

-- Expires stale claims: double reviews go back to the pool, others are released.
CREATE OR REPLACE FUNCTION private.expire_review_claims()
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.review_assignments
  SET status = CASE WHEN kind = 'double' THEN 'open' ELSE 'expired' END,
      reviewer_id = CASE WHEN kind = 'double' THEN NULL ELSE reviewer_id END,
      claimed_at = CASE WHEN kind = 'double' THEN NULL ELSE claimed_at END,
      expires_at = NULL
  WHERE status = 'claimed' AND expires_at < now();
$$;
REVOKE ALL ON FUNCTION private.expire_review_claims() FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.next_review_archive(UUID[]);

-- Next review task (blind: never returns who wrote the case).
--   1. resume my unfinished claims   2. ~10%: a gold case
--   3. an open second review         4. a new archive to sample (client picks cases, then claims)
CREATE OR REPLACE FUNCTION public.next_review_task()
RETURNS TABLE (
  kind TEXT,
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT,
  uploaded_at TIMESTAMPTZ,
  tier TEXT,
  sample_rate NUMERIC,
  cases_to_review INTEGER,
  assignments JSONB
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_me UUID := (select auth.uid());
  v_assignment public.review_assignments%ROWTYPE;
  v_gold public.review_gold_cases%ROWTYPE;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  PERFORM private.expire_review_claims();

  -- 1. Resume
  RETURN QUERY
  SELECT 'resume'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate,
         count(*)::INTEGER,
         jsonb_agg(jsonb_build_object('assignment_id', a.id, 'case_id', a.case_id) ORDER BY a.claimed_at, a.case_id)
  FROM public.review_assignments a
  JOIN public.corpus_uploads u ON u.id = a.upload_id
  LEFT JOIN private.contributor_review_quality() q ON q.user_id = u.uploaded_by
  WHERE a.reviewer_id = v_me AND a.status = 'claimed' AND NOT u.is_trashed
  GROUP BY u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate
  ORDER BY min(a.claimed_at)
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  -- 2. Gold (about one task in ten)
  IF random() < 0.10 THEN
    SELECT g.* INTO v_gold
    FROM public.review_gold_cases g
    JOIN public.corpus_uploads u ON u.id = g.upload_id
    WHERE g.is_active AND NOT u.is_trashed
      AND u.uploaded_by <> v_me AND g.created_by <> v_me
      AND g.source_reviewer_id IS DISTINCT FROM v_me
      AND NOT EXISTS (SELECT 1 FROM public.case_reviews r
                      WHERE r.upload_id = g.upload_id AND r.case_id = g.case_id AND r.reviewer_id = v_me)
      AND NOT EXISTS (SELECT 1 FROM public.review_assignments a WHERE a.gold_id = g.id AND a.reviewer_id = v_me)
    ORDER BY random()
    LIMIT 1;
    IF v_gold.id IS NOT NULL THEN
      INSERT INTO public.review_assignments (upload_id, case_id, kind, status, reviewer_id, gold_id, claimed_at, expires_at)
      VALUES (v_gold.upload_id, v_gold.case_id, 'gold', 'claimed', v_me, v_gold.id, now(), now() + interval '45 minutes')
      RETURNING * INTO v_assignment;
    END IF;
  END IF;

  -- 3. Second review
  IF v_assignment.id IS NULL THEN
    UPDATE public.review_assignments a
    SET status = 'claimed', reviewer_id = v_me, claimed_at = now(), expires_at = now() + interval '45 minutes'
    WHERE a.id = (
      SELECT a2.id FROM public.review_assignments a2
      JOIN public.corpus_uploads u ON u.id = a2.upload_id
      WHERE a2.kind = 'double' AND a2.status = 'open' AND NOT u.is_trashed
        AND u.uploaded_by <> v_me AND a2.exclude_reviewer_id IS DISTINCT FROM v_me
        AND NOT EXISTS (SELECT 1 FROM public.case_reviews r
                        WHERE r.upload_id = a2.upload_id AND r.case_id = a2.case_id AND r.reviewer_id = v_me)
      ORDER BY a2.created_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING a.* INTO v_assignment;
  END IF;

  IF v_assignment.id IS NOT NULL THEN
    RETURN QUERY
    SELECT 'assigned'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate, 1,
           jsonb_build_array(jsonb_build_object('assignment_id', v_assignment.id, 'case_id', v_assignment.case_id))
    FROM public.corpus_uploads u
    LEFT JOIN private.contributor_review_quality() q ON q.user_id = u.uploaded_by
    WHERE u.id = v_assignment.upload_id;
    RETURN;
  END IF;

  -- 4. New archive: the contributor furthest behind their sample rate
  RETURN QUERY
  WITH busy AS (
    SELECT DISTINCT a.upload_id FROM public.review_assignments a
    WHERE a.kind = 'sample' AND a.status IN ('claimed', 'submitted')
  ),
  coverage AS (
    SELECT u.uploaded_by AS uid,
           count(*) AS total,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = u.id)) AS reviewed
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
    GROUP BY u.uploaded_by
  ),
  candidates AS (
    SELECT u.id, u.uploaded_by FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
      AND u.id NOT IN (SELECT b.upload_id FROM busy b)
      AND NOT EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM public.review_skips s WHERE s.upload_id = u.id AND s.reviewer_id = v_me)
  ),
  picked AS (
    SELECT c.uid, qq.tier, qq.sample_rate
    FROM coverage c
    JOIN private.contributor_review_quality() qq ON qq.user_id = c.uid
    WHERE EXISTS (SELECT 1 FROM candidates cd WHERE cd.uploaded_by = c.uid)
    ORDER BY c.reviewed::NUMERIC / GREATEST(c.total * qq.sample_rate, 1) ASC, random()
    LIMIT 1
  )
  SELECT 'sample'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, pk.tier, pk.sample_rate,
         CASE WHEN pk.tier IN ('new', 'at_risk') THEN 3 ELSE 2 END,
         NULL::JSONB
  FROM picked pk
  JOIN candidates cd ON cd.uploaded_by = pk.uid
  JOIN public.corpus_uploads u ON u.id = cd.id
  ORDER BY random()
  LIMIT 1;
END;
$$;
REVOKE ALL ON FUNCTION public.next_review_task() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_review_task() TO authenticated;

-- Claims the cases the reviewer sampled from a new archive.
CREATE OR REPLACE FUNCTION public.claim_review_cases(p_upload_id UUID, p_case_ids TEXT[])
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_upload public.corpus_uploads%ROWTYPE;
  v_result JSONB;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('review_claim:' || p_upload_id::TEXT));

  SELECT * INTO v_upload FROM public.corpus_uploads WHERE id = p_upload_id;
  IF NOT FOUND OR v_upload.is_trashed THEN
    RAISE EXCEPTION 'archive_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_upload.uploaded_by = v_me THEN
    RAISE EXCEPTION 'cannot_review_own_archive' USING ERRCODE = '42501';
  END IF;
  IF p_case_ids IS NULL OR cardinality(p_case_ids) NOT BETWEEN 1 AND 5
     OR EXISTS (SELECT 1 FROM unnest(p_case_ids) c WHERE c IS NULL OR char_length(trim(c)) NOT BETWEEN 1 AND 128) THEN
    RAISE EXCEPTION 'invalid_case_ids' USING ERRCODE = '22023';
  END IF;
  PERFORM private.expire_review_claims();
  IF EXISTS (SELECT 1 FROM public.review_assignments a
             WHERE a.upload_id = p_upload_id AND a.kind = 'sample' AND a.status IN ('claimed', 'submitted')) THEN
    RAISE EXCEPTION 'archive_taken' USING ERRCODE = '55P03';
  END IF;

  WITH ins AS (
    INSERT INTO public.review_assignments (upload_id, case_id, kind, status, reviewer_id, claimed_at, expires_at)
    SELECT p_upload_id, trim(c), 'sample', 'claimed', v_me, now(), now() + interval '45 minutes'
    FROM (SELECT DISTINCT c FROM unnest(p_case_ids) c) d
    RETURNING id, case_id
  )
  SELECT jsonb_agg(jsonb_build_object('assignment_id', id, 'case_id', case_id) ORDER BY case_id) INTO v_result FROM ins;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_review_cases(UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_review_cases(UUID, TEXT[]) TO authenticated;

-- Skips an archive: releases my claims on it and never offers it to me again.
CREATE OR REPLACE FUNCTION public.skip_review_archive(p_upload_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.review_assignments
  SET status = CASE WHEN kind = 'double' THEN 'open' ELSE 'skipped' END,
      reviewer_id = CASE WHEN kind = 'double' THEN NULL ELSE reviewer_id END,
      expires_at = NULL
  WHERE upload_id = p_upload_id AND reviewer_id = v_me AND status = 'claimed';
  INSERT INTO public.review_skips (reviewer_id, upload_id, reason)
  VALUES (v_me, p_upload_id, left(NULLIF(trim(COALESCE(p_reason, '')), ''), 200))
  ON CONFLICT (reviewer_id, upload_id) DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.skip_review_archive(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.skip_review_archive(UUID, TEXT) TO authenticated;

-- Validates highlighted spans: [{message_index: int >= -1, quote: 1..500 chars, note: <= 500}], at most 20.
CREATE OR REPLACE FUNCTION private.valid_review_highlights(p JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT jsonb_typeof(p) = 'array'
     AND jsonb_array_length(p) <= 20
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(p) h
       WHERE jsonb_typeof(h) <> 'object'
          OR jsonb_typeof(h -> 'message_index') <> 'number'
          OR (h ->> 'message_index')::NUMERIC < -1
          OR (h ->> 'message_index')::NUMERIC <> floor((h ->> 'message_index')::NUMERIC)
          OR jsonb_typeof(h -> 'quote') <> 'string'
          OR char_length(h ->> 'quote') NOT BETWEEN 1 AND 500
          OR (h ? 'note' AND (jsonb_typeof(h -> 'note') <> 'string' OR char_length(h ->> 'note') > 500))
     );
$$;

DROP FUNCTION IF EXISTS public.submit_case_review(UUID, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT);

-- Saves my review for one assignment (re-submitting the same assignment edits it; history is kept).
CREATE OR REPLACE FUNCTION public.submit_case_review(
  p_assignment_id UUID,
  p_scores JSONB,
  p_verdict TEXT,
  p_notes TEXT DEFAULT NULL,
  p_error_tags TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_highlights JSONB DEFAULT '[]'::JSONB,
  p_seconds_spent INTEGER DEFAULT NULL,
  p_task TEXT DEFAULT NULL,
  p_language TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_a public.review_assignments%ROWTYPE;
  v_upload public.corpus_uploads%ROWTYPE;
  v_gold public.review_gold_cases%ROWTYPE;
  v_key TEXT;
  v_val JSONB;
  v_sum NUMERIC := 0;
  v_clean JSONB := '{}'::JSONB;
  v_tags TEXT[] := ARRAY(SELECT DISTINCT t FROM unnest(COALESCE(p_error_tags, ARRAY[]::TEXT[])) t ORDER BY t);
  v_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
  v_row public.case_reviews%ROWTYPE;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_a FROM public.review_assignments WHERE id = p_assignment_id FOR UPDATE;
  IF NOT FOUND OR v_a.reviewer_id IS DISTINCT FROM v_me OR v_a.status NOT IN ('claimed', 'submitted') THEN
    RAISE EXCEPTION 'assignment_not_yours' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_upload FROM public.corpus_uploads WHERE id = v_a.upload_id;
  IF NOT FOUND OR v_upload.is_trashed THEN
    RAISE EXCEPTION 'archive_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_upload.uploaded_by = v_me THEN
    RAISE EXCEPTION 'cannot_review_own_archive' USING ERRCODE = '42501';
  END IF;
  IF p_verdict IS NULL OR p_verdict NOT IN ('approved', 'needs_fix', 'rejected') THEN
    RAISE EXCEPTION 'invalid_verdict' USING ERRCODE = '22023';
  END IF;
  IF p_verdict <> 'approved' AND v_notes IS NULL THEN
    RAISE EXCEPTION 'notes_required' USING ERRCODE = '22023';
  END IF;
  IF NOT (v_tags <@ private.case_review_error_tags()) THEN
    RAISE EXCEPTION 'invalid_error_tag' USING ERRCODE = '22023';
  END IF;
  IF p_verdict <> 'approved' AND cardinality(v_tags) = 0 THEN
    RAISE EXCEPTION 'error_tags_required' USING ERRCODE = '22023';
  END IF;
  IF NOT private.valid_review_highlights(COALESCE(p_highlights, '[]'::JSONB)) THEN
    RAISE EXCEPTION 'invalid_highlights' USING ERRCODE = '22023';
  END IF;

  FOREACH v_key IN ARRAY private.case_review_criteria() LOOP
    v_val := p_scores -> v_key;
    IF v_val IS NULL OR jsonb_typeof(v_val) <> 'number'
       OR (v_val #>> '{}')::NUMERIC NOT IN (1, 2, 3, 4, 5) THEN
      RAISE EXCEPTION 'invalid_score_%', v_key USING ERRCODE = '22023';
    END IF;
    v_sum := v_sum + (v_val #>> '{}')::NUMERIC;
    v_clean := v_clean || jsonb_build_object(v_key, (v_val #>> '{}')::INTEGER);
  END LOOP;

  INSERT INTO public.case_reviews AS cr (
    upload_id, corpus_seq, case_id, task, language, author_id, reviewer_id, scores, overall, verdict,
    notes, assignment_kind, error_tags, highlights, seconds_spent, rubric_version
  ) VALUES (
    v_upload.id, v_upload.corpus_seq, v_a.case_id, left(p_task, 80), left(p_language, 16),
    v_upload.uploaded_by, v_me, v_clean,
    round(v_sum / cardinality(private.case_review_criteria()), 2), p_verdict, left(v_notes, 2000),
    v_a.kind, v_tags, COALESCE(p_highlights, '[]'::JSONB),
    CASE WHEN p_seconds_spent IS NULL THEN NULL ELSE LEAST(GREATEST(p_seconds_spent, 0), 86400) END, 'v2'
  )
  ON CONFLICT (upload_id, case_id, reviewer_id) DO UPDATE SET
    scores = EXCLUDED.scores, overall = EXCLUDED.overall, verdict = EXCLUDED.verdict,
    notes = EXCLUDED.notes, error_tags = EXCLUDED.error_tags, highlights = EXCLUDED.highlights,
    seconds_spent = COALESCE(EXCLUDED.seconds_spent, cr.seconds_spent),
    task = COALESCE(EXCLUDED.task, cr.task), language = COALESCE(EXCLUDED.language, cr.language),
    rubric_version = EXCLUDED.rubric_version, updated_at = now()
  RETURNING cr.* INTO v_row;

  IF v_a.kind = 'gold' THEN
    SELECT * INTO v_gold FROM public.review_gold_cases WHERE id = v_a.gold_id;
    UPDATE public.review_assignments SET gold_passed = (
      p_verdict = v_gold.expected_verdict
      AND (v_gold.expected_verdict = 'approved' OR cardinality(v_gold.expected_tags) = 0 OR v_tags && v_gold.expected_tags)
    ) WHERE id = v_a.id;
  END IF;

  IF v_a.status = 'claimed' THEN
    UPDATE public.review_assignments
    SET status = 'submitted', submitted_at = now(), expires_at = NULL
    WHERE id = v_a.id;

    -- About one sampled case in ten gets an independent second review.
    IF v_a.kind = 'sample' AND random() < 0.10 AND NOT EXISTS (
      SELECT 1 FROM public.review_assignments d
      WHERE d.upload_id = v_a.upload_id AND d.case_id = v_a.case_id AND d.kind = 'double'
    ) THEN
      INSERT INTO public.review_assignments (upload_id, case_id, kind, status, exclude_reviewer_id)
      VALUES (v_a.upload_id, v_a.case_id, 'double', 'open', v_me);
    END IF;
  END IF;

  PERFORM private.refresh_case_quality(v_a.upload_id, v_a.case_id);
  RETURN jsonb_build_object('review_id', v_row.id, 'overall', v_row.overall);
END;
$$;
REVOKE ALL ON FUNCTION public.submit_case_review(UUID, JSONB, TEXT, TEXT, TEXT[], JSONB, INTEGER, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_case_review(UUID, JSONB, TEXT, TEXT, TEXT[], JSONB, INTEGER, TEXT, TEXT) TO authenticated;

-- Disputed cases for adjudication (reviewers shown as "Reviewer 1/2", not by name).
CREATE OR REPLACE FUNCTION public.list_disputed_cases()
RETURNS TABLE (
  upload_id UUID,
  case_id TEXT,
  corpus_seq INTEGER,
  storage_path TEXT,
  task TEXT,
  language TEXT,
  reviews JSONB,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT q.upload_id, q.case_id, q.corpus_seq, u.storage_path, q.task, q.language,
         (SELECT jsonb_agg(jsonb_build_object(
                    'label', 'Reviewer ' || rn, 'scores', r.scores, 'overall', r.overall,
                    'verdict', r.verdict, 'notes', r.notes, 'error_tags', r.error_tags,
                    'highlights', r.highlights) ORDER BY rn)
          FROM (SELECT r0.*, row_number() OVER (ORDER BY r0.created_at) AS rn
                FROM public.case_reviews r0
                WHERE r0.upload_id = q.upload_id AND r0.case_id = q.case_id) r),
         q.updated_at
  FROM public.case_quality q
  JOIN public.corpus_uploads u ON u.id = q.upload_id
  WHERE q.status = 'disputed' AND q.author_id <> (select auth.uid()) AND NOT u.is_trashed
  ORDER BY q.updated_at
  LIMIT 50;
END;
$$;
REVOKE ALL ON FUNCTION public.list_disputed_cases() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_disputed_cases() TO authenticated;

-- Final decision on a disputed case.
CREATE OR REPLACE FUNCTION public.adjudicate_case(
  p_upload_id UUID,
  p_case_id TEXT,
  p_verdict TEXT,
  p_overall NUMERIC,
  p_notes TEXT
)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_q public.case_quality%ROWTYPE;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_q FROM public.case_quality WHERE upload_id = p_upload_id AND case_id = p_case_id;
  IF NOT FOUND OR v_q.status NOT IN ('disputed', 'adjudicated') THEN
    RAISE EXCEPTION 'not_disputed' USING ERRCODE = '22023';
  END IF;
  IF v_q.author_id = v_me THEN
    RAISE EXCEPTION 'cannot_review_own_archive' USING ERRCODE = '42501';
  END IF;
  IF p_verdict IS NULL OR p_verdict NOT IN ('approved', 'needs_fix', 'rejected') THEN
    RAISE EXCEPTION 'invalid_verdict' USING ERRCODE = '22023';
  END IF;
  IF p_overall IS NULL OR p_overall < 1 OR p_overall > 5 THEN
    RAISE EXCEPTION 'invalid_overall' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(trim(COALESCE(p_notes, '')), '') IS NULL THEN
    RAISE EXCEPTION 'notes_required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.case_adjudications (upload_id, case_id, adjudicator_id, verdict, overall, notes)
  VALUES (p_upload_id, p_case_id, v_me, p_verdict, round(p_overall, 2), left(trim(p_notes), 2000))
  ON CONFLICT (upload_id, case_id) DO UPDATE SET
    adjudicator_id = EXCLUDED.adjudicator_id, verdict = EXCLUDED.verdict, overall = EXCLUDED.overall,
    notes = EXCLUDED.notes, updated_at = now();
  PERFORM private.refresh_case_quality(p_upload_id, p_case_id);
END;
$$;
REVOKE ALL ON FUNCTION public.adjudicate_case(UUID, TEXT, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjudicate_case(UUID, TEXT, TEXT, NUMERIC, TEXT) TO authenticated;

-- Turns a submitted review into a gold case (its verdict and tags become the expected answer).
CREATE OR REPLACE FUNCTION public.make_gold_case(p_review_id UUID, p_note TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_r public.case_reviews%ROWTYPE;
  v_id UUID;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_r FROM public.case_reviews WHERE id = p_review_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'review_not_found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.review_gold_cases (
    upload_id, case_id, source_review_id, source_reviewer_id, expected_verdict, expected_tags,
    expected_overall, note, created_by
  ) VALUES (
    v_r.upload_id, v_r.case_id, v_r.id, v_r.reviewer_id, v_r.verdict, v_r.error_tags,
    v_r.overall, left(NULLIF(trim(COALESCE(p_note, '')), ''), 1000), v_me
  )
  ON CONFLICT (upload_id, case_id) DO UPDATE SET
    source_review_id = EXCLUDED.source_review_id, source_reviewer_id = EXCLUDED.source_reviewer_id,
    expected_verdict = EXCLUDED.expected_verdict, expected_tags = EXCLUDED.expected_tags,
    expected_overall = EXCLUDED.expected_overall, note = EXCLUDED.note, is_active = true
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.make_gold_case(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.make_gold_case(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_gold_case_active(p_gold_id UUID, p_active BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.review_gold_cases SET is_active = COALESCE(p_active, false) WHERE id = p_gold_id;
END;
$$;
REVOKE ALL ON FUNCTION public.set_gold_case_active(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_gold_case_active(UUID, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_gold_cases()
RETURNS TABLE (
  id UUID,
  corpus_seq INTEGER,
  case_id TEXT,
  expected_verdict TEXT,
  expected_tags TEXT[],
  expected_overall NUMERIC,
  note TEXT,
  is_active BOOLEAN,
  attempts BIGINT,
  passed BIGINT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT g.id, u.corpus_seq, g.case_id, g.expected_verdict, g.expected_tags, g.expected_overall, g.note,
         g.is_active,
         (SELECT count(*) FROM public.review_assignments a WHERE a.gold_id = g.id AND a.status = 'submitted'),
         (SELECT count(*) FROM public.review_assignments a WHERE a.gold_id = g.id AND a.gold_passed),
         g.created_at
  FROM public.review_gold_cases g
  JOIN public.corpus_uploads u ON u.id = g.upload_id
  ORDER BY g.created_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.list_gold_cases() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_gold_cases() TO authenticated;

-- Reviewer reliability: agreement on double reviews (Cohen's kappa on verdicts),
-- gold accuracy, time per case and suspiciously fast reviews (< 20 s).
CREATE OR REPLACE FUNCTION public.review_quality_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  WITH ranked AS (
    SELECT r.*, row_number() OVER (PARTITION BY r.upload_id, r.case_id ORDER BY r.created_at) AS rn
    FROM public.case_reviews r
  ),
  pairs AS (
    SELECT a.verdict AS v1, b.verdict AS v2, abs(a.overall - b.overall) AS diff,
           a.reviewer_id AS r1, b.reviewer_id AS r2
    FROM ranked a JOIN ranked b
      ON a.upload_id = b.upload_id AND a.case_id = b.case_id AND a.rn = 1 AND b.rn = 2
  ),
  pair_stats AS (
    SELECT count(*) AS n,
           avg((v1 = v2)::INT)::NUMERIC AS po,
           avg(diff) AS mad
    FROM pairs
  ),
  marg AS (
    SELECT c.verdict,
           (SELECT count(*) FROM pairs WHERE v1 = c.verdict)::NUMERIC / NULLIF((SELECT count(*) FROM pairs), 0) AS p1,
           (SELECT count(*) FROM pairs WHERE v2 = c.verdict)::NUMERIC / NULLIF((SELECT count(*) FROM pairs), 0) AS p2
    FROM (VALUES ('approved'), ('needs_fix'), ('rejected')) AS c(verdict)
  ),
  pe AS (SELECT sum(COALESCE(p1, 0) * COALESCE(p2, 0)) AS pe FROM marg),
  reviewers AS (
    SELECT r.reviewer_id,
           COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Admin') AS name,
           count(*) AS reviews,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY r.seconds_spent) AS median_seconds,
           count(*) FILTER (WHERE r.seconds_spent IS NOT NULL AND r.seconds_spent < 20) AS fast_reviews,
           (SELECT count(*) FROM public.review_assignments a
             WHERE a.reviewer_id = r.reviewer_id AND a.kind = 'gold' AND a.status = 'submitted') AS gold_attempts,
           (SELECT count(*) FROM public.review_assignments a
             WHERE a.reviewer_id = r.reviewer_id AND a.kind = 'gold' AND a.gold_passed) AS gold_passed,
           (SELECT count(*) FROM pairs x WHERE x.r1 = r.reviewer_id OR x.r2 = r.reviewer_id) AS pair_count,
           (SELECT avg((x.v1 = x.v2)::INT) FROM pairs x WHERE x.r1 = r.reviewer_id OR x.r2 = r.reviewer_id) AS pair_agreement
    FROM public.case_reviews r
    LEFT JOIN public.profiles p ON p.id = r.reviewer_id
    GROUP BY r.reviewer_id, p.full_name, p.email
  )
  SELECT jsonb_build_object(
    'pairs', (SELECT n FROM pair_stats),
    'observed_agreement', (SELECT round(po, 3) FROM pair_stats),
    'kappa', (SELECT CASE WHEN ps.n = 0 OR pe.pe >= 1 THEN NULL
                          ELSE round((ps.po - pe.pe) / (1 - pe.pe), 3) END
              FROM pair_stats ps, pe),
    'mean_abs_overall_diff', (SELECT round(mad, 2) FROM pair_stats),
    'disputed_open', (SELECT count(*) FROM public.case_quality WHERE status = 'disputed'),
    'double_open', (SELECT count(*) FROM public.review_assignments WHERE kind = 'double' AND status IN ('open', 'claimed')),
    'gold_active', (SELECT count(*) FROM public.review_gold_cases WHERE is_active),
    'reviewed_cases', (SELECT count(*) FROM public.case_quality),
    'reviewers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'reviewer_id', reviewer_id, 'name', name, 'reviews', reviews,
        'median_seconds', median_seconds, 'fast_reviews', fast_reviews,
        'gold_attempts', gold_attempts, 'gold_passed', gold_passed,
        'pair_count', pair_count, 'pair_agreement', round(pair_agreement, 3)
      ) ORDER BY reviews DESC) FROM reviewers), '[]'::JSONB)
  ) INTO v_result;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.review_quality_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_quality_summary() TO authenticated;

-- Contributor board now counts final per-case verdicts.
CREATE OR REPLACE FUNCTION public.contributor_review_stats()
RETURNS TABLE (
  user_id UUID,
  contributor_name TEXT,
  archives BIGINT,
  reviewed_archives BIGINT,
  reviewed_cases BIGINT,
  avg_overall NUMERIC,
  approved BIGINT,
  needs_fix BIGINT,
  rejected BIGINT,
  tier TEXT,
  sample_rate NUMERIC,
  last_reviewed_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT q.user_id,
         COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Contributor'),
         (SELECT count(*) FROM public.corpus_uploads u
           WHERE u.uploaded_by = q.user_id AND NOT u.is_trashed AND u.corpus_seq IS NOT NULL),
         (SELECT count(DISTINCT cq.upload_id) FROM public.case_quality cq WHERE cq.author_id = q.user_id),
         q.reviewed_cases, q.avg_overall, q.approved, q.needs_fix, q.rejected, q.tier, q.sample_rate,
         (SELECT max(cq.updated_at) FROM public.case_quality cq WHERE cq.author_id = q.user_id)
  FROM private.contributor_review_quality() q
  LEFT JOIN public.profiles p ON p.id = q.user_id
  ORDER BY q.avg_overall ASC NULLS FIRST, 3 DESC;
END;
$$;

-- ============================================================================
-- 25. Review feedback for contributors and flagged archives for admins
-- ============================================================================
-- Contributors see the final outcome of their reviewed cases (never who
-- reviewed them). Disputed cases show "under review" with no notes until an
-- admin adjudicates. Admins get a list of archives whose reviewed cases
-- suggest the whole archive needs attention.
-- Design: docs/decisions/0004-review-pipeline.md

-- My reviewed cases, newest first (author only, reviewer anonymous).
CREATE OR REPLACE FUNCTION public.my_case_feedback(p_limit INTEGER DEFAULT 100)
RETURNS TABLE (
  upload_id UUID,
  corpus_seq INTEGER,
  case_id TEXT,
  task TEXT,
  language TEXT,
  status TEXT,
  final_verdict TEXT,
  final_overall NUMERIC,
  error_tags TEXT[],
  notes TEXT[],
  highlights JSONB,
  updated_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_me UUID := (select auth.uid());
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT q.upload_id, q.corpus_seq, q.case_id, q.task, q.language, q.status,
         q.final_verdict, q.final_overall,
         CASE WHEN q.status = 'disputed' THEN ARRAY[]::TEXT[] ELSE q.error_tags END,
         CASE WHEN q.status = 'disputed' THEN ARRAY[]::TEXT[] ELSE ARRAY(
           SELECT n FROM (
             SELECT a.notes AS n, 0 AS ord, a.updated_at AS at FROM public.case_adjudications a
              WHERE a.upload_id = q.upload_id AND a.case_id = q.case_id
             UNION ALL
             SELECT r.notes, 1, r.created_at FROM public.case_reviews r
              WHERE r.upload_id = q.upload_id AND r.case_id = q.case_id AND r.notes IS NOT NULL
           ) x ORDER BY ord, at
         ) END,
         CASE WHEN q.status = 'disputed' THEN '[]'::JSONB ELSE COALESCE((
           SELECT jsonb_agg(h ORDER BY (h ->> 'message_index')::INT)
           FROM public.case_reviews r, jsonb_array_elements(r.highlights) h
           WHERE r.upload_id = q.upload_id AND r.case_id = q.case_id
         ), '[]'::JSONB) END,
         q.updated_at, q.author_acknowledged_at
  FROM public.case_quality q
  WHERE q.author_id = v_me
  ORDER BY q.updated_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
END;
$$;
REVOKE ALL ON FUNCTION public.my_case_feedback(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_case_feedback(INTEGER) TO authenticated;

-- Marks my feedback as read: one case, or everything when both arguments are null.
CREATE OR REPLACE FUNCTION public.acknowledge_case_feedback(p_upload_id UUID DEFAULT NULL, p_case_id TEXT DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_count INTEGER;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  UPDATE public.case_quality
  SET author_acknowledged_at = now()
  WHERE author_id = v_me
    AND author_acknowledged_at IS NULL
    AND status <> 'disputed'
    AND (p_upload_id IS NULL OR upload_id = p_upload_id)
    AND (p_case_id IS NULL OR case_id = p_case_id);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.acknowledge_case_feedback(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acknowledge_case_feedback(UUID, TEXT) TO authenticated;

-- Archives to look at as a whole: any rejected case, two or more needs_fix,
-- or at least half of the reviewed cases defective.
CREATE OR REPLACE FUNCTION public.archive_review_flags()
RETURNS TABLE (
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT,
  author_id UUID,
  author_name TEXT,
  reviewed_cases BIGINT,
  rejected BIGINT,
  needs_fix BIGINT,
  defect_rate NUMERIC,
  avg_overall NUMERIC,
  error_tags TEXT[],
  last_reviewed_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH agg AS (
    SELECT q.upload_id,
           count(*) AS n,
           count(*) FILTER (WHERE q.final_verdict = 'rejected') AS rej,
           count(*) FILTER (WHERE q.final_verdict = 'needs_fix') AS fix,
           avg(q.final_overall) AS avg_overall,
           max(q.updated_at) AS last_at
    FROM public.case_quality q
    WHERE q.final_verdict IS NOT NULL
    GROUP BY q.upload_id
  )
  SELECT a.upload_id, u.corpus_seq, u.storage_path, u.uploaded_by,
         COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Contributor'),
         a.n, a.rej, a.fix,
         round((a.rej + a.fix)::NUMERIC / a.n, 2),
         round(a.avg_overall, 2),
         ARRAY(SELECT DISTINCT t FROM public.case_quality q2, unnest(q2.error_tags) t
               WHERE q2.upload_id = a.upload_id ORDER BY t),
         a.last_at
  FROM agg a
  JOIN public.corpus_uploads u ON u.id = a.upload_id
  LEFT JOIN public.profiles p ON p.id = u.uploaded_by
  WHERE NOT u.is_trashed
    AND (a.rej >= 1 OR a.fix >= 2 OR (a.rej + a.fix)::NUMERIC / a.n >= 0.5)
  ORDER BY a.rej DESC, (a.rej + a.fix)::NUMERIC / a.n DESC, a.last_at DESC
  LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION public.archive_review_flags() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_review_flags() TO authenticated;

-- ============================================================================
-- 26. Training selection: quality policy, preview and frozen exports
-- ============================================================================
-- Decides which archives and cases go into a training run, using human review
-- (case_quality), contributor tiers and flagged archives. A policy is previewed
-- live; an export freezes the decision per archive so a run is reproducible.
-- This SQL is the only place the selection rule lives; the website, the CLI
-- and static-suite/r12_quality_manifest.py only read its output.
-- Design: docs/decisions/0005-training-selection.md

-- Fills defaults and validates a policy:
--   min_overall          reviewed case kept only if approved and final_overall >= this (1..5, default 3.5)
--   unreviewed_tiers     contributor tiers whose unreviewed cases are kept (default new, standard, trusted)
--   exclude_flagged      unreviewed cases of flagged archives are dropped (default true)
--   formats              'r12' (r12.1-zip/1) and/or 'legacy' (older v22 archives); default r12 only
--   tier_weights         sample weight for unreviewed cases per tier (0..1)
CREATE OR REPLACE FUNCTION private.training_policy(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v JSONB := COALESCE(p, '{}'::JSONB);
  v_min NUMERIC;
  v_tiers TEXT[];
  v_formats TEXT[];
  v_weights JSONB;
  v_key TEXT;
BEGIN
  IF jsonb_typeof(v) <> 'object' THEN
    RAISE EXCEPTION 'invalid_policy' USING ERRCODE = '22023';
  END IF;
  v_min := COALESCE((v ->> 'min_overall')::NUMERIC, 3.5);
  IF v_min < 1 OR v_min > 5 THEN
    RAISE EXCEPTION 'invalid_policy_min_overall' USING ERRCODE = '22023';
  END IF;
  v_tiers := CASE WHEN jsonb_typeof(v -> 'unreviewed_tiers') = 'array'
                  THEN ARRAY(SELECT jsonb_array_elements_text(v -> 'unreviewed_tiers'))
                  ELSE ARRAY['new', 'standard', 'trusted'] END;
  IF NOT v_tiers <@ ARRAY['new', 'standard', 'trusted', 'at_risk'] THEN
    RAISE EXCEPTION 'invalid_policy_tier' USING ERRCODE = '22023';
  END IF;
  v_formats := CASE WHEN jsonb_typeof(v -> 'formats') = 'array'
                    THEN ARRAY(SELECT jsonb_array_elements_text(v -> 'formats'))
                    ELSE ARRAY['r12'] END;
  IF cardinality(v_formats) = 0 OR NOT v_formats <@ ARRAY['r12', 'legacy'] THEN
    RAISE EXCEPTION 'invalid_policy_format' USING ERRCODE = '22023';
  END IF;
  v_weights := jsonb_build_object('trusted', 1.0, 'standard', 0.8, 'new', 0.6, 'at_risk', 0.3)
               || COALESCE(v -> 'tier_weights', '{}'::JSONB);
  FOR v_key IN SELECT jsonb_object_keys(v_weights) LOOP
    IF v_key NOT IN ('trusted', 'standard', 'new', 'at_risk')
       OR jsonb_typeof(v_weights -> v_key) <> 'number'
       OR (v_weights ->> v_key)::NUMERIC < 0 OR (v_weights ->> v_key)::NUMERIC > 1 THEN
      RAISE EXCEPTION 'invalid_policy_weight' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  RETURN jsonb_build_object(
    'min_overall', v_min,
    'unreviewed_tiers', to_jsonb(ARRAY(SELECT DISTINCT t FROM unnest(v_tiers) t ORDER BY t)),
    'exclude_flagged', COALESCE((v ->> 'exclude_flagged')::BOOLEAN, true),
    'formats', to_jsonb(ARRAY(SELECT DISTINCT f FROM unnest(v_formats) f ORDER BY f)),
    'tier_weights', v_weights
  );
END;
$$;

-- Per-archive plan for a (normalised) policy.
--   decision 'include': unreviewed cases kept with unreviewed_weight; reviewed cases follow `cases`
--   decision 'exclude': nothing from this archive (reason says why)
--   cases: [{case_id, include, weight, reason}] for every reviewed case of the archive
-- Reviewed, approved cases at or above min_overall are kept with weight final_overall / 5 even when
-- the archive's unreviewed cases are dropped (a person checked them).
CREATE OR REPLACE FUNCTION private.training_archive_plan(p_policy JSONB)
RETURNS TABLE (
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT,
  sha256 TEXT,
  format TEXT,
  author_id UUID,
  tier TEXT,
  case_count INTEGER,
  decision TEXT,
  reason TEXT,
  unreviewed_weight NUMERIC,
  cases JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH pol AS (SELECT private.training_policy(p_policy) AS p),
  tiers AS (SELECT q.user_id, q.tier FROM private.contributor_review_quality() q),
  flags AS (
    SELECT cq.upload_id
    FROM public.case_quality cq
    WHERE cq.final_verdict IS NOT NULL
    GROUP BY cq.upload_id
    HAVING count(*) FILTER (WHERE cq.final_verdict = 'rejected') >= 1
        OR count(*) FILTER (WHERE cq.final_verdict = 'needs_fix') >= 2
        OR count(*) FILTER (WHERE cq.final_verdict <> 'approved')::NUMERIC / count(*) >= 0.5
  ),
  reviewed AS (
    SELECT cq.upload_id,
           jsonb_agg(jsonb_build_object(
             'case_id', cq.case_id,
             'include', COALESCE(cq.final_verdict = 'approved' AND cq.final_overall >= (pol.p ->> 'min_overall')::NUMERIC, false),
             'weight', CASE WHEN cq.final_verdict = 'approved' AND cq.final_overall >= (pol.p ->> 'min_overall')::NUMERIC
                            THEN round(cq.final_overall / 5, 2) ELSE 0 END,
             'reason', CASE
               WHEN cq.status = 'disputed' THEN 'disputed'
               WHEN cq.final_verdict = 'rejected' THEN 'rejected'
               WHEN cq.final_verdict = 'needs_fix' THEN 'needs_fix'
               WHEN cq.final_overall < (pol.p ->> 'min_overall')::NUMERIC THEN 'below_min_overall'
               ELSE 'human_approved' END
           ) ORDER BY cq.case_id) AS cases
    FROM public.case_quality cq, pol
    GROUP BY cq.upload_id
  ),
  base AS (
    SELECT u.id, u.corpus_seq, u.storage_path, u.sha256,
           CASE WHEN u.format_version = 'r12.1-zip/1' THEN 'r12' ELSE 'legacy' END AS fmt,
           u.uploaded_by, COALESCE(t.tier, 'new') AS tier,
           COALESCE((u.r12_summary ->> 'case_count')::INTEGER, cardinality(u.v21_case_raw_hashes)) AS case_count,
           (f.upload_id IS NOT NULL) AS flagged,
           r.cases
    FROM public.corpus_uploads u
    LEFT JOIN tiers t ON t.user_id = u.uploaded_by
    LEFT JOIN flags f ON f.upload_id = u.id
    LEFT JOIN reviewed r ON r.upload_id = u.id
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.status <> 'failed'
  )
  SELECT b.id, b.corpus_seq, b.storage_path, b.sha256, b.fmt, b.uploaded_by, b.tier, b.case_count,
         d.decision, d.reason,
         CASE WHEN d.decision = 'include' THEN (pol.p -> 'tier_weights' ->> b.tier)::NUMERIC ELSE 0 END,
         COALESCE(b.cases, '[]'::JSONB)
  FROM base b, pol,
  LATERAL (
    SELECT CASE
             WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'exclude'
             WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'exclude'
             WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'exclude'
             ELSE 'include' END AS decision,
           CASE
             WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'format_excluded'
             WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'flagged_archive'
             WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'tier_excluded'
             ELSE 'included' END AS reason
  ) d;
$$;
REVOKE ALL ON FUNCTION private.training_archive_plan(JSONB) FROM PUBLIC, anon, authenticated;

-- Totals for a plan (shared by the live preview and frozen exports).
CREATE OR REPLACE FUNCTION private.training_plan_summary(p_policy JSONB)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH plan AS (SELECT * FROM private.training_archive_plan(p_policy)),
  cs AS (
    SELECT p.upload_id, p.decision, c
    FROM plan p, jsonb_array_elements(p.cases) c
  ),
  per_archive AS (
    SELECT p.*,
           (SELECT count(*) FROM jsonb_array_elements(p.cases)) AS reviewed_n,
           (SELECT count(*) FROM jsonb_array_elements(p.cases) c WHERE (c ->> 'include')::BOOLEAN) AS kept_reviewed
    FROM plan p
  )
  SELECT jsonb_build_object(
    'policy', private.training_policy(p_policy),
    'archives_total', (SELECT count(*) FROM plan),
    'archives_included', (SELECT count(*) FROM plan WHERE decision = 'include'),
    'archives_excluded', (SELECT COALESCE(jsonb_object_agg(reason, n), '{}'::JSONB) FROM (
        SELECT reason, count(*) AS n FROM plan WHERE decision = 'exclude' GROUP BY reason) x),
    -- Estimated cases: all cases of included archives minus dropped reviewed ones,
    -- plus kept reviewed cases of excluded archives. Archives with unknown counts are skipped.
    'cases_estimated', (SELECT COALESCE(sum(
        CASE WHEN decision = 'include' THEN COALESCE(case_count, 0) - (reviewed_n - kept_reviewed)
             ELSE kept_reviewed END), 0) FROM per_archive),
    'archives_unknown_case_count', (SELECT count(*) FROM plan WHERE decision = 'include' AND case_count IS NULL),
    'cases_human_approved', (SELECT count(*) FROM cs WHERE (c ->> 'include')::BOOLEAN),
    'cases_dropped_by_review', (SELECT COALESCE(jsonb_object_agg(reason, n), '{}'::JSONB) FROM (
        SELECT c ->> 'reason' AS reason, count(*) AS n FROM cs WHERE NOT (c ->> 'include')::BOOLEAN GROUP BY 1) x),
    'by_tier', (SELECT jsonb_object_agg(tier, jsonb_build_object('included', inc, 'excluded', exc)) FROM (
        SELECT tier, count(*) FILTER (WHERE decision = 'include') AS inc, count(*) FILTER (WHERE decision = 'exclude') AS exc
        FROM plan GROUP BY tier) x),
    'by_format', (SELECT jsonb_object_agg(format, jsonb_build_object('included', inc, 'excluded', exc)) FROM (
        SELECT format, count(*) FILTER (WHERE decision = 'include') AS inc, count(*) FILTER (WHERE decision = 'exclude') AS exc
        FROM plan GROUP BY format) x)
  );
$$;
REVOKE ALL ON FUNCTION private.training_plan_summary(JSONB) FROM PUBLIC, anon, authenticated;

-- Live preview of a policy (admin only).
CREATE OR REPLACE FUNCTION public.training_selection_preview(p_policy JSONB DEFAULT '{}'::JSONB)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN private.training_plan_summary(p_policy);
END;
$$;
REVOKE ALL ON FUNCTION public.training_selection_preview(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.training_selection_preview(JSONB) TO authenticated;

-- --- Frozen exports
CREATE TABLE IF NOT EXISTS public.training_exports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  policy JSONB NOT NULL,
  summary JSONB NOT NULL,
  archive_count INTEGER NOT NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.training_exports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read training exports" ON public.training_exports;
CREATE POLICY "Admins read training exports" ON public.training_exports
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.training_exports FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.training_exports TO authenticated;
GRANT ALL ON public.training_exports TO service_role;

-- One row per included archive (or excluded archive that still has human-approved cases).
CREATE TABLE IF NOT EXISTS public.training_export_items (
  export_id UUID NOT NULL REFERENCES public.training_exports(id) ON DELETE CASCADE,
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  corpus_seq INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  sha256 TEXT,
  format TEXT NOT NULL,
  tier TEXT NOT NULL,
  -- Weight for cases with no review; 0 means only the listed cases are used.
  unreviewed_weight NUMERIC(4, 2) NOT NULL,
  cases JSONB NOT NULL,
  PRIMARY KEY (export_id, upload_id)
);
CREATE INDEX IF NOT EXISTS idx_training_export_items_seq ON public.training_export_items (export_id, corpus_seq);
ALTER TABLE public.training_export_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read training export items" ON public.training_export_items;
CREATE POLICY "Admins read training export items" ON public.training_export_items
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.training_export_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.training_export_items TO authenticated;
GRANT ALL ON public.training_export_items TO service_role;

-- Freezes the current plan for a policy. Returns the export id.
CREATE OR REPLACE FUNCTION public.create_training_export(p_name TEXT, p_policy JSONB DEFAULT '{}'::JSONB)
RETURNS UUID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_id UUID;
  v_policy JSONB := private.training_policy(p_policy);
  v_count INTEGER;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(trim(COALESCE(p_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'name_required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.training_exports (name, policy, summary, archive_count, created_by)
  VALUES (left(trim(p_name), 120), v_policy, private.training_plan_summary(v_policy), 0, v_me)
  RETURNING id INTO v_id;

  INSERT INTO public.training_export_items (
    export_id, upload_id, corpus_seq, storage_path, sha256, format, tier, unreviewed_weight, cases
  )
  SELECT v_id, p.upload_id, p.corpus_seq, p.storage_path, p.sha256, p.format, p.tier,
         p.unreviewed_weight, p.cases
  FROM private.training_archive_plan(v_policy) p
  WHERE p.decision = 'include'
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p.cases) c WHERE (c ->> 'include')::BOOLEAN);
  GET DIAGNOSTICS v_count = ROW_COUNT;

  UPDATE public.training_exports SET archive_count = v_count WHERE id = v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_training_export(TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_training_export(TEXT, JSONB) TO authenticated;

-- ============================================================================
-- 27. Creation quality: exemplar library and defect trends
-- ============================================================================
-- Moves quality earlier, to when cases are written: admins feature excellent
-- human-approved cases as anonymous exemplars that every contributor can read,
-- and see which defects are rising (by week, task and contributor) so the
-- generator prompt can be fixed where it fails.
-- Design: docs/decisions/0006-creation-quality.md

-- Minimum final score for an exemplar (also in src/features/review/review.constants.ts).
CREATE OR REPLACE FUNCTION private.exemplar_min_overall()
RETURNS NUMERIC
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT 4.5::NUMERIC; $$;

-- Snapshot of the case content, so contributors never need access to the author's archive.
CREATE TABLE IF NOT EXISTS public.case_exemplars (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  task TEXT NOT NULL CHECK (char_length(task) BETWEEN 1 AND 80),
  language TEXT CHECK (language IS NULL OR char_length(language) <= 16),
  overall NUMERIC(3, 2) NOT NULL,
  content JSONB NOT NULL,
  note TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT case_exemplars_unique_case UNIQUE (upload_id, case_id)
);
CREATE INDEX IF NOT EXISTS idx_case_exemplars_task ON public.case_exemplars (task, created_at DESC) WHERE is_active;
ALTER TABLE public.case_exemplars ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read exemplars" ON public.case_exemplars;
CREATE POLICY "Admins read exemplars" ON public.case_exemplars
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
-- Contributors read exemplars only through list_case_exemplars() (no upload id, no author).
REVOKE ALL ON public.case_exemplars FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.case_exemplars TO authenticated;
GRANT ALL ON public.case_exemplars TO service_role;

-- Human-approved cases good enough to feature, not featured yet (admin).
CREATE OR REPLACE FUNCTION public.list_exemplar_candidates()
RETURNS TABLE (
  upload_id UUID,
  case_id TEXT,
  corpus_seq INTEGER,
  storage_path TEXT,
  task TEXT,
  language TEXT,
  final_overall NUMERIC,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT q.upload_id, q.case_id, q.corpus_seq, u.storage_path, q.task, q.language, q.final_overall, q.updated_at
  FROM public.case_quality q
  JOIN public.corpus_uploads u ON u.id = q.upload_id
  WHERE q.final_verdict = 'approved' AND q.final_overall >= private.exemplar_min_overall()
    AND NOT u.is_trashed
    AND NOT EXISTS (SELECT 1 FROM public.case_exemplars e WHERE e.upload_id = q.upload_id AND e.case_id = q.case_id)
  ORDER BY q.final_overall DESC, q.updated_at DESC
  LIMIT 100;
END;
$$;
REVOKE ALL ON FUNCTION public.list_exemplar_candidates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_exemplar_candidates() TO authenticated;

-- Features a case. The content is the normalised case the admin's browser read from the archive:
-- {caseId, task, language, difficulty, messages[], exhibits[], answer}, at most 400 KB.
CREATE OR REPLACE FUNCTION public.feature_exemplar(
  p_upload_id UUID,
  p_case_id TEXT,
  p_content JSONB,
  p_note TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_q public.case_quality%ROWTYPE;
  v_id UUID;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_q FROM public.case_quality WHERE upload_id = p_upload_id AND case_id = p_case_id;
  IF NOT FOUND OR v_q.final_verdict IS DISTINCT FROM 'approved' OR v_q.final_overall < private.exemplar_min_overall() THEN
    RAISE EXCEPTION 'not_exemplar_quality' USING ERRCODE = '22023';
  END IF;
  IF p_content IS NULL OR jsonb_typeof(p_content) <> 'object'
     OR jsonb_typeof(p_content -> 'messages') <> 'array' OR jsonb_array_length(p_content -> 'messages') = 0
     OR p_content ->> 'caseId' IS DISTINCT FROM p_case_id THEN
    RAISE EXCEPTION 'invalid_exemplar_content' USING ERRCODE = '22023';
  END IF;
  IF octet_length(p_content::TEXT) > 400000 THEN
    RAISE EXCEPTION 'exemplar_too_large' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.case_exemplars (upload_id, case_id, task, language, overall, content, note, created_by)
  VALUES (
    p_upload_id, p_case_id, COALESCE(NULLIF(v_q.task, ''), left(p_content ->> 'task', 80), 'unknown'),
    COALESCE(v_q.language, left(p_content ->> 'language', 16)), v_q.final_overall, p_content,
    left(NULLIF(trim(COALESCE(p_note, '')), ''), 1000), v_me
  )
  ON CONFLICT (upload_id, case_id) DO UPDATE SET
    content = EXCLUDED.content, note = EXCLUDED.note, overall = EXCLUDED.overall, is_active = true
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.feature_exemplar(UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.feature_exemplar(UUID, TEXT, JSONB, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_exemplar_active(p_id UUID, p_active BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.case_exemplars SET is_active = COALESCE(p_active, false) WHERE id = p_id;
END;
$$;
REVOKE ALL ON FUNCTION public.set_exemplar_active(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_exemplar_active(UUID, BOOLEAN) TO authenticated;

-- Exemplars for every signed-in user. Admins also see inactive ones (to switch them back on).
CREATE OR REPLACE FUNCTION public.list_case_exemplars(p_task TEXT DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  task TEXT,
  language TEXT,
  overall NUMERIC,
  note TEXT,
  content JSONB,
  is_active BOOLEAN,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_admin BOOLEAN := private.is_current_user_admin();
BEGIN
  IF (select auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT e.id, e.task, e.language, e.overall, e.note, e.content, e.is_active, e.created_at
  FROM public.case_exemplars e
  JOIN public.corpus_uploads u ON u.id = e.upload_id
  WHERE (e.is_active OR v_admin) AND NOT u.is_trashed
    AND (p_task IS NULL OR e.task = p_task)
  ORDER BY e.task, e.overall DESC, e.created_at DESC
  LIMIT 100;
END;
$$;
REVOKE ALL ON FUNCTION public.list_case_exemplars(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_case_exemplars(TEXT) TO authenticated;

-- Which defects are common, and where: per week, per task and per contributor (admin).
-- Uses final per-case outcomes (case_quality), so a case reviewed twice counts once.
CREATE OR REPLACE FUNCTION public.defect_trends(p_weeks INTEGER DEFAULT 12)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_since TIMESTAMPTZ := date_trunc('week', now()) - make_interval(weeks => LEAST(GREATEST(COALESCE(p_weeks, 12), 1), 52) - 1);
  v_result JSONB;
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  WITH q AS (
    SELECT cq.*, (cq.final_verdict <> 'approved') AS defective
    FROM public.case_quality cq
    WHERE cq.final_verdict IS NOT NULL AND cq.updated_at >= v_since
  ),
  tags AS (SELECT q.*, t AS tag FROM q, unnest(q.error_tags) t),
  tag_totals AS (SELECT tag, count(*) AS n FROM tags GROUP BY tag),
  weeks AS (
    SELECT date_trunc('week', updated_at) AS wk, count(*) AS reviewed, count(*) FILTER (WHERE defective) AS defective
    FROM q GROUP BY 1
  ),
  week_tags AS (
    SELECT date_trunc('week', updated_at) AS wk, tag, count(*) AS n FROM tags GROUP BY 1, 2
  ),
  tasks AS (
    SELECT COALESCE(task, 'unknown') AS task, count(*) AS reviewed, count(*) FILTER (WHERE defective) AS defective
    FROM q GROUP BY 1
  ),
  task_tags AS (
    SELECT COALESCE(task, 'unknown') AS task, tag, count(*) AS n,
           row_number() OVER (PARTITION BY COALESCE(task, 'unknown') ORDER BY count(*) DESC, tag) AS rn
    FROM tags GROUP BY 1, 2
  ),
  people AS (
    SELECT author_id, count(*) AS reviewed, count(*) FILTER (WHERE defective) AS defective FROM q GROUP BY 1
  ),
  people_tags AS (
    SELECT author_id, tag, count(*) AS n,
           row_number() OVER (PARTITION BY author_id ORDER BY count(*) DESC, tag) AS rn
    FROM tags GROUP BY 1, 2
  )
  SELECT jsonb_build_object(
    'since', v_since,
    'reviewed', (SELECT count(*) FROM q),
    'defective', (SELECT count(*) FROM q WHERE defective),
    'tags', COALESCE((SELECT jsonb_agg(jsonb_build_object('tag', tag, 'count', n) ORDER BY n DESC, tag) FROM tag_totals), '[]'::JSONB),
    'weeks', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'week', w.wk, 'reviewed', w.reviewed, 'defective', w.defective,
        'tags', COALESCE((SELECT jsonb_object_agg(wt.tag, wt.n) FROM week_tags wt WHERE wt.wk = w.wk), '{}'::JSONB)
      ) ORDER BY w.wk) FROM weeks w), '[]'::JSONB),
    'by_task', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'task', t.task, 'reviewed', t.reviewed, 'defective', t.defective,
        'top_tags', COALESCE((SELECT jsonb_agg(jsonb_build_object('tag', tt.tag, 'count', tt.n) ORDER BY tt.rn)
                              FROM task_tags tt WHERE tt.task = t.task AND tt.rn <= 3), '[]'::JSONB)
      ) ORDER BY t.defective DESC, t.reviewed DESC) FROM tasks t), '[]'::JSONB),
    'by_contributor', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'name', COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Contributor'),
        'reviewed', pe.reviewed, 'defective', pe.defective,
        'top_tags', COALESCE((SELECT jsonb_agg(jsonb_build_object('tag', pt.tag, 'count', pt.n) ORDER BY pt.rn)
                              FROM people_tags pt WHERE pt.author_id = pe.author_id AND pt.rn <= 3), '[]'::JSONB)
      ) ORDER BY pe.defective DESC, pe.reviewed DESC)
      FROM people pe LEFT JOIN public.profiles p ON p.id = pe.author_id), '[]'::JSONB)
  ) INTO v_result;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.defect_trends(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.defect_trends(INTEGER) TO authenticated;

-- ============================================================================
-- 28. Durable upload intake: fast duplicate checks and staged-upload recovery
-- ============================================================================
-- A browser upload stores the ZIP first (<owner>/.staging_*.zip), then commits
-- its row with submit_corpus_uploads_batch. When that commit timed out, the
-- bytes stayed in storage with no row, the contributor was told to upload
-- again, and orphan cleanup could later delete them. Two fixes:
--   1. The case-hash duplicate check used a GIN "&&" overlap that slows down
--      sharply above ~100 hashes (0.5-2 s for one 8-file batch, run twice,
--      the second time under the global serial lock). A btree lookup table
--      replaces it, so a batch commit no longer queues behind another.
--   2. Staged bytes are never thrown away: orphan cleanup skips .staging_
--      objects unless they are a byte-identical copy of a committed archive,
--      and corpus-upload?action=recover_staged_uploads (pg_cron, every 15 min)
--      screens each unreferenced staged ZIP and commits it for its owner.
-- Design: docs/decisions/0007-durable-upload-intake.md

-- ----------------------------------------------------------------------------
-- 1. Case-hash lookup table (btree), kept in step with corpus_uploads
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.corpus_case_hashes (
  hash TEXT NOT NULL,
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  PRIMARY KEY (hash, upload_id)
);
CREATE INDEX IF NOT EXISTS idx_corpus_case_hashes_upload ON public.corpus_case_hashes (upload_id);
ALTER TABLE public.corpus_case_hashes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_case_hashes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_case_hashes TO service_role;

CREATE OR REPLACE FUNCTION private.sync_corpus_case_hashes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.v21_case_raw_hashes IS NOT DISTINCT FROM NEW.v21_case_raw_hashes THEN
    RETURN NULL;
  END IF;
  DELETE FROM public.corpus_case_hashes WHERE upload_id = NEW.id;
  IF NEW.v21_case_raw_hashes IS NOT NULL THEN
    INSERT INTO public.corpus_case_hashes (hash, upload_id)
    SELECT DISTINCT h, NEW.id
    FROM unnest(NEW.v21_case_raw_hashes) AS h
    WHERE NULLIF(trim(h), '') IS NOT NULL
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_corpus_case_hashes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_corpus_case_hashes ON public.corpus_uploads;
CREATE TRIGGER trg_sync_corpus_case_hashes
  AFTER INSERT OR UPDATE OF v21_case_raw_hashes ON public.corpus_uploads
  FOR EACH ROW
  EXECUTE FUNCTION private.sync_corpus_case_hashes();

INSERT INTO public.corpus_case_hashes (hash, upload_id)
SELECT DISTINCT h, u.id
FROM public.corpus_uploads u, LATERAL unnest(u.v21_case_raw_hashes) AS h
WHERE u.v21_case_raw_hashes IS NOT NULL AND NULLIF(trim(h), '') IS NOT NULL
ON CONFLICT DO NOTHING;
ANALYZE public.corpus_case_hashes;

-- Hashes from p_hashes that an active (not trashed, not failed) upload already holds.
CREATE OR REPLACE FUNCTION private.active_case_hash_matches(p_hashes TEXT[], p_exclude_upload UUID)
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- Join on unnest, not "= ANY(array)": with ~1,000 keys the planner otherwise
  -- picks a bitmap scan that is 20-40x slower.
  SELECT COALESCE(array_agg(DISTINCT x.hash), ARRAY[]::TEXT[])
  FROM unnest(p_hashes) AS k(hash)
  JOIN public.corpus_case_hashes x ON x.hash = k.hash
  JOIN public.corpus_uploads u ON u.id = x.upload_id
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
    AND (p_exclude_upload IS NULL OR u.id <> p_exclude_upload);
$$;
REVOKE ALL ON FUNCTION private.active_case_hash_matches(TEXT[], UUID) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Duplicate checks use the lookup table (bodies otherwise unchanged)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_corpus_duplicates_batch(p_items jsonb)
 RETURNS TABLE(item_id text, is_duplicate boolean, match_type text, reason text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '30s'
AS $function$
DECLARE
  v_ids TEXT[];
  v_shas TEXT[];
  v_contents TEXT[];
  v_v21_batches TEXT[];
  v_case_raw_json JSONB[];
  v_case_id_json JSONB[];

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

  SELECT
    array_agg(t.elem->>'id' ORDER BY t.ord),
    array_agg(NULLIF(lower(trim(t.elem->>'sha256')), '') ORDER BY t.ord),
    array_agg(NULLIF(lower(trim(t.elem->>'content_sha256')), '') ORDER BY t.ord),
    array_agg(NULLIF(trim(t.elem->>'batch_id'), '') ORDER BY t.ord),
    array_agg(CASE WHEN jsonb_typeof(t.elem->'case_raw_hashes') = 'array' THEN t.elem->'case_raw_hashes' ELSE '[]'::jsonb END ORDER BY t.ord),
    array_agg(CASE WHEN jsonb_typeof(t.elem->'case_ids') = 'array' THEN t.elem->'case_ids' ELSE '[]'::jsonb END ORDER BY t.ord)
  INTO v_ids, v_shas, v_contents, v_v21_batches, v_case_raw_json, v_case_id_json
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
  WHERE t.ord <= 500;

  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_shas) x WHERE x IS NOT NULL) INTO v_all_shas;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_contents) x WHERE x IS NOT NULL) INTO v_all_contents;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_v21_batches) x WHERE x IS NOT NULL) INTO v_all_v21_batches;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_case_raw_json) j, LATERAL jsonb_array_elements_text(j) x WHERE NULLIF(trim(x), '') IS NOT NULL) INTO v_all_case_hashes;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_case_id_json) j, LATERAL jsonb_array_elements_text(j) x WHERE NULLIF(trim(x), '') IS NOT NULL) INTO v_all_case_ids;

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
    v_matched_upload_case_hashes := private.active_case_hash_matches(v_all_case_hashes, NULL);

    WITH raw_hits AS MATERIALIZED (
      SELECT c.batch_id, c.raw_sha256
      FROM unnest(v_all_case_hashes) AS k(h)
      JOIN public.corpus_index_cases c ON c.raw_sha256 = k.h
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
      FROM unnest(v_all_case_ids) AS k(cid)
      JOIN public.corpus_index_cases c ON c.cid = k.cid
    )
    SELECT COALESCE(array_agg(DISTINCT r.cid), ARRAY[]::TEXT[])
    INTO v_matched_idx_case_ids
    FROM cid_hits r
    JOIN public.corpus_index_batches b ON b.batch_id = r.batch_id
    WHERE b.indexed_active = true;
  END IF;

  RETURN QUERY
  WITH parsed AS (
    SELECT
      u.ord,
      u.item_id,
      u.sha256,
      u.content_sha256,
      u.v21_batch_id,
      ARRAY(SELECT jsonb_array_elements_text(u.case_raw_json)) AS case_raw_hashes,
      ARRAY(SELECT jsonb_array_elements_text(u.case_id_json)) AS case_ids
    FROM unnest(v_ids, v_shas, v_contents, v_v21_batches, v_case_raw_json, v_case_id_json)
      WITH ORDINALITY AS u(item_id, sha256, content_sha256, v21_batch_id, case_raw_json, case_id_json, ord)
  )
  SELECT
    i.item_id,
    (m.match_type IS NOT NULL) AS is_duplicate,
    m.match_type,
    m.reason
  FROM parsed i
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
$function$;

CREATE OR REPLACE FUNCTION public.submit_corpus_uploads_batch(p_items jsonb)
 RETURNS TABLE(item_id text, status text, reason text, upload_id uuid, corpus_seq integer, storage_path text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '45s'
AS $function$
DECLARE
  v_caller_uid UUID := (SELECT auth.uid());
  v_is_service BOOLEAN :=
    COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin', 'service_role');
  v_base_seq BIGINT := 0;

  v_dup_ids TEXT[] := ARRAY[]::TEXT[];
  v_dup_reasons TEXT[] := ARRAY[]::TEXT[];

  v_seen_shas TEXT[] := ARRAY[]::TEXT[];
  v_seen_contents TEXT[] := ARRAY[]::TEXT[];
  v_seen_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_seen_case_hashes TEXT[] := ARRAY[]::TEXT[];

  v_late_shas TEXT[] := ARRAY[]::TEXT[];
  v_late_contents TEXT[] := ARRAY[]::TEXT[];
  v_late_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_late_case_hashes TEXT[] := ARRAY[]::TEXT[];

  v_out_ids TEXT[] := ARRAY[]::TEXT[];
  v_out_statuses TEXT[] := ARRAY[]::TEXT[];
  v_out_reasons TEXT[] := ARRAY[]::TEXT[];
  v_out_upload_ids UUID[] := ARRAY[]::UUID[];
  v_out_seqs INTEGER[] := ARRAY[]::INTEGER[];
  v_out_paths TEXT[] := ARRAY[]::TEXT[];

  v_ins_idx INT[] := ARRAY[]::INT[];
  v_ins_upload_ids UUID[] := ARRAY[]::UUID[];
  v_ins_batch_uuids UUID[] := ARRAY[]::UUID[];
  v_ins_owners UUID[] := ARRAY[]::UUID[];
  v_ins_filenames TEXT[] := ARRAY[]::TEXT[];
  v_ins_paths TEXT[] := ARRAY[]::TEXT[];
  v_ins_sizes BIGINT[] := ARRAY[]::BIGINT[];
  v_ins_shas TEXT[] := ARRAY[]::TEXT[];
  v_ins_contents TEXT[] := ARRAY[]::TEXT[];
  v_ins_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_ins_case_json JSONB[] := ARRAY[]::JSONB[];
  v_ins_mimes TEXT[] := ARRAY[]::TEXT[];
  v_ins_datasets TEXT[] := ARRAY[]::TEXT[];
  v_ins_models TEXT[] := ARRAY[]::TEXT[];
  v_ins_format_versions TEXT[] := ARRAY[]::TEXT[];
  v_ins_r12_summaries JSONB[] := ARRAY[]::JSONB[];

  v_final_idx INT[] := ARRAY[]::INT[];
  v_final_upload_ids UUID[] := ARRAY[]::UUID[];
  v_final_batch_uuids UUID[] := ARRAY[]::UUID[];
  v_final_owners UUID[] := ARRAY[]::UUID[];
  v_final_filenames TEXT[] := ARRAY[]::TEXT[];
  v_final_paths TEXT[] := ARRAY[]::TEXT[];
  v_final_sizes BIGINT[] := ARRAY[]::BIGINT[];
  v_final_shas TEXT[] := ARRAY[]::TEXT[];
  v_final_contents TEXT[] := ARRAY[]::TEXT[];
  v_final_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_final_case_json JSONB[] := ARRAY[]::JSONB[];
  v_final_mimes TEXT[] := ARRAY[]::TEXT[];
  v_final_datasets TEXT[] := ARRAY[]::TEXT[];
  v_final_models TEXT[] := ARRAY[]::TEXT[];
  v_final_format_versions TEXT[] := ARRAY[]::TEXT[];
  v_final_r12_summaries JSONB[] := ARRAY[]::JSONB[];
  v_final_seqs INTEGER[] := ARRAY[]::INTEGER[];

  v_rec RECORD;
  v_pos INT;
  v_dup_pos INT;
  v_next_seq INT := 0;
  v_uid_new UUID;
  v_case_arr TEXT[];
  v_late_reason TEXT;
  v_obj_size BIGINT;
BEGIN
  IF v_caller_uid IS NULL AND NOT v_is_service THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  SELECT
    COALESCE(array_agg(d.item_id), ARRAY[]::TEXT[]),
    COALESCE(array_agg(d.reason), ARRAY[]::TEXT[])
  INTO v_dup_ids, v_dup_reasons
  FROM public.check_corpus_duplicates_batch(
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', t2.elem->>'id',
            'sha256', t2.elem->>'sha256',
            'content_sha256', t2.elem->>'content_sha256',
            'batch_id', t2.elem->>'v21_batch_id',
            'case_raw_hashes', COALESCE(t2.elem->'case_raw_hashes', '[]'::jsonb),
            'case_ids', COALESCE(t2.elem->'case_ids', '[]'::jsonb)
          )
          ORDER BY t2.ord2
        )
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t2(elem, ord2)
        WHERE t2.ord2 <= 100
      ),
      '[]'::JSONB
    )
  ) d
  WHERE d.is_duplicate = true;

  FOR v_rec IN
    SELECT
      t.ord::INT AS ord,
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
      COALESCE(NULLIF(trim(t.elem->>'model_version'), ''), 'v1.0') AS model_version,
      NULLIF(trim(t.elem->>'format_version'), '') AS format_version,
      CASE
        WHEN jsonb_typeof(t.elem->'r12_summary') = 'object' THEN t.elem->'r12_summary'
        ELSE NULL::JSONB
      END AS r12_summary
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
    WHERE t.ord <= 100
    ORDER BY t.ord
  LOOP
    v_out_ids := array_append(v_out_ids, v_rec.item_id);
    v_out_paths := array_append(v_out_paths, v_rec.storage_path);
    v_pos := array_length(v_out_ids, 1);

    IF v_rec.owner_uid IS NULL OR v_rec.storage_path IS NULL OR v_rec.batch_uuid IS NULL THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Invalid upload metadata');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF NOT v_is_service AND (
      left(v_rec.storage_path, length(v_rec.owner_uid::TEXT) + 1) <> v_rec.owner_uid::TEXT || '/'
      OR position('..' IN v_rec.storage_path) > 0
    ) THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Forbidden storage path');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.file_size_bytes <= 0 OR v_rec.file_size_bytes > 5242880 THEN
      v_out_statuses := array_append(v_out_statuses, 'rejected_size');
      v_out_reasons := array_append(v_out_reasons, 'Exceeds 5 MB limit');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    v_dup_pos := array_position(v_dup_ids, v_rec.item_id);
    IF v_dup_pos IS NOT NULL THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, v_dup_reasons[v_dup_pos]);
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL AND v_rec.sha256 = ANY(v_seen_shas) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate file content (SHA-256)');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.content_sha256 IS NOT NULL AND v_rec.content_sha256 = ANY(v_seen_contents) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate inner archive data (matching ZIP contents)');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.v21_batch_id IS NOT NULL AND v_rec.v21_batch_id = ANY(v_seen_v21_batches) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate batch ID in submission');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF array_length(v_rec.case_raw_hashes, 1) > 0 AND v_rec.case_raw_hashes && v_seen_case_hashes THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate inner corpus case data in batch');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    SELECT NULLIF(o.metadata->>'size', '')::BIGINT
    INTO v_obj_size
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.name = v_rec.storage_path
    LIMIT 1;

    IF NOT FOUND THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Staged storage file missing — retry upload');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_obj_size IS NOT NULL AND v_obj_size <> v_rec.file_size_bytes THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Staged storage file size mismatch — retry upload');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL THEN v_seen_shas := array_append(v_seen_shas, v_rec.sha256); END IF;
    IF v_rec.content_sha256 IS NOT NULL THEN v_seen_contents := array_append(v_seen_contents, v_rec.content_sha256); END IF;
    IF v_rec.v21_batch_id IS NOT NULL THEN v_seen_v21_batches := array_append(v_seen_v21_batches, v_rec.v21_batch_id); END IF;
    IF array_length(v_rec.case_raw_hashes, 1) > 0 THEN v_seen_case_hashes := v_seen_case_hashes || v_rec.case_raw_hashes; END IF;

    v_uid_new := gen_random_uuid();
    v_out_statuses := array_append(v_out_statuses, 'pending');
    v_out_reasons := array_append(v_out_reasons, NULL::TEXT);
    v_out_upload_ids := array_append(v_out_upload_ids, v_uid_new);
    v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);

    v_ins_idx := array_append(v_ins_idx, v_pos);
    v_ins_upload_ids := array_append(v_ins_upload_ids, v_uid_new);
    v_ins_batch_uuids := array_append(v_ins_batch_uuids, v_rec.batch_uuid);
    v_ins_owners := array_append(v_ins_owners, v_rec.owner_uid);
    v_ins_filenames := array_append(v_ins_filenames, v_rec.original_filename);
    v_ins_paths := array_append(v_ins_paths, v_rec.storage_path);
    v_ins_sizes := array_append(v_ins_sizes, v_rec.file_size_bytes);
    v_ins_shas := array_append(v_ins_shas, v_rec.sha256);
    v_ins_contents := array_append(v_ins_contents, v_rec.content_sha256);
    v_ins_v21_batches := array_append(v_ins_v21_batches, v_rec.v21_batch_id);
    v_ins_case_json := array_append(v_ins_case_json, to_jsonb(NULLIF(v_rec.case_raw_hashes, ARRAY[]::TEXT[])));
    v_ins_mimes := array_append(v_ins_mimes, v_rec.mime_type);
    v_ins_datasets := array_append(v_ins_datasets, v_rec.dataset_name);
    v_ins_models := array_append(v_ins_models, v_rec.model_version);
    v_ins_format_versions := array_append(v_ins_format_versions, v_rec.format_version);
    v_ins_r12_summaries := array_append(v_ins_r12_summaries, v_rec.r12_summary);
  END LOOP;

  IF COALESCE(array_length(v_ins_idx, 1), 0) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

    IF COALESCE(array_length(v_seen_shas, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.sha256), ARRAY[]::TEXT[]) INTO v_late_shas
      FROM public.corpus_uploads u WHERE u.sha256 = ANY(v_seen_shas) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_contents, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.content_sha256), ARRAY[]::TEXT[]) INTO v_late_contents
      FROM public.corpus_uploads u WHERE u.content_sha256 = ANY(v_seen_contents) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_v21_batches, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.v21_batch_id), ARRAY[]::TEXT[]) INTO v_late_v21_batches
      FROM public.corpus_uploads u WHERE u.v21_batch_id = ANY(v_seen_v21_batches) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_case_hashes, 1), 0) > 0 THEN
      v_late_case_hashes := private.active_case_hash_matches(v_seen_case_hashes, NULL);
    END IF;

    SELECT public.corpus_seq_issued_max() INTO v_base_seq;

    FOR i IN 1 .. array_length(v_ins_idx, 1) LOOP
      v_pos := v_ins_idx[i];
      v_case_arr := CASE WHEN v_ins_case_json[i] IS NULL OR jsonb_typeof(v_ins_case_json[i]) <> 'array' THEN ARRAY[]::TEXT[] ELSE ARRAY(SELECT jsonb_array_elements_text(v_ins_case_json[i])) END;
      v_late_reason := NULL;

      IF v_ins_shas[i] IS NOT NULL AND v_ins_shas[i] = ANY(v_late_shas) THEN
        v_late_reason := 'Already uploaded (exact file match)';
      ELSIF v_ins_contents[i] IS NOT NULL AND v_ins_contents[i] = ANY(v_late_contents) THEN
        v_late_reason := 'Already uploaded (identical inner archive data)';
      ELSIF v_ins_v21_batches[i] IS NOT NULL AND v_ins_v21_batches[i] = ANY(v_late_v21_batches) THEN
        v_late_reason := 'Already uploaded (duplicate batch ID)';
      ELSIF array_length(v_case_arr, 1) > 0 AND v_case_arr && v_late_case_hashes THEN
        v_late_reason := 'Already uploaded (identical inner corpus case data)';
      END IF;

      IF v_late_reason IS NOT NULL THEN
        v_out_statuses[v_pos] := 'skipped_duplicate';
        v_out_reasons[v_pos] := v_late_reason;
        v_out_upload_ids[v_pos] := NULL;
        v_out_seqs[v_pos] := NULL;
      ELSE
        v_next_seq := v_next_seq + 1;
        v_out_statuses[v_pos] := 'uploaded';
        v_out_seqs[v_pos] := (v_base_seq + v_next_seq)::INTEGER;

        v_final_idx := array_append(v_final_idx, v_pos);
        v_final_upload_ids := array_append(v_final_upload_ids, v_ins_upload_ids[i]);
        v_final_batch_uuids := array_append(v_final_batch_uuids, v_ins_batch_uuids[i]);
        v_final_owners := array_append(v_final_owners, v_ins_owners[i]);
        v_final_filenames := array_append(v_final_filenames, v_ins_filenames[i]);
        v_final_paths := array_append(v_final_paths, v_ins_paths[i]);
        v_final_sizes := array_append(v_final_sizes, v_ins_sizes[i]);
        v_final_shas := array_append(v_final_shas, v_ins_shas[i]);
        v_final_contents := array_append(v_final_contents, v_ins_contents[i]);
        v_final_v21_batches := array_append(v_final_v21_batches, v_ins_v21_batches[i]);
        v_final_case_json := array_append(v_final_case_json, v_ins_case_json[i]);
        v_final_mimes := array_append(v_final_mimes, v_ins_mimes[i]);
        v_final_datasets := array_append(v_final_datasets, v_ins_datasets[i]);
        v_final_models := array_append(v_final_models, v_ins_models[i]);
        v_final_format_versions := array_append(v_final_format_versions, v_ins_format_versions[i]);
        v_final_r12_summaries := array_append(v_final_r12_summaries, v_ins_r12_summaries[i]);
        v_final_seqs := array_append(v_final_seqs, v_out_seqs[v_pos]);
      END IF;
    END LOOP;

    IF COALESCE(array_length(v_final_idx, 1), 0) > 0 THEN
      PERFORM set_config('craftly.batch_assigning_seq', 'on', true);

      INSERT INTO public.corpus_uploads (
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, v21_case_raw_hashes,
        mime_type, dataset_name, model_version, format_version, r12_summary, status, corpus_seq
      )
      SELECT
        u.id,
        u.batch_id,
        u.uploaded_by,
        u.original_filename,
        u.storage_path,
        u.file_size_bytes,
        u.sha256,
        u.content_sha256,
        u.v21_batch_id,
        CASE WHEN u.case_json IS NULL OR jsonb_typeof(u.case_json) <> 'array' THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(u.case_json)) END,
        u.mime_type,
        u.dataset_name,
        u.model_version,
        u.format_version,
        u.r12_summary,
        'queued',
        u.corpus_seq
      FROM unnest(
        v_final_upload_ids, v_final_batch_uuids, v_final_owners, v_final_filenames,
        v_final_paths, v_final_sizes, v_final_shas, v_final_contents,
        v_final_v21_batches, v_final_case_json, v_final_mimes, v_final_datasets,
        v_final_models, v_final_format_versions, v_final_r12_summaries, v_final_seqs
      ) AS u(
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, case_json, mime_type, dataset_name, model_version, format_version, r12_summary, corpus_seq
      );
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    o.item_id,
    o.status,
    o.reason,
    o.upload_id,
    o.corpus_seq,
    o.storage_path
  FROM unnest(v_out_ids, v_out_statuses, v_out_reasons, v_out_upload_ids, v_out_seqs, v_out_paths)
    WITH ORDINALITY AS o(item_id, status, reason, upload_id, corpus_seq, storage_path, ord)
  ORDER BY o.ord;
END;
$function$;

CREATE OR REPLACE FUNCTION public.assert_corpus_upload_not_duplicate(p_id uuid, p_sha256 text, p_content_sha256 text, p_v21_batch_id text, p_case_hashes text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF p_sha256 IS NOT NULL AND length(trim(p_sha256)) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.sha256 = p_sha256 AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_sha256: Archive already uploaded' USING ERRCODE = '23505';
  END IF;

  IF p_content_sha256 IS NOT NULL AND length(trim(p_content_sha256)) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.content_sha256 = p_content_sha256 AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_content_sha256: Identical inner archive data already uploaded'
      USING ERRCODE = '23505';
  END IF;

  IF p_v21_batch_id IS NOT NULL AND length(trim(p_v21_batch_id)) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.v21_batch_id = p_v21_batch_id AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_v21_batch_id: Duplicate batch ID already uploaded'
      USING ERRCODE = '23505';
  END IF;

  IF p_case_hashes IS NOT NULL AND array_length(p_case_hashes, 1) > 0
     AND cardinality(private.active_case_hash_matches(p_case_hashes, p_id)) > 0 THEN
    RAISE EXCEPTION 'duplicate_corpus_v21_case_content: Identical inner corpus case data already uploaded'
      USING ERRCODE = '23505';
  END IF;
END;
$function$;

-- ----------------------------------------------------------------------------
-- 3. Staged-upload recovery log
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staged_upload_recoveries (
  storage_path TEXT PRIMARY KEY,
  owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  file_size_bytes BIGINT,
  sha256 TEXT,
  status TEXT NOT NULL CHECK (status IN ('recovered', 'duplicate_copy', 'needs_attention', 'failed')),
  detail TEXT,
  upload_id UUID REFERENCES public.corpus_uploads(id) ON DELETE SET NULL,
  corpus_seq INTEGER,
  attempts INTEGER NOT NULL DEFAULT 1,
  object_created_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_staged_upload_recoveries_sha ON public.staged_upload_recoveries (sha256);
ALTER TABLE public.staged_upload_recoveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staged_upload_recoveries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.staged_upload_recoveries TO authenticated;
GRANT ALL ON public.staged_upload_recoveries TO service_role;
DROP POLICY IF EXISTS staged_upload_recoveries_admin_read ON public.staged_upload_recoveries;
CREATE POLICY staged_upload_recoveries_admin_read ON public.staged_upload_recoveries
  FOR SELECT TO authenticated
  USING (private.is_current_user_admin());

-- Unreferenced browser staging objects old enough that their upload has given up.
-- needs_attention rows wait for an admin; failed rows are retried up to 5 times.
CREATE OR REPLACE FUNCTION public.list_recoverable_staged_uploads(
  p_min_age_minutes INTEGER DEFAULT 20,
  p_limit INTEGER DEFAULT 10
)
RETURNS TABLE (
  storage_path TEXT,
  owner_id UUID,
  size_bytes BIGINT,
  object_created_at TIMESTAMPTZ,
  attempts INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.name, split_part(o.name, '/', 1)::UUID, NULLIF(o.metadata->>'size', '')::BIGINT, o.created_at,
         COALESCE(r.attempts, 0)
  FROM storage.objects o
  LEFT JOIN public.staged_upload_recoveries r ON r.storage_path = o.name
  WHERE o.bucket_id = 'corpus-archives'
    AND o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/\.staging_[^/]+\.zip$'
    AND o.created_at <= now() - make_interval(mins => LEAST(GREATEST(COALESCE(p_min_age_minutes, 20), 15), 525600))
    AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name)
    AND (r.storage_path IS NULL OR (r.status = 'failed' AND r.attempts < 5))
  ORDER BY o.created_at ASC, o.name ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50);
$$;
REVOKE ALL ON FUNCTION public.list_recoverable_staged_uploads(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_recoverable_staged_uploads(INTEGER, INTEGER) TO service_role;

-- Records one recovery outcome, then resolves upload diagnostics whose every
-- failed file is now an active archive.
CREATE OR REPLACE FUNCTION public.record_staged_upload_recovery(
  p_storage_path TEXT,
  p_owner_id UUID,
  p_size BIGINT,
  p_sha256 TEXT,
  p_status TEXT,
  p_detail TEXT,
  p_upload_id UUID,
  p_corpus_seq INTEGER,
  p_object_created_at TIMESTAMPTZ
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_resolved INTEGER := 0;
BEGIN
  INSERT INTO public.staged_upload_recoveries AS r (
    storage_path, owner_id, file_size_bytes, sha256, status, detail, upload_id, corpus_seq, object_created_at
  ) VALUES (
    p_storage_path, p_owner_id, p_size, p_sha256, p_status, left(p_detail, 1000), p_upload_id, p_corpus_seq, p_object_created_at
  )
  ON CONFLICT (storage_path) DO UPDATE SET
    sha256 = COALESCE(EXCLUDED.sha256, r.sha256),
    status = EXCLUDED.status,
    detail = EXCLUDED.detail,
    upload_id = COALESCE(EXCLUDED.upload_id, r.upload_id),
    corpus_seq = COALESCE(EXCLUDED.corpus_seq, r.corpus_seq),
    attempts = r.attempts + 1,
    updated_at = now();

  IF p_status IN ('recovered', 'duplicate_copy') THEN
    WITH done AS (
      SELECT d.id
      FROM public.upload_diagnostics d
      WHERE d.status = 'open'
        AND d.stage = 'db_commit'
        AND jsonb_typeof(d.sample_items) = 'array'
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(d.sample_items) x WHERE x->>'file_sha256' = p_sha256
        )
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(d.sample_items) x
          WHERE NOT EXISTS (
            SELECT 1 FROM public.corpus_uploads u
            WHERE u.sha256 = x->>'file_sha256' AND u.is_trashed = false AND u.status <> 'failed'
          )
        )
    )
    UPDATE public.upload_diagnostics d
    SET status = 'resolved',
        resolution_note = 'Recovered automatically from the staged upload: every file in this report is now in the corpus. No re-upload needed.',
        resolved_at = now(),
        updated_at = now()
    FROM done
    WHERE d.id = done.id;
    GET DIAGNOSTICS v_resolved = ROW_COUNT;
  END IF;
  RETURN v_resolved;
END;
$$;
REVOKE ALL ON FUNCTION public.record_staged_upload_recovery(TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_staged_upload_recovery(TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, INTEGER, TIMESTAMPTZ) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Orphan cleanup never deletes staged bytes that were not recovered
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_orphaned_corpus_storage_objects(
  p_limit INTEGER DEFAULT 100,
  p_min_age_minutes INTEGER DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'storage'
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_min_age INT := LEAST(GREATEST(COALESCE(p_min_age_minutes, 60), 5), 525600);
  v_total_orphans BIGINT := 0;
  v_objects JSONB := '[]'::jsonb;
BEGIN
  WITH c AS (
    SELECT o.name AS storage_path, COALESCE((o.metadata->>'size')::bigint, 0) AS size_bytes, o.created_at
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.created_at <= NOW() - make_interval(mins => v_min_age)
      AND (
        o.name LIKE '%/.staging_%'
        OR o.name LIKE '%/.staged_commit_%'
        OR o.name LIKE '%/.trashed_%'
        OR o.name LIKE 'pending/%'
      )
      -- A browser staging object may hold the only copy of an upload whose commit
      -- failed: delete it only once recovery found it is a byte-identical copy.
      AND (
        o.name NOT LIKE '%/.staging_%'
        OR EXISTS (
          SELECT 1 FROM public.staged_upload_recoveries r
          WHERE r.storage_path = o.name AND r.status = 'duplicate_copy'
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_staging cs WHERE cs.storage_path = o.name
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.corpus_index_batches cb
        WHERE cb.original_storage_path = o.name OR cb.candidate_storage_path = o.name
      )
  )
  SELECT
    (SELECT COUNT(*) FROM c),
    (SELECT COALESCE(jsonb_agg(to_jsonb(sub)), '[]'::jsonb)
     FROM (SELECT c.storage_path, c.size_bytes, c.created_at FROM c ORDER BY c.created_at ASC, c.storage_path ASC LIMIT v_limit) sub)
  INTO v_total_orphans, v_objects;

  RETURN jsonb_build_object(
    'total_orphans', v_total_orphans,
    'min_age_minutes', v_min_age,
    'objects', v_objects
  );
END;
$$;
REVOKE ALL ON FUNCTION public.list_orphaned_corpus_storage_objects(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_orphaned_corpus_storage_objects(INTEGER, INTEGER) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Scheduled recovery (pg_cron -> corpus-upload, authenticated by a vault secret)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'staged_recovery_secret') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'staged_recovery_secret');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_staged_recovery_secret(p_secret TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_secret IS NOT NULL AND length(p_secret) >= 32 AND EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'staged_recovery_secret' AND decrypted_secret = p_secret
  );
$$;
REVOKE ALL ON FUNCTION public.verify_staged_recovery_secret(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_staged_recovery_secret(TEXT) TO service_role;

-- Schedules (or reschedules) recovery every 15 minutes for this environment.
-- Run once per environment with that environment's function URL, e.g.
--   SELECT public.schedule_staged_upload_recovery('https://<ref>.supabase.co/functions/v1/corpus-upload');
CREATE OR REPLACE FUNCTION public.schedule_staged_upload_recovery(p_function_url TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job BIGINT;
BEGIN
  IF p_function_url IS NULL OR p_function_url !~ '^https://[A-Za-z0-9.-]+/functions/v1/corpus-upload$' THEN
    RAISE EXCEPTION 'invalid_function_url' USING ERRCODE = '22023';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'staged-upload-recovery';
  SELECT cron.schedule(
    'staged-upload-recovery',
    '*/15 * * * *',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-recovery-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'staged_recovery_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      );$job$,
      p_function_url || '?action=recover_staged_uploads'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_staged_upload_recovery(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_staged_upload_recovery(TEXT) TO service_role;

-- ============================================================================
-- 29. Staging cleanup: owners may delete their own unreferenced staging objects
-- ============================================================================
-- Staging cleanup that works: why 90 copies and 29 rejected archives were left behind.
-- Design: docs/decisions/0008-staging-cleanup.md
--
-- 1. Since 20261203231500 only admins may DELETE in corpus-archives, so the
--    browser's cleanup of its own staging objects (after a duplicate, a rejection
--    or a cancel) has been a silent no-op for every contributor. Owners may now
--    delete their own `.staging_*.zip` objects, and only while no corpus_uploads
--    row points at them. Archives (`corpus_NNNNNN.zip`) stay admin-only.
-- 2. corpus_uploads.storage_path had no index; every "is this path referenced?"
--    check scanned the table.
-- 3. Recovery can re-examine needs_attention objects on an admin run, and treats a
--    new object at an already-recorded path as new (staging paths are now keyed by
--    file hash, so a later upload of the same file reuses the same path).

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_storage_path
  ON public.corpus_uploads (storage_path);

CREATE OR REPLACE FUNCTION private.is_unreferenced_staging_object(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_name ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/\.staging_[^/]+\.zip$'
     AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = p_name);
$$;
REVOKE ALL ON FUNCTION private.is_unreferenced_staging_object(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_unreferenced_staging_object(TEXT) TO authenticated, service_role;

DROP POLICY IF EXISTS "Owners delete own unreferenced staging objects" ON storage.objects;
CREATE POLICY "Owners delete own unreferenced staging objects"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'corpus-archives'
    AND lower((storage.foldername(name))[1]) = lower((SELECT auth.uid())::text)
    AND private.is_unreferenced_staging_object(name)
  );

DROP FUNCTION IF EXISTS public.list_recoverable_staged_uploads(INTEGER, INTEGER);
-- Unreferenced browser staging objects old enough that their upload has given up.
-- needs_attention rows wait for an admin (p_include_needs_attention re-examines
-- them); failed rows are retried up to 5 times; a newer object at a recorded path
-- is a new upload.
CREATE OR REPLACE FUNCTION public.list_recoverable_staged_uploads(
  p_min_age_minutes INTEGER DEFAULT 20,
  p_limit INTEGER DEFAULT 10,
  p_include_needs_attention BOOLEAN DEFAULT false
)
RETURNS TABLE (
  storage_path TEXT,
  owner_id UUID,
  size_bytes BIGINT,
  object_created_at TIMESTAMPTZ,
  attempts INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.name, split_part(o.name, '/', 1)::UUID, NULLIF(o.metadata->>'size', '')::BIGINT, o.created_at,
         CASE WHEN r.object_created_at IS DISTINCT FROM o.created_at THEN 0 ELSE COALESCE(r.attempts, 0) END
  FROM storage.objects o
  LEFT JOIN public.staged_upload_recoveries r ON r.storage_path = o.name
  WHERE o.bucket_id = 'corpus-archives'
    AND o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/\.staging_[^/]+\.zip$'
    AND o.created_at <= now() - make_interval(mins => LEAST(GREATEST(COALESCE(p_min_age_minutes, 20), 15), 525600))
    AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name)
    AND (
      r.storage_path IS NULL
      OR r.object_created_at IS DISTINCT FROM o.created_at
      OR (r.status = 'failed' AND r.attempts < 5)
      OR (COALESCE(p_include_needs_attention, false) AND r.status = 'needs_attention')
    )
  ORDER BY o.created_at ASC, o.name ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50);
$$;
REVOKE ALL ON FUNCTION public.list_recoverable_staged_uploads(INTEGER, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_recoverable_staged_uploads(INTEGER, INTEGER, BOOLEAN) TO service_role;

-- Records one recovery outcome, then resolves upload diagnostics whose every
-- failed file is now an active archive. A new object at a recorded path restarts
-- the attempt count.
CREATE OR REPLACE FUNCTION public.record_staged_upload_recovery(
  p_storage_path TEXT,
  p_owner_id UUID,
  p_size BIGINT,
  p_sha256 TEXT,
  p_status TEXT,
  p_detail TEXT,
  p_upload_id UUID,
  p_corpus_seq INTEGER,
  p_object_created_at TIMESTAMPTZ
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_resolved INTEGER := 0;
BEGIN
  INSERT INTO public.staged_upload_recoveries AS r (
    storage_path, owner_id, file_size_bytes, sha256, status, detail, upload_id, corpus_seq, object_created_at
  ) VALUES (
    p_storage_path, p_owner_id, p_size, p_sha256, p_status, left(p_detail, 1000), p_upload_id, p_corpus_seq, p_object_created_at
  )
  ON CONFLICT (storage_path) DO UPDATE SET
    sha256 = COALESCE(EXCLUDED.sha256, r.sha256),
    status = EXCLUDED.status,
    detail = EXCLUDED.detail,
    upload_id = CASE WHEN r.object_created_at IS DISTINCT FROM EXCLUDED.object_created_at
                     THEN EXCLUDED.upload_id ELSE COALESCE(EXCLUDED.upload_id, r.upload_id) END,
    corpus_seq = CASE WHEN r.object_created_at IS DISTINCT FROM EXCLUDED.object_created_at
                      THEN EXCLUDED.corpus_seq ELSE COALESCE(EXCLUDED.corpus_seq, r.corpus_seq) END,
    file_size_bytes = COALESCE(EXCLUDED.file_size_bytes, r.file_size_bytes),
    attempts = CASE WHEN r.object_created_at IS DISTINCT FROM EXCLUDED.object_created_at
                    THEN 1 ELSE r.attempts + 1 END,
    object_created_at = EXCLUDED.object_created_at,
    updated_at = now();

  IF p_status IN ('recovered', 'duplicate_copy') THEN
    WITH done AS (
      SELECT d.id
      FROM public.upload_diagnostics d
      WHERE d.status = 'open'
        AND d.stage = 'db_commit'
        AND jsonb_typeof(d.sample_items) = 'array'
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(d.sample_items) x WHERE x->>'file_sha256' = p_sha256
        )
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(d.sample_items) x
          WHERE NOT EXISTS (
            SELECT 1 FROM public.corpus_uploads u
            WHERE u.sha256 = x->>'file_sha256' AND u.is_trashed = false AND u.status <> 'failed'
          )
        )
    )
    UPDATE public.upload_diagnostics d
    SET status = 'resolved',
        resolution_note = 'Recovered automatically from the staged upload: every file in this report is now in the corpus. No re-upload needed.',
        resolved_at = now(),
        updated_at = now()
    FROM done
    WHERE d.id = done.id;
    GET DIAGNOSTICS v_resolved = ROW_COUNT;
  END IF;
  RETURN v_resolved;
END;
$$;
REVOKE ALL ON FUNCTION public.record_staged_upload_recovery(TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_staged_upload_recovery(TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, INTEGER, TIMESTAMPTZ) TO service_role;

-- ============================================================================
-- 30. Fast intake lookups: compact case-hash key, no GIN overlap index, warm indexes
-- ============================================================================
-- Upload intake lookups that stay fast on a small instance.
-- Design: docs/decisions/0009-fast-intake-lookups.md
--
-- The database (872 MB) is larger than the instance's memory (0.5 GB, 224 MB
-- shared buffers). A duplicate check probes ~900 random case hashes; when the
-- index it probes has been pushed out of memory, the first check after a quiet
-- spell took 0.2-0.9 s instead of 3-5 ms. Three changes:
--   1. corpus_case_hashes is keyed by a 64-bit hash of the case hash
--      (hkey BIGINT): the primary key shrinks from 13 MB of 64-char text to a
--      few MB, so far fewer pages are touched per check. The full hash is still
--      compared, so a 64-bit collision cannot cause a false duplicate.
--   2. The GIN index on corpus_uploads.v21_case_raw_hashes (15 MB) is dropped.
--      Duplicate checks stopped using it in 20261217190000; the last caller
--      (signed CLI upload) now uses find_active_case_hash_upload(). Every insert
--      no longer pays for ~45 GIN entries.
--   3. pg_cron job warm-intake-indexes reloads the intake lookup indexes into
--      shared buffers every 5 minutes (pg_prewarm), so they stay in memory.

-- ----------------------------------------------------------------------------
-- 1. Compact key for corpus_case_hashes
-- ----------------------------------------------------------------------------
ALTER TABLE public.corpus_case_hashes
  ADD COLUMN IF NOT EXISTS hkey BIGINT GENERATED ALWAYS AS (hashtextextended(hash, 0)) STORED;

ALTER TABLE public.corpus_case_hashes DROP CONSTRAINT IF EXISTS corpus_case_hashes_pkey;
ALTER TABLE public.corpus_case_hashes ADD CONSTRAINT corpus_case_hashes_pkey PRIMARY KEY (hkey, upload_id);
ANALYZE public.corpus_case_hashes;

-- Hashes from p_hashes that an active (not trashed, not failed) upload already holds.
CREATE OR REPLACE FUNCTION private.active_case_hash_matches(p_hashes TEXT[], p_exclude_upload UUID)
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- Probe the compact 64-bit key, then compare the full hash. Join on unnest,
  -- not "= ANY(array)": with ~1,000 keys the planner otherwise picks a bitmap scan.
  SELECT COALESCE(array_agg(DISTINCT x.hash), ARRAY[]::TEXT[])
  FROM unnest(p_hashes) AS k(hash)
  JOIN public.corpus_case_hashes x ON x.hkey = hashtextextended(k.hash, 0) AND x.hash = k.hash
  JOIN public.corpus_uploads u ON u.id = x.upload_id
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
    AND (p_exclude_upload IS NULL OR u.id <> p_exclude_upload);
$$;
REVOKE ALL ON FUNCTION private.active_case_hash_matches(TEXT[], UUID) FROM PUBLIC, anon, authenticated;

-- First active archive holding any of p_hashes (signed CLI upload duplicate check).
CREATE OR REPLACE FUNCTION public.find_active_case_hash_upload(p_hashes TEXT[])
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.corpus_seq
  FROM unnest(p_hashes) AS k(hash)
  JOIN public.corpus_case_hashes x ON x.hkey = hashtextextended(k.hash, 0) AND x.hash = k.hash
  JOIN public.corpus_uploads u ON u.id = x.upload_id
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
  ORDER BY u.corpus_seq NULLS LAST
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.find_active_case_hash_upload(TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_active_case_hash_upload(TEXT[]) TO service_role;

-- ----------------------------------------------------------------------------
-- 2. The GIN overlap index has no readers left
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_corpus_uploads_active_v21_case_hashes;

-- ----------------------------------------------------------------------------
-- 3. Keep the intake lookup indexes in memory
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_prewarm WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION private.warm_intake_indexes()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rel TEXT;
  v_blocks INTEGER := 0;
BEGIN
  FOREACH v_rel IN ARRAY ARRAY[
    'public.corpus_case_hashes_pkey',
    'public.corpus_uploads_pkey',
    'public.idx_corpus_uploads_active_sha256',
    'public.idx_corpus_uploads_active_content_sha256',
    'public.idx_corpus_uploads_active_v21_batch_id',
    'public.idx_corpus_uploads_storage_path',
    'public.uq_corpus_uploads_corpus_seq',
    'public.idx_corpus_index_cases_raw',
    'public.corpus_index_batches_source_sha256_key',
    'public.corpus_index_batches_pkey'
  ] LOOP
    IF to_regclass(v_rel) IS NOT NULL THEN
      v_blocks := v_blocks + extensions.pg_prewarm(to_regclass(v_rel), 'buffer');
    END IF;
  END LOOP;
  RETURN v_blocks;
END;
$$;
REVOKE ALL ON FUNCTION private.warm_intake_indexes() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'warm-intake-indexes';
    PERFORM cron.schedule('warm-intake-indexes', '*/5 * * * *', 'SELECT private.warm_intake_indexes()');
  END IF;
END;
$$;
SELECT private.warm_intake_indexes();

-- ============================================================================
-- 31. Fast batch insert: statement-level case-hash sync, no per-hash foreign key
-- ============================================================================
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

-- ============================================================================
-- 32. Retire the write-only case-key table
-- ============================================================================
-- Retire the write-only case-key table.
--
-- public.corpus_index_keys held 1.8M derived (key, cid) rows (548 MB, over
-- half the database). commit_screened_corpus_batch inserted into it, but no
-- function, view, policy or edge/client code ever read it: since the stats
-- reset on 2026-11-19 its only index scans were the inserts' own conflict
-- checks, and idx_corpus_index_keys_key was never scanned. The keys can be
-- recomputed from the stored archives if a reader is ever added.
--
-- The commit RPC stops writing keys, the table is emptied and its two
-- secondary indexes are dropped. The table itself, its primary key and its
-- grants stay, so older payloads that still carry 'keys' remain valid input.
-- Corpus rows (corpus_uploads), archives (storage) and the duplicate-check
-- tables (corpus_case_hashes, corpus_index_cases, corpus_role_targets) are
-- untouched.

CREATE OR REPLACE FUNCTION public.commit_screened_corpus_batch(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_batch_id TEXT := p_payload->>'batch_id';
  v_source_sha TEXT := p_payload->>'source_sha256';
  v_candidate_sha TEXT := p_payload->>'candidate_sha256';
  v_content_sha TEXT := NULLIF(lower(trim(p_payload->>'content_sha256')), '');
  v_projection TEXT := p_payload->>'projection_hash';
  v_mode TEXT := COALESCE(p_payload->>'mode', 'admit');
  v_uploaded_by UUID := NULLIF(p_payload->>'uploaded_by', '')::UUID;
  v_orig_filename TEXT := COALESCE(NULLIF(p_payload->>'original_filename', ''), 'corpus.zip');
  v_dataset_name TEXT := COALESCE(NULLIF(p_payload->>'dataset_name', ''), 'default-corpus');
  v_model_version TEXT := COALESCE(NULLIF(p_payload->>'model_version', ''), 'v1.0');
  v_format_version TEXT := NULLIF(trim(p_payload->>'format_version'), '');
  v_r12_summary JSONB := CASE
    WHEN jsonb_typeof(p_payload->'r12_summary') = 'object' THEN p_payload->'r12_summary'
    ELSE NULL::JSONB
  END;
  v_storage_path TEXT := p_payload->>'storage_path';
  v_target_storage_path TEXT := p_payload->>'storage_path';
  v_stage_first BOOLEAN := COALESCE((p_payload->>'stage_first')::BOOLEAN, false);
  v_orig_storage_path TEXT := p_payload->>'original_storage_path';
  v_cand_storage_path TEXT := p_payload->>'candidate_storage_path';
  v_file_size BIGINT := COALESCE((p_payload->>'file_size_bytes')::BIGINT, 0);
  v_upload_batch_uuid UUID := COALESCE(NULLIF(p_payload->>'upload_batch_uuid', '')::UUID, gen_random_uuid());
  v_raw_batch_uuid_present BOOLEAN := NULLIF(trim(COALESCE(p_payload->>'upload_batch_uuid', '')), '') IS NOT NULL;
  v_effective_v21_batch TEXT;
  v_case_raw_hashes TEXT[];
  v_index_status TEXT;
  v_existing RECORD;
  v_dup_case RECORD;
  v_case JSONB;
  v_role JSONB;
  v_role_conflict INT;
  v_seq BIGINT := NULLIF(p_payload->>'published_corpus_seq', '')::BIGINT;
  v_upload_id UUID := NULL;
  v_event_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  v_effective_v21_batch := NULLIF(
    CASE
      WHEN v_batch_id IS NOT NULL AND trim(v_batch_id) <> ''
           AND (NOT v_raw_batch_uuid_present OR trim(v_batch_id) <> v_upload_batch_uuid::TEXT)
      THEN trim(v_batch_id)
      ELSE NULL
    END,
    ''
  );

  SELECT NULLIF(
    ARRAY(
      SELECT DISTINCT h
      FROM (
        SELECT NULLIF(lower(trim(x)), '') AS h
        FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(p_payload->'case_raw_hashes') = 'array' THEN p_payload->'case_raw_hashes' ELSE '[]'::JSONB END
        ) AS x
        UNION ALL
        SELECT NULLIF(lower(trim(c->>'raw_sha256')), '') AS h
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(p_payload->'cases') = 'array' THEN p_payload->'cases' ELSE '[]'::JSONB END
        ) AS c
      ) s
      WHERE h IS NOT NULL
    ),
    ARRAY[]::TEXT[]
  )
  INTO v_case_raw_hashes;

  SELECT index_status INTO v_index_status
  FROM public.corpus_reconciliation_state
  WHERE id = 'primary';

  IF v_mode = 'admit' AND COALESCE(v_index_status, 'partial') <> 'ready' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'http_status', 503,
      'code', 'index_incomplete',
      'message', 'Index scan is partial or stale; publication is withheld until reconciliation completes.'
    );
  END IF;

  SELECT batch_id, source_sha256, projection_hash, receipt, published_corpus_seq, decision, code
  INTO v_existing
  FROM public.corpus_index_batches
  WHERE (batch_id = v_batch_id OR source_sha256 = v_source_sha)
    AND indexed_active = true
  LIMIT 1;

  IF FOUND THEN
    IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
      UPDATE public.corpus_uploads
      SET
        sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
        content_sha256 = COALESCE(content_sha256, v_content_sha),
        v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
        v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
        format_version = COALESCE(format_version, v_format_version),
        r12_summary = COALESCE(r12_summary, v_r12_summary)
      WHERE is_trashed = false
        AND status <> 'failed'
        AND (
          (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
          OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
        )
        AND (
          sha256 IS NULL
          OR content_sha256 IS NULL
          OR v21_batch_id IS NULL
          OR v21_case_raw_hashes IS NULL
          OR (v_format_version IS NOT NULL AND format_version IS NULL)
          OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
        );
    END IF;

    IF v_existing.batch_id = v_batch_id
       AND v_existing.source_sha256 = v_source_sha
       AND v_existing.projection_hash = v_projection THEN
      RETURN jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'http_status', 200,
        'code', 'already_indexed',
        'corpus_seq', v_existing.published_corpus_seq,
        'receipt', v_existing.receipt
      );
    ELSE
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'identity_conflict',
        'message', 'Batch ID or archive digest conflicts with a previously registered archive.'
      );
    END IF;
  END IF;

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    SELECT cid, batch_id INTO v_dup_case
    FROM public.corpus_index_cases c
    WHERE c.cid = v_case->>'cid'
       OR c.raw_sha256 = v_case->>'raw_sha256'
       OR c.norm_sha256 = v_case->>'norm_sha256'
    LIMIT 1;

    IF FOUND THEN
      IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
        UPDATE public.corpus_uploads
        SET
          sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
          content_sha256 = COALESCE(content_sha256, v_content_sha),
          v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
          v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
          format_version = COALESCE(format_version, v_format_version),
          r12_summary = COALESCE(r12_summary, v_r12_summary)
        WHERE is_trashed = false
          AND status <> 'failed'
          AND (
            (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
            OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
          )
          AND (
            sha256 IS NULL
            OR content_sha256 IS NULL
            OR v21_batch_id IS NULL
            OR v21_case_raw_hashes IS NULL
            OR (v_format_version IS NOT NULL AND format_version IS NULL)
            OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
          );
      END IF;

      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'repeated_workflow',
        'colliding_case_id', v_case->>'cid',
        'existing_case_id', v_dup_case.cid,
        'existing_batch_id', v_dup_case.batch_id
      );
    END IF;
  END LOOP;

  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    SELECT COUNT(*) INTO v_role_conflict
    FROM public.corpus_role_targets rt
    WHERE rt.input_sha256 = v_role->>'input_sha256'
      AND rt.target_sha256 <> v_role->>'target_sha256';

    IF v_role_conflict > 0 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 422,
        'code', 'conflicting_role_targets',
        'input_sha256', v_role->>'input_sha256'
      );
    END IF;
  END LOOP;

  IF v_mode = 'admit' THEN
    INSERT INTO public.corpus_uploads (
      batch_id,
      uploaded_by,
      original_filename,
      storage_path,
      file_size_bytes,
      sha256,
      content_sha256,
      v21_batch_id,
      v21_case_raw_hashes,
      format_version,
      r12_summary,
      mime_type,
      dataset_name,
      model_version,
      status
    )
    VALUES (
      v_upload_batch_uuid,
      v_uploaded_by,
      v_orig_filename,
      v_storage_path,
      v_file_size,
      COALESCE(v_candidate_sha, v_source_sha),
      v_content_sha,
      v_effective_v21_batch,
      v_case_raw_hashes,
      v_format_version,
      v_r12_summary,
      'application/zip',
      v_dataset_name,
      v_model_version,
      'queued'
    )
    RETURNING id, corpus_seq INTO v_upload_id, v_seq;

    v_target_storage_path := public.canonical_corpus_storage_path(v_uploaded_by, v_seq);
    IF NOT v_stage_first THEN
      v_storage_path := v_target_storage_path;
      UPDATE public.corpus_uploads
      SET storage_path = v_storage_path
      WHERE id = v_upload_id;
    END IF;
  ELSIF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
    UPDATE public.corpus_uploads
    SET
      sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
      content_sha256 = COALESCE(content_sha256, v_content_sha),
      v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
      v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
      format_version = COALESCE(format_version, v_format_version),
      r12_summary = COALESCE(r12_summary, v_r12_summary)
    WHERE is_trashed = false
      AND status <> 'failed'
      AND (
        (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
        OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
      )
      AND (
        sha256 IS NULL
        OR content_sha256 IS NULL
        OR v21_batch_id IS NULL
        OR v21_case_raw_hashes IS NULL
        OR (v_format_version IS NOT NULL AND format_version IS NULL)
        OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
      );
  END IF;

  INSERT INTO public.corpus_index_batches (
    batch_id,
    uploaded_by,
    original_filename,
    source_sha256,
    candidate_sha256,
    original_storage_path,
    candidate_storage_path,
    partition,
    mode,
    decision,
    code,
    projection_hash,
    case_count,
    role_row_count,
    events,
    receipt,
    published_corpus_seq,
    indexed_active
  )
  VALUES (
    v_batch_id,
    v_uploaded_by,
    v_orig_filename,
    v_source_sha,
    v_candidate_sha,
    v_orig_storage_path,
    COALESCE(v_target_storage_path, v_storage_path, v_cand_storage_path),
    'train',
    v_mode,
    'PASS',
    CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    v_projection,
    COALESCE((p_payload->>'case_count')::INT, 0),
    COALESCE((p_payload->>'role_row_count')::INT, 0),
    COALESCE(p_payload->'events', '[]'::JSONB),
    jsonb_set(
      COALESCE(p_payload->'receipt', '{}'::JSONB),
      '{corpus_seq}',
      COALESCE(to_jsonb(v_seq), 'null'::JSONB),
      true
    ),
    v_seq,
    true
  );

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_index_cases (
      cid, batch_id, root_cid, is_root, variant_relation,
      track, language, difficulty, family, domain,
      keywords, novelty_signals, raw_sha256, norm_sha256, view_json
    )
    VALUES (
      v_case->>'cid',
      v_batch_id,
      v_case->>'root_cid',
      COALESCE((v_case->>'is_root')::BOOLEAN, true),
      COALESCE(v_case->>'variant_relation', 'primary'),
      COALESCE(v_case->>'track', 'unspecified'),
      COALESCE(v_case->>'language', 'unspecified'),
      COALESCE(v_case->>'difficulty', 'unspecified'),
      COALESCE(v_case->>'family', 'unspecified'),
      COALESCE(v_case->>'domain', 'unspecified'),
      COALESCE(v_case->'keywords', '[]'::JSONB),
      COALESCE(v_case->'novelty_signals', '{}'::JSONB),
      v_case->>'raw_sha256',
      v_case->>'norm_sha256',
      COALESCE(v_case->'view_json', '{}'::JSONB)
    );

  END LOOP;

  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_role_targets (
      input_sha256, target_sha256, batch_id, case_id, row_id, operation
    )
    VALUES (
      v_role->>'input_sha256',
      v_role->>'target_sha256',
      v_batch_id,
      v_role->>'case_id',
      v_role->>'row_id',
      v_role->>'operation'
    )
    ON CONFLICT DO NOTHING;
  END LOOP;

  INSERT INTO public.corpus_intake_events (
    batch_id, event_type, actor_id, source_sha256, payload
  )
  VALUES (
    v_batch_id,
    CASE WHEN v_mode = 'baseline' THEN 'baseline_indexed' ELSE 'candidate_committed' END,
    v_uploaded_by,
    v_source_sha,
    jsonb_build_object('corpus_seq', v_seq, 'candidate_sha256', v_candidate_sha)
  )
  RETURNING event_id INTO v_event_id;

  UPDATE public.corpus_reconciliation_state
  SET
    indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
    last_reconciled_at = now()
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'http_status', CASE WHEN v_mode = 'baseline' THEN 200 ELSE 201 END,
    'code', CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    'upload_id', v_upload_id,
    'corpus_seq', v_seq,
    'storage_path', v_storage_path,
    'target_storage_path', COALESCE(v_target_storage_path, v_storage_path),
    'event_id', v_event_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_screened_corpus_batch(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_screened_corpus_batch(JSONB) TO service_role;

TRUNCATE TABLE public.corpus_index_keys;

DROP INDEX IF EXISTS public.idx_corpus_index_keys_key;
DROP INDEX IF EXISTS public.idx_corpus_index_keys_cid;

-- ============================================================================
-- 33. Corpus archives in Cloudflare R2
-- ============================================================================
-- Corpus archives in Cloudflare R2.
--
-- Uploads keep landing in Supabase Storage, so every check at submit time is
-- unchanged. A scheduled edge job (action offload_archives_to_r2) then copies
-- each finalized archive to R2 under the same key, with R2 verifying the
-- SHA-256, records the verified copy in corpus_r2_objects, flips the row's
-- storage_provider to 'r2', and only then deletes the Supabase copy.
--
-- corpus_r2_objects is the database's view of R2, as storage.objects is of
-- Supabase Storage: the storage-existence trigger and the storage audit check
-- it for R2 rows. Nothing but the service role can write it.

-- ----------------------------------------------------------------------------
-- 1. Provider column and registry of verified R2 objects
-- ----------------------------------------------------------------------------
ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'supabase';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'corpus_uploads_storage_provider_check'
      AND conrelid = 'public.corpus_uploads'::regclass
  ) THEN
    ALTER TABLE public.corpus_uploads
      ADD CONSTRAINT corpus_uploads_storage_provider_check CHECK (storage_provider IN ('supabase', 'r2'));
  END IF;
END;
$$;

-- Rows still waiting to move: small, and empty once everything is in R2.
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_awaiting_r2
  ON public.corpus_uploads (corpus_seq)
  WHERE storage_provider = 'supabase';

CREATE TABLE IF NOT EXISTS public.corpus_r2_objects (
  name TEXT PRIMARY KEY,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  stored_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.corpus_r2_objects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_r2_objects FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_r2_objects TO service_role;

-- ----------------------------------------------------------------------------
-- 2. Storage-existence trigger: R2 rows are checked against the registry
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_corpus_upload_storage_object()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_obj_size BIGINT;
BEGIN
  IF COALESCE(current_setting('craftly.bypass_storage_check', true), 'off') = 'on' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.is_trashed, false) = false
     AND NEW.status <> 'failed'
     AND NEW.storage_path IS NOT NULL
  THEN
    IF NEW.storage_provider = 'r2' THEN
      SELECT r.size_bytes
      INTO v_obj_size
      FROM public.corpus_r2_objects r
      WHERE r.name = NEW.storage_path;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'R2 object not registered for storage_path=%', NEW.storage_path
          USING ERRCODE = '23514';
      END IF;
    ELSE
      SELECT NULLIF(o.metadata->>'size', '')::BIGINT
      INTO v_obj_size
      FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives'
        AND o.name = NEW.storage_path
      LIMIT 1;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Storage object missing in corpus-archives for storage_path=%', NEW.storage_path
          USING ERRCODE = '23514';
      END IF;
    END IF;

    IF v_obj_size IS NOT NULL
       AND COALESCE(NEW.file_size_bytes, 0) > 0
       AND v_obj_size <> NEW.file_size_bytes
    THEN
      RAISE EXCEPTION 'Storage object size mismatch (% != %) for storage_path=%',
        v_obj_size, NEW.file_size_bytes, NEW.storage_path
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_verify_corpus_storage_exists_update ON public.corpus_uploads;
CREATE TRIGGER trg_verify_corpus_storage_exists_update
  BEFORE UPDATE OF storage_path, is_trashed, status, storage_provider ON public.corpus_uploads
  FOR EACH ROW
  WHEN (
    OLD.storage_path IS DISTINCT FROM NEW.storage_path
    OR OLD.storage_provider IS DISTINCT FROM NEW.storage_provider
    OR (COALESCE(OLD.is_trashed, false) = true AND COALESCE(NEW.is_trashed, false) = false)
    OR (OLD.status = 'failed' AND NEW.status IS DISTINCT FROM 'failed')
    OR COALESCE(OLD.file_size_bytes, 0) IS DISTINCT FROM COALESCE(NEW.file_size_bytes, 0)
  )
  EXECUTE FUNCTION public.verify_corpus_upload_storage_object();

-- ----------------------------------------------------------------------------
-- 3. Serial-path moves never touch an R2 archive
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_path(p_upload_id uuid, p_new_storage_path text, p_expected_old_path text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_row RECORD;
  v_expected_canonical TEXT;
  v_expected_park TEXT;
  v_expected_trashed TEXT;
  v_is_valid_target BOOLEAN := false;
  v_obj_size BIGINT;
BEGIN
  IF p_upload_id IS NULL OR NULLIF(trim(COALESCE(p_new_storage_path, '')), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Missing upload_id or new storage_path');
  END IF;

  SELECT id, batch_id, uploaded_by, corpus_seq, storage_path, status, is_trashed, file_size_bytes, storage_provider
  INTO v_row
  FROM public.corpus_uploads
  WHERE id = p_upload_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Corpus upload row not found');
  END IF;

  -- An archive held in R2 is never moved: its key is permanent.
  IF v_row.storage_provider = 'r2' THEN
    IF v_row.storage_path = p_new_storage_path THEN
      RETURN jsonb_build_object(
        'ok', true,
        'already_canonical', true,
        'storage_path', p_new_storage_path,
        'corpus_seq', v_row.corpus_seq
      );
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'Archive is stored in R2; its storage_path cannot be moved');
  END IF;

  v_expected_park := v_row.uploaded_by::text || '/.compact_' || v_row.batch_id::text || '.zip';
  v_expected_trashed := v_row.uploaded_by::text || '/.trashed_' || v_row.batch_id::text || '.zip';

  IF p_new_storage_path = v_expected_park OR p_new_storage_path = v_expected_trashed THEN
    v_is_valid_target := true;
  ELSIF v_row.status <> 'failed' AND COALESCE(v_row.is_trashed, false) = false AND v_row.corpus_seq IS NOT NULL AND v_row.corpus_seq >= 1 THEN
    v_expected_canonical := public.canonical_corpus_storage_path(v_row.uploaded_by, v_row.corpus_seq);
    IF p_new_storage_path = v_expected_canonical THEN
      v_is_valid_target := true;
    END IF;
  END IF;

  IF NOT v_is_valid_target THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Requested storage_path does not match canonical serial or authorized park/trash path'
    );
  END IF;

  SELECT NULLIF(o.metadata->>'size', '')::BIGINT
  INTO v_obj_size
  FROM storage.objects o
  WHERE o.bucket_id = 'corpus-archives'
    AND o.name = p_new_storage_path
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Destination object missing in corpus-archives'
    );
  END IF;

  IF v_obj_size IS NOT NULL
     AND COALESCE(v_row.file_size_bytes, 0) > 0
     AND v_obj_size <> v_row.file_size_bytes
  THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Destination object size mismatch in corpus-archives'
    );
  END IF;

  IF v_row.storage_path = p_new_storage_path THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_canonical', true,
      'storage_path', p_new_storage_path,
      'corpus_seq', v_row.corpus_seq
    );
  END IF;

  IF p_expected_old_path IS NOT NULL AND v_row.storage_path <> p_expected_old_path THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Concurrent storage_path change detected'
    );
  END IF;

  UPDATE public.corpus_uploads
  SET
    storage_path = p_new_storage_path,
    updated_at = now()
  WHERE id = v_row.id;

  UPDATE public.corpus_index_batches
  SET candidate_storage_path = p_new_storage_path
  WHERE batch_id = v_row.batch_id::text;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'corpus_seq', v_row.corpus_seq,
    'previous_storage_path', v_row.storage_path,
    'storage_path', p_new_storage_path
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_paths_batch(p_updates jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
    AND u.storage_provider = 'supabase'
    AND (upd.expected_old_path IS NULL OR u.storage_path = upd.expected_old_path)
    AND EXISTS (
      SELECT 1
      FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives'
        AND o.name = upd.new_path
        AND (
          NULLIF(o.metadata->>'size', '') IS NULL
          OR COALESCE(u.file_size_bytes, 0) <= 0
          OR (o.metadata->>'size')::BIGINT = u.file_size_bytes
        )
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  UPDATE public.corpus_index_batches b
  SET
    candidate_storage_path = u.storage_path,
    original_storage_path = COALESCE(b.original_storage_path, u.storage_path)
  FROM public.corpus_uploads u,
       (
         SELECT (elem->>'upload_id')::UUID AS upload_id
         FROM jsonb_array_elements(p_updates) AS elem
         WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
       ) upd
  WHERE u.id = upd.upload_id
    AND b.batch_id = u.batch_id::text
    AND b.candidate_storage_path IS DISTINCT FROM u.storage_path;

  UPDATE public.corpus_index_batches b
  SET
    candidate_storage_path = u.storage_path,
    original_storage_path = COALESCE(b.original_storage_path, u.storage_path)
  FROM public.corpus_uploads u,
       (
         SELECT (elem->>'upload_id')::UUID AS upload_id
         FROM jsonb_array_elements(p_updates) AS elem
         WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
       ) upd
  WHERE u.id = upd.upload_id
    AND u.corpus_seq IS NOT NULL
    AND b.published_corpus_seq = u.corpus_seq
    AND b.candidate_storage_path IS DISTINCT FROM u.storage_path;

  RETURN v_updated;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Storage audit counts R2 archives as present
-- ----------------------------------------------------------------------------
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

  SELECT COUNT(*) INTO v_indexed_batches
  FROM public.corpus_index_batches
  WHERE indexed_active = true;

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
    'missing_from_storage', v_missing_from_storage,
    'orphaned_storage_objects', v_orphaned_storage
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_corpus_storage_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_storage_audit() TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Offload job RPCs (service role only)
-- ----------------------------------------------------------------------------

-- Finalized archives still in Supabase Storage, oldest serial first. Only rows
-- at their permanent canonical path and untouched for p_min_age are offered, so
-- the job never races an upload, a finalize or a repair.
CREATE OR REPLACE FUNCTION public.list_r2_offload_candidates(
  p_limit INTEGER DEFAULT 100,
  p_min_age INTERVAL DEFAULT INTERVAL '30 minutes'
)
RETURNS TABLE (id UUID, storage_path TEXT, file_size_bytes BIGINT, sha256 TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id, u.storage_path, u.file_size_bytes, u.sha256
  FROM public.corpus_uploads u
  WHERE u.storage_provider = 'supabase'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND u.storage_path = public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq)
    AND u.created_at < now() - GREATEST(COALESCE(p_min_age, INTERVAL '30 minutes'), INTERVAL '5 minutes')
    AND u.updated_at < now() - GREATEST(COALESCE(p_min_age, INTERVAL '30 minutes'), INTERVAL '5 minutes')
    AND EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives' AND o.name = u.storage_path
    )
  ORDER BY u.corpus_seq
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
$$;
REVOKE ALL ON FUNCTION public.list_r2_offload_candidates(INTEGER, INTERVAL) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_r2_offload_candidates(INTEGER, INTERVAL) TO service_role;

-- Records verified R2 copies and switches their rows to R2, one item at a time.
-- p_items: [{"upload_id", "storage_path", "size_bytes", "sha256"}]. Each item is
-- refused if the row moved, or its recorded size or SHA-256 differs from what R2 holds.
CREATE OR REPLACE FUNCTION public.mark_corpus_uploads_in_r2(p_items JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item JSONB;
  v_row RECORD;
  v_id UUID;
  v_path TEXT;
  v_size BIGINT;
  v_sha TEXT;
  v_results JSONB := '[]'::jsonb;
  v_reason TEXT;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'p_items must be a JSON array' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_reason := NULL;
    BEGIN
      v_id := (v_item->>'upload_id')::UUID;
      v_path := v_item->>'storage_path';
      v_size := (v_item->>'size_bytes')::BIGINT;
      v_sha := lower(v_item->>'sha256');
    EXCEPTION WHEN others THEN
      v_reason := 'invalid_item';
    END;

    IF v_reason IS NULL AND (v_id IS NULL OR v_path IS NULL OR COALESCE(v_size, 0) <= 0 OR v_sha IS NULL OR v_sha !~ '^[0-9a-f]{64}$') THEN
      v_reason := 'invalid_item';
    END IF;

    IF v_reason IS NULL THEN
      SELECT u.id, u.storage_path, u.storage_provider, u.file_size_bytes, u.sha256
      INTO v_row
      FROM public.corpus_uploads u
      WHERE u.id = v_id
      FOR UPDATE;

      IF NOT FOUND THEN
        v_reason := 'not_found';
      ELSIF v_row.storage_path IS DISTINCT FROM v_path THEN
        v_reason := 'path_changed';
      ELSIF COALESCE(v_row.file_size_bytes, 0) > 0 AND v_row.file_size_bytes <> v_size THEN
        v_reason := 'size_mismatch';
      ELSIF v_row.sha256 ~ '^[0-9a-f]{64}$' AND v_row.sha256 <> v_sha THEN
        v_reason := 'sha256_mismatch';
      END IF;
    END IF;

    IF v_reason IS NOT NULL THEN
      v_results := v_results || jsonb_build_array(jsonb_build_object('upload_id', v_item->>'upload_id', 'ok', false, 'reason', v_reason));
      CONTINUE;
    END IF;

    -- The bytes were just verified in R2, so they replace any older record.
    INSERT INTO public.corpus_r2_objects (name, size_bytes, sha256)
    VALUES (v_path, v_size, v_sha)
    ON CONFLICT (name) DO UPDATE
      SET size_bytes = EXCLUDED.size_bytes, sha256 = EXCLUDED.sha256, stored_at = now();

    IF v_row.storage_provider <> 'r2' THEN
      UPDATE public.corpus_uploads SET storage_provider = 'r2' WHERE id = v_id;
    END IF;

    v_results := v_results || jsonb_build_array(jsonb_build_object('upload_id', v_id, 'ok', true));
  END LOOP;

  RETURN v_results;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_corpus_uploads_in_r2(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_corpus_uploads_in_r2(JSONB) TO service_role;

-- Supabase copies the job may delete: R2 holds a verified copy and no row that
-- still reads from Supabase points at the object.
CREATE OR REPLACE FUNCTION public.list_r2_redundant_supabase_copies(p_limit INTEGER DEFAULT 200)
RETURNS TABLE (name TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.name
  FROM storage.objects o
  JOIN public.corpus_r2_objects r ON r.name = o.name
  WHERE o.bucket_id = 'corpus-archives'
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_uploads u
      WHERE u.storage_path = o.name AND u.storage_provider = 'supabase'
    )
  ORDER BY o.name
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 1000);
$$;
REVOKE ALL ON FUNCTION public.list_r2_redundant_supabase_copies(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_r2_redundant_supabase_copies(INTEGER) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Schedule (same vault secret as staged recovery)
-- ----------------------------------------------------------------------------
-- Run once per environment, e.g.
--   SELECT public.schedule_r2_archive_offload('https://<ref>.supabase.co/functions/v1/corpus-upload');
CREATE OR REPLACE FUNCTION public.schedule_r2_archive_offload(p_function_url TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job BIGINT;
BEGIN
  IF p_function_url IS NULL OR p_function_url !~ '^https://[A-Za-z0-9.-]+/functions/v1/corpus-upload$' THEN
    RAISE EXCEPTION 'invalid_function_url' USING ERRCODE = '22023';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'r2-archive-offload';
  SELECT cron.schedule(
    'r2-archive-offload',
    '*/10 * * * *',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-recovery-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'staged_recovery_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 140000
      );$job$,
      p_function_url || '?action=offload_archives_to_r2'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_r2_archive_offload(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_r2_archive_offload(TEXT) TO service_role;

-- ============================================================================
-- 34. Read-only role for nightly backups
-- ============================================================================
-- Read-only login for the nightly backup (.github/workflows/db-backup.yml).
--
-- craftly_backup can read every table (pg_read_all_data, BYPASSRLS so pg_dump
-- sees all rows) and nothing else: its sessions are read-only by default and it
-- holds no write grant. Its password is random, generated here and kept in
-- vault as 'backup_role_password'; it never appears in this file or in logs of
-- the top-level statement. The owner copies it into the GitHub secret
-- BACKUP_DB_URL (see docs/runbooks/db-backup.md).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'craftly_backup') THEN
    CREATE ROLE craftly_backup NOLOGIN;
  END IF;
END;
$$;

GRANT pg_read_all_data TO craftly_backup;
-- New roles are created without SUPERUSER, CREATEDB, CREATEROLE and REPLICATION.
ALTER ROLE craftly_backup BYPASSRLS CONNECTION LIMIT 3;
ALTER ROLE craftly_backup SET default_transaction_read_only = on;
ALTER ROLE craftly_backup SET statement_timeout = '20min';
ALTER ROLE craftly_backup SET idle_in_transaction_session_timeout = '5min';

DO $$
DECLARE
  v_password TEXT;
BEGIN
  SELECT decrypted_secret INTO v_password
  FROM vault.decrypted_secrets
  WHERE name = 'backup_role_password';

  IF v_password IS NULL THEN
    v_password := encode(extensions.gen_random_bytes(24), 'hex');
    PERFORM vault.create_secret(
      v_password,
      'backup_role_password',
      'Login password of craftly_backup, the read-only role of the nightly pg_dump'
    );
  END IF;

  EXECUTE format('ALTER ROLE craftly_backup WITH LOGIN PASSWORD %L', v_password);
END;
$$;

-- ============================================================================
-- 35. Backend hardening (advisor fixes)
-- ============================================================================
-- Backend hardening: findings from the Supabase security and performance
-- advisors. No data changes; every statement is idempotent.

-- 1. Trigger functions are not RPCs. Postgres checks EXECUTE only when a
--    trigger is created, not when it fires, so revoking it from client roles
--    changes nothing for the triggers and closes /rest/v1/rpc access.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS fn
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prorettype = 'trigger'::regtype
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.fn);
  END LOOP;
END;
$$;

-- 2. Evaluate auth.uid() once per statement instead of once per row.
DROP POLICY IF EXISTS push_subscriptions_select_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS push_subscriptions_delete_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_delete_own ON public.push_subscriptions
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- 3. The FOR ALL "manage" policies also applied to SELECT, so two permissive
--    policies ran on every read. Writers already pass the read policy, so
--    splitting "manage" into INSERT/UPDATE/DELETE keeps access identical.
DROP POLICY IF EXISTS "CEO or department admins manage playbooks" ON public.department_playbooks;
DROP POLICY IF EXISTS "CEO or department admins insert playbooks" ON public.department_playbooks;
DROP POLICY IF EXISTS "CEO or department admins update playbooks" ON public.department_playbooks;
DROP POLICY IF EXISTS "CEO or department admins delete playbooks" ON public.department_playbooks;
CREATE POLICY "CEO or department admins insert playbooks" ON public.department_playbooks
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));
CREATE POLICY "CEO or department admins update playbooks" ON public.department_playbooks
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));
CREATE POLICY "CEO or department admins delete playbooks" ON public.department_playbooks
  FOR DELETE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));

DROP POLICY IF EXISTS "CEO or department admins manage department resources" ON public.department_resources;
DROP POLICY IF EXISTS "CEO or department admins insert department resources" ON public.department_resources;
DROP POLICY IF EXISTS "CEO or department admins update department resources" ON public.department_resources;
DROP POLICY IF EXISTS "CEO or department admins delete department resources" ON public.department_resources;
CREATE POLICY "CEO or department admins insert department resources" ON public.department_resources
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));
CREATE POLICY "CEO or department admins update department resources" ON public.department_resources
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));
CREATE POLICY "CEO or department admins delete department resources" ON public.department_resources
  FOR DELETE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));

-- 4. Covering indexes for foreign keys, so a delete of a referenced row (for
--    example a profile) does not scan the referencing table.
CREATE INDEX IF NOT EXISTS idx_case_adjudications_adjudicator_id ON public.case_adjudications (adjudicator_id);
CREATE INDEX IF NOT EXISTS idx_case_exemplars_created_by ON public.case_exemplars (created_by);
CREATE INDEX IF NOT EXISTS idx_case_reviews_reviewer_id ON public.case_reviews (reviewer_id);
CREATE INDEX IF NOT EXISTS idx_department_playbooks_updated_by ON public.department_playbooks (updated_by);
CREATE INDEX IF NOT EXISTS idx_department_resources_owner_id ON public.department_resources (owner_id);
CREATE INDEX IF NOT EXISTS idx_department_shift_requests_reviewed_by ON public.department_shift_requests (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_profiles_reports_to ON public.profiles (reports_to);
CREATE INDEX IF NOT EXISTS idx_review_assignments_exclude_reviewer_id ON public.review_assignments (exclude_reviewer_id);
CREATE INDEX IF NOT EXISTS idx_review_assignments_gold_id ON public.review_assignments (gold_id);
CREATE INDEX IF NOT EXISTS idx_review_gold_cases_created_by ON public.review_gold_cases (created_by);
CREATE INDEX IF NOT EXISTS idx_review_gold_cases_source_review_id ON public.review_gold_cases (source_review_id);
CREATE INDEX IF NOT EXISTS idx_review_gold_cases_source_reviewer_id ON public.review_gold_cases (source_reviewer_id);
CREATE INDEX IF NOT EXISTS idx_review_skips_upload_id ON public.review_skips (upload_id);
CREATE INDEX IF NOT EXISTS idx_staged_upload_recoveries_owner_id ON public.staged_upload_recoveries (owner_id);
CREATE INDEX IF NOT EXISTS idx_staged_upload_recoveries_upload_id ON public.staged_upload_recoveries (upload_id);
CREATE INDEX IF NOT EXISTS idx_training_export_items_upload_id ON public.training_export_items (upload_id);
CREATE INDEX IF NOT EXISTS idx_training_exports_created_by ON public.training_exports (created_by);
CREATE INDEX IF NOT EXISTS idx_unit_chat_messages_reply_to_id ON public.unit_chat_messages (reply_to_id);
CREATE INDEX IF NOT EXISTS idx_unit_chat_messages_sender_id ON public.unit_chat_messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_work_leave_requests_reviewed_by ON public.work_leave_requests (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_work_tasks_reviewed_by ON public.work_tasks (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_workspace_feedback_reviewed_by ON public.workspace_feedback (reviewed_by);

-- ============================================================================
-- 36. Fast reconcile audit
-- ============================================================================
-- Reconcile audit in milliseconds instead of 6-9 s.
--
-- run_corpus_storage_and_index_audit compared every live upload with every
-- active index batch through NOT EXISTS (... OR ... OR ...). An OR of keys
-- cannot be hashed, so Postgres ran a nested loop (about 40 million pairs)
-- and the call came close to the statement timeout. NOT (a OR b) equals
-- (NOT a AND NOT b), so each key now gets its own anti-join; the result is
-- the same (ties on created_at are now broken by id). The function also
-- gets an empty search_path (every name in it is already schema-qualified).
CREATE OR REPLACE FUNCTION public.run_corpus_storage_and_index_audit()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_storage_audit JSONB;
  v_missing_from_storage JSONB;
  v_orphaned_storage JSONB;
  v_storage_count INT := 0;
  v_total_uploads BIGINT := 0;
  v_published_uploads BIGINT := 0;
  v_failed_uploads BIGINT := 0;
  v_missing_seq_uploads BIGINT := 0;
  v_indexed_batches BIGINT := 0;
  v_unindexed_batches TEXT[] := ARRAY[]::TEXT[];
  v_removed_batches TEXT[] := ARRAY[]::TEXT[];
  v_has_drift BOOLEAN := false;
BEGIN
  v_storage_audit := public.get_corpus_storage_audit();
  v_storage_count := COALESCE((v_storage_audit->>'storage_objects_count')::INT, 0);
  v_total_uploads := COALESCE((v_storage_audit->>'db_total_uploads')::BIGINT, 0);
  v_published_uploads := COALESCE((v_storage_audit->>'db_published_uploads')::BIGINT, 0);
  v_failed_uploads := COALESCE((v_storage_audit->>'db_failed_uploads')::BIGINT, 0);
  v_missing_seq_uploads := COALESCE((v_storage_audit->>'db_missing_seq_uploads')::BIGINT, 0);
  v_indexed_batches := COALESCE((v_storage_audit->>'indexed_archives_count')::BIGINT, 0);
  v_missing_from_storage := COALESCE(v_storage_audit->'missing_from_storage', '[]'::jsonb);
  v_orphaned_storage := COALESCE(v_storage_audit->'orphaned_storage_objects', '[]'::jsonb);

  SELECT COALESCE(ARRAY(
    SELECT u.batch_id::TEXT
    FROM public.corpus_uploads u
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      -- One anti-join per key instead of one NOT EXISTS over OR'd keys:
      -- the planner can hash each, where the OR form forced a nested loop.
      AND NOT EXISTS (SELECT 1 FROM public.corpus_index_batches b
                      WHERE b.indexed_active AND b.batch_id = u.batch_id::TEXT)
      AND NOT EXISTS (SELECT 1 FROM public.corpus_index_batches b
                      WHERE b.indexed_active AND b.published_corpus_seq = u.corpus_seq)
      AND NOT EXISTS (SELECT 1 FROM public.corpus_index_batches b
                      WHERE b.indexed_active AND b.source_sha256 = u.sha256)
      AND NOT EXISTS (SELECT 1 FROM public.corpus_index_batches b
                      WHERE b.indexed_active AND b.candidate_sha256 = u.sha256)
    ORDER BY u.created_at ASC, u.id
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_unindexed_batches;

  SELECT COALESCE(ARRAY(
    SELECT b.batch_id
    FROM public.corpus_index_batches b
    WHERE b.indexed_active = true
      AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u
                      WHERE u.is_trashed = false AND u.status <> 'failed'
                        AND u.corpus_seq = b.published_corpus_seq)
      AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u
                      WHERE b.published_corpus_seq IS NULL
                        AND u.is_trashed = false AND u.status <> 'failed'
                        AND u.batch_id::TEXT = b.batch_id)
    ORDER BY b.batch_id
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_removed_batches;

  v_has_drift := (
    jsonb_array_length(v_missing_from_storage) > 0
    OR COALESCE(array_length(v_unindexed_batches, 1), 0) > 0
    OR COALESCE(array_length(v_removed_batches, 1), 0) > 0
    OR v_missing_seq_uploads > 0
  );

  UPDATE public.corpus_reconciliation_state
  SET
    storage_objects_count = v_storage_count,
    indexed_archives_count = v_indexed_batches,
    missing_archives = v_missing_from_storage,
    index_status = CASE
      WHEN jsonb_array_length(v_missing_from_storage) > 0 THEN 'partial'
      WHEN v_has_drift THEN 'stale'
      ELSE 'ready'
    END,
    unindexed_archives = CASE WHEN v_has_drift THEN to_jsonb(v_unindexed_batches) ELSE '[]'::jsonb END,
    removed_archives = CASE WHEN v_has_drift THEN to_jsonb(v_removed_batches) ELSE '[]'::jsonb END,
    audit_summary = jsonb_build_object(
      'storage_objects_count', v_storage_count,
      'db_total_uploads', v_total_uploads,
      'db_published_uploads', v_published_uploads,
      'db_failed_uploads', v_failed_uploads,
      'db_missing_seq_uploads', v_missing_seq_uploads,
      'indexed_archives_count', v_indexed_batches,
      'missing_from_storage_count', jsonb_array_length(v_missing_from_storage),
      'orphaned_storage_objects_count', jsonb_array_length(v_orphaned_storage),
      'orphaned_storage_objects', (
        SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
        FROM (SELECT elem FROM jsonb_array_elements(v_orphaned_storage) AS elem LIMIT 100) sub
      )
    )
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'has_drift', v_has_drift,
    'storage_objects_count', v_storage_count,
    'db_published_uploads', v_published_uploads,
    'indexed_archives_count', v_indexed_batches
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.run_corpus_storage_and_index_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_corpus_storage_and_index_audit() TO service_role;

-- ============================================================================
-- 37. Fast canonical storage-path scan
-- ============================================================================
-- Storage-path scan in milliseconds instead of about a second.
--
-- list_non_canonical_storage_uploads compared every upload with
-- public.canonical_corpus_storage_path(). That helper (and the
-- format_corpus_serial_filename it calls) carries SET search_path, which
-- stops Postgres from inlining it, so each of the three scans paid two
-- function calls per row. The same formula is now written inline (it must
-- stay equal to canonical_corpus_storage_path; the sync checks and the
-- rolled-back test compare both for every row). corpus_seq >= 1 is already
-- required by every scan, so the helper's NULL/<1 branch never applies.
CREATE OR REPLACE FUNCTION public.list_non_canonical_storage_uploads(p_limit INTEGER DEFAULT 100, p_include_trashed BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_total_published BIGINT := 0;
  v_non_canonical_count BIGINT := 0;
  v_rows JSONB := '[]'::jsonb;
BEGIN
  SELECT COUNT(*) INTO v_total_published
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND (p_include_trashed OR u.is_trashed = false);

  SELECT COUNT(*) INTO v_non_canonical_count
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND (p_include_trashed OR u.is_trashed = false)
    AND u.storage_path IS DISTINCT FROM (u.uploaded_by::TEXT || '/corpus_'
         || CASE WHEN length(u.corpus_seq::TEXT) >= 6 THEN u.corpus_seq::TEXT
                 ELSE lpad(u.corpus_seq::TEXT, 6, '0') END || '.zip')
    -- Leave in-flight stage-first uploads alone: their own request moves them to the
    -- canonical path. Moving them here makes that publish fail and roll back.
    AND NOT (
      (u.storage_path LIKE '%/.staging_%' OR u.storage_path LIKE '%/.staged_commit_%' OR u.storage_path LIKE 'pending/%')
      AND u.created_at > NOW() - INTERVAL '15 minutes'
    );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sub.id,
        'batch_id', sub.batch_id,
        'uploaded_by', sub.uploaded_by,
        'corpus_seq', sub.corpus_seq,
        'original_filename', sub.original_filename,
        'storage_path', sub.storage_path,
        'status', sub.status,
        'is_trashed', sub.is_trashed,
        'file_size_bytes', sub.file_size_bytes
      )
      ORDER BY sub.corpus_seq ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      u.id,
      u.batch_id,
      u.uploaded_by,
      u.corpus_seq,
      u.original_filename,
      u.storage_path,
      u.status,
      u.is_trashed,
      u.file_size_bytes
    FROM public.corpus_uploads u
    WHERE u.status <> 'failed'
      AND u.corpus_seq IS NOT NULL
      AND u.corpus_seq >= 1
      AND (p_include_trashed OR u.is_trashed = false)
      AND u.storage_path IS DISTINCT FROM (u.uploaded_by::TEXT || '/corpus_'
         || CASE WHEN length(u.corpus_seq::TEXT) >= 6 THEN u.corpus_seq::TEXT
                 ELSE lpad(u.corpus_seq::TEXT, 6, '0') END || '.zip')
    -- Leave in-flight stage-first uploads alone: their own request moves them to the
    -- canonical path. Moving them here makes that publish fail and roll back.
    AND NOT (
      (u.storage_path LIKE '%/.staging_%' OR u.storage_path LIKE '%/.staged_commit_%' OR u.storage_path LIKE 'pending/%')
      AND u.created_at > NOW() - INTERVAL '15 minutes'
    )
    ORDER BY u.corpus_seq ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'total_published', v_total_published,
    'total_non_canonical', v_non_canonical_count,
    'rows', v_rows
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.list_non_canonical_storage_uploads(INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_non_canonical_storage_uploads(INTEGER, BOOLEAN) TO service_role;

-- ============================================================================
-- 38. Index status from the case-hash index
-- ============================================================================
-- index_status reflects the index intake actually uses.
--
-- run_corpus_storage_and_index_audit counted every upload missing from the
-- legacy corpus_index_batches as unindexed. That index stopped receiving
-- archives on 2026-12-10, so the status stayed 'stale' for good, and every
-- caller gated on 'ready' (the generation plan, the API ZIP upload and the
-- signed CLI upload) answered 503 index_incomplete. Unindexed now means: case
-- hashes that corpus_case_hashes (the duplicate index every commit writes)
-- does not hold. Missing storage objects, missing serials and legacy index
-- rows whose upload is gone still count as drift, as before.
CREATE OR REPLACE FUNCTION public.run_corpus_storage_and_index_audit()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_storage_audit JSONB;
  v_missing_from_storage JSONB;
  v_orphaned_storage JSONB;
  v_storage_count INT := 0;
  v_total_uploads BIGINT := 0;
  v_published_uploads BIGINT := 0;
  v_failed_uploads BIGINT := 0;
  v_missing_seq_uploads BIGINT := 0;
  v_indexed_batches BIGINT := 0;
  v_unindexed_batches TEXT[] := ARRAY[]::TEXT[];
  v_removed_batches TEXT[] := ARRAY[]::TEXT[];
  v_has_drift BOOLEAN := false;
BEGIN
  v_storage_audit := public.get_corpus_storage_audit();
  v_storage_count := COALESCE((v_storage_audit->>'storage_objects_count')::INT, 0);
  v_total_uploads := COALESCE((v_storage_audit->>'db_total_uploads')::BIGINT, 0);
  v_published_uploads := COALESCE((v_storage_audit->>'db_published_uploads')::BIGINT, 0);
  v_failed_uploads := COALESCE((v_storage_audit->>'db_failed_uploads')::BIGINT, 0);
  v_missing_seq_uploads := COALESCE((v_storage_audit->>'db_missing_seq_uploads')::BIGINT, 0);
  v_indexed_batches := COALESCE((v_storage_audit->>'indexed_archives_count')::BIGINT, 0);
  v_missing_from_storage := COALESCE(v_storage_audit->'missing_from_storage', '[]'::jsonb);
  v_orphaned_storage := COALESCE(v_storage_audit->'orphaned_storage_objects', '[]'::jsonb);

  -- Intake duplicate checks read corpus_case_hashes, which every commit
  -- writes. corpus_index_batches is the legacy V21 index: it has taken no new
  -- archive since 2026-12-10, so an upload missing from it is expected and
  -- must not hold index_status at 'stale'. An upload is unindexed when it has
  -- case hashes that corpus_case_hashes does not hold.
  SELECT COALESCE(ARRAY(
    SELECT u.batch_id::TEXT
    FROM public.corpus_uploads u
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND cardinality(u.v21_case_raw_hashes) > 0
      AND NOT EXISTS (SELECT 1 FROM public.corpus_case_hashes h WHERE h.upload_id = u.id)
    ORDER BY u.created_at ASC, u.id
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_unindexed_batches;

  SELECT COALESCE(ARRAY(
    SELECT b.batch_id
    FROM public.corpus_index_batches b
    WHERE b.indexed_active = true
      AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u
                      WHERE u.is_trashed = false AND u.status <> 'failed'
                        AND u.corpus_seq = b.published_corpus_seq)
      AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u
                      WHERE b.published_corpus_seq IS NULL
                        AND u.is_trashed = false AND u.status <> 'failed'
                        AND u.batch_id::TEXT = b.batch_id)
    ORDER BY b.batch_id
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_removed_batches;

  v_has_drift := (
    jsonb_array_length(v_missing_from_storage) > 0
    OR COALESCE(array_length(v_unindexed_batches, 1), 0) > 0
    OR COALESCE(array_length(v_removed_batches, 1), 0) > 0
    OR v_missing_seq_uploads > 0
  );

  UPDATE public.corpus_reconciliation_state
  SET
    storage_objects_count = v_storage_count,
    indexed_archives_count = v_indexed_batches,
    missing_archives = v_missing_from_storage,
    index_status = CASE
      WHEN jsonb_array_length(v_missing_from_storage) > 0 THEN 'partial'
      WHEN v_has_drift THEN 'stale'
      ELSE 'ready'
    END,
    unindexed_archives = CASE WHEN v_has_drift THEN to_jsonb(v_unindexed_batches) ELSE '[]'::jsonb END,
    removed_archives = CASE WHEN v_has_drift THEN to_jsonb(v_removed_batches) ELSE '[]'::jsonb END,
    audit_summary = jsonb_build_object(
      'storage_objects_count', v_storage_count,
      'db_total_uploads', v_total_uploads,
      'db_published_uploads', v_published_uploads,
      'db_failed_uploads', v_failed_uploads,
      'db_missing_seq_uploads', v_missing_seq_uploads,
      'indexed_archives_count', v_indexed_batches,
      'missing_from_storage_count', jsonb_array_length(v_missing_from_storage),
      'orphaned_storage_objects_count', jsonb_array_length(v_orphaned_storage),
      'orphaned_storage_objects', (
        SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
        FROM (SELECT elem FROM jsonb_array_elements(v_orphaned_storage) AS elem LIMIT 100) sub
      )
    )
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'has_drift', v_has_drift,
    'storage_objects_count', v_storage_count,
    'db_published_uploads', v_published_uploads,
    'indexed_archives_count', v_indexed_batches
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.run_corpus_storage_and_index_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_corpus_storage_and_index_audit() TO service_role;

-- ============================================================================
-- 39. Ops health watchdog
-- ============================================================================
-- Ops health watchdog.
--
-- Every hour pg_cron calls prompt-push?action=health. The edge function reads
-- public.get_ops_health_report() (database-side checks), adds the backup check
-- it can only do against R2, and sends a Web Push to admin devices when the
-- set of failing checks changes, again every 12 hours while it stays failing,
-- and once when everything is healthy again. State lives in ops_health_state.
-- Nothing here changes corpus data.

CREATE TABLE IF NOT EXISTS public.ops_health_state (
  id TEXT PRIMARY KEY DEFAULT 'primary' CHECK (id = 'primary'),
  last_checked_at TIMESTAMPTZ,
  last_status TEXT NOT NULL DEFAULT 'ok' CHECK (last_status IN ('ok', 'warn', 'fail')),
  last_report JSONB NOT NULL DEFAULT '{}'::JSONB,
  alert_fingerprint TEXT NOT NULL DEFAULT '',
  last_alert_at TIMESTAMPTZ,
  last_alert_result JSONB
);
INSERT INTO public.ops_health_state (id) VALUES ('primary') ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.ops_health_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ops_health_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ops_health_state TO service_role;

-- Database-side checks. Each check is {id, status: ok|warn|fail, detail}.
-- Windows are two hours so one hourly run never misses a failure between runs.
CREATE OR REPLACE FUNCTION public.get_ops_health_report()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_checks JSONB := '[]'::JSONB;
  v_n BIGINT;
  v_detail JSONB;
  v_db_bytes BIGINT;
  v_audit JSONB;
  v_index_status TEXT;
BEGIN
  -- 1. pg_cron runs that failed.
  SELECT count(*), COALESCE(jsonb_object_agg(jobname, n), '{}'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT j.jobname, count(*) AS n
    FROM cron.job_run_details d
    JOIN cron.job j ON j.jobid = d.jobid
    WHERE d.start_time > now() - interval '2 hours'
      AND d.status = 'failed'
    GROUP BY j.jobname
  ) f;
  v_checks := v_checks || jsonb_build_object('id', 'cron_failed',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 2. Active jobs that ran before but not in the last two hours (every job runs
  --    hourly or faster). A job with no run history yet is new, not silent.
  SELECT count(*), COALESCE(jsonb_agg(jobname ORDER BY jobname), '[]'::JSONB)
  INTO v_n, v_detail
  FROM cron.job j
  WHERE j.active
    AND EXISTS (SELECT 1 FROM cron.job_run_details d WHERE d.jobid = j.jobid)
    AND NOT EXISTS (
      SELECT 1 FROM cron.job_run_details d
      WHERE d.jobid = j.jobid AND d.start_time > now() - interval '2 hours'
    );
  v_checks := v_checks || jsonb_build_object('id', 'cron_silent',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 3. Edge calls made by cron that failed or reported failures in their body.
  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object(
           'status', r.status_code, 'error', left(COALESCE(r.error_msg, r.content), 160)) ORDER BY r.id DESC)
           FILTER (WHERE r.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT x.*, row_number() OVER (ORDER BY x.id DESC) AS rn
    FROM net._http_response x
    WHERE x.created > now() - interval '2 hours'
      AND (x.timed_out IS TRUE
        OR x.error_msg IS NOT NULL
        OR x.status_code IS NULL
        OR x.status_code NOT BETWEEN 200 AND 299
        OR x.content ~ '"(failed|needs_attention)":\s*[1-9]')
  ) r;
  v_checks := v_checks || jsonb_build_object('id', 'job_http_errors',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 4 and 5. Archives missing from storage, and the intake index status.
  PERFORM public.run_corpus_storage_and_index_audit();
  v_audit := public.get_corpus_storage_audit();
  v_n := jsonb_array_length(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB));
  v_checks := v_checks || jsonb_build_object('id', 'archives_missing',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n,
      'sample', (SELECT COALESCE(jsonb_agg(e), '[]'::JSONB) FROM (
        SELECT e FROM jsonb_array_elements(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB)) e LIMIT 5) s)));
  SELECT s.index_status INTO v_index_status FROM public.corpus_reconciliation_state s WHERE s.id = 'primary';
  v_checks := v_checks || jsonb_build_object('id', 'index_status',
    'status', CASE WHEN COALESCE(v_index_status, 'ready') = 'ready' THEN 'ok' ELSE 'warn' END,
    'detail', jsonb_build_object('index_status', v_index_status));

  -- 6. Database size against the 500 MB plan limit.
  v_db_bytes := pg_database_size(current_database());
  v_checks := v_checks || jsonb_build_object('id', 'db_size',
    'status', CASE WHEN v_db_bytes > 450 * 1024 * 1024 THEN 'fail'
                   WHEN v_db_bytes > 380 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_db_bytes / 1048576.0)));

  -- 7. Upload failures caused by the system (not by archive content).
  SELECT count(*), COALESCE(jsonb_agg(DISTINCT d.error_code), '[]'::JSONB)
  INTO v_n, v_detail
  FROM public.upload_diagnostics d
  WHERE d.status = 'open'
    AND d.last_seen_at > now() - interval '2 hours'
    AND (d.stage IN ('db_commit', 'finalize', 'storage')
      OR d.error_code IN ('network_timeout', 'unexpected_server_error', 'storage_error'));
  v_checks := v_checks || jsonb_build_object('id', 'upload_system_errors',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'codes', v_detail));

  -- 8. Stored uploads that automatic recovery could not finish.
  SELECT count(*) INTO v_n FROM public.staged_upload_recoveries r WHERE r.status = 'needs_attention';
  v_checks := v_checks || jsonb_build_object('id', 'staged_needs_attention',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n));

  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);
END;
$$;
REVOKE ALL ON FUNCTION public.get_ops_health_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health_report() TO service_role;

-- Accounts that receive ops alerts: the same rule as private.is_current_user_admin().
CREATE OR REPLACE FUNCTION public.list_ops_alert_user_ids()
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.id
  FROM public.profiles p
  WHERE lower(trim(p.role)) = 'admin'
     OR p.is_ceo = true
     OR lower(trim(p.position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman');
$$;
REVOKE ALL ON FUNCTION public.list_ops_alert_user_ids() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_ops_alert_user_ids() TO service_role;

-- Schedules (or reschedules) the hourly watchdog for this environment, e.g.
--   SELECT public.schedule_ops_health_watchdog('https://<ref>.supabase.co/functions/v1/prompt-push');
CREATE OR REPLACE FUNCTION public.schedule_ops_health_watchdog(p_function_url TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job BIGINT;
BEGIN
  IF p_function_url IS NULL OR p_function_url !~ '^https://[A-Za-z0-9.-]+/functions/v1/prompt-push$' THEN
    RAISE EXCEPTION 'invalid_function_url' USING ERRCODE = '22023';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'ops-health-watchdog';
  SELECT cron.schedule(
    'ops-health-watchdog',
    '7 * * * *',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
        ),
        body := '{"action":"health"}'::jsonb,
        timeout_milliseconds := 25000
      );$job$,
      p_function_url || '?action=health'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_ops_health_watchdog(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_ops_health_watchdog(TEXT) TO service_role;

-- ============================================================================
-- 40. Legacy V21 case hashes in the intake duplicate index
-- ============================================================================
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

-- ============================================================================
-- 41. Duplicate checks from the case-hash index
-- ============================================================================
-- Duplicate checks no longer read the legacy case table.
--
-- check_corpus_duplicates_batch matched case content against the legacy
-- corpus_index_cases (raw_sha256) and its case IDs (cid). Since
-- 20261218005000 every legacy case hash is in corpus_case_hashes, which the
-- v21_case_content check already reads, so the legacy case lookups are
-- dropped. The legacy case IDs ('v21-<batch hash>-cNN') belong only to those
-- archives, whose re-upload is still caught by file SHA, batch ID and case
-- content. The archive-level checks against corpus_index_batches remain.
CREATE OR REPLACE FUNCTION public.check_corpus_duplicates_batch(p_items JSONB)
RETURNS TABLE(item_id TEXT, is_duplicate BOOLEAN, match_type TEXT, reason TEXT)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
SET statement_timeout = '30s'
AS $function$
DECLARE
  v_ids TEXT[];
  v_shas TEXT[];
  v_contents TEXT[];
  v_v21_batches TEXT[];
  v_case_raw_json JSONB[];

  v_all_shas TEXT[];
  v_all_contents TEXT[];
  v_all_v21_batches TEXT[];
  v_all_case_hashes TEXT[];

  v_matched_upload_shas TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_contents TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_case_hashes TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_shas TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_batches TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF (SELECT auth.uid()) IS NULL
     AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  SELECT
    array_agg(t.elem->>'id' ORDER BY t.ord),
    array_agg(NULLIF(lower(trim(t.elem->>'sha256')), '') ORDER BY t.ord),
    array_agg(NULLIF(lower(trim(t.elem->>'content_sha256')), '') ORDER BY t.ord),
    array_agg(NULLIF(trim(t.elem->>'batch_id'), '') ORDER BY t.ord),
    array_agg(CASE WHEN jsonb_typeof(t.elem->'case_raw_hashes') = 'array' THEN t.elem->'case_raw_hashes' ELSE '[]'::jsonb END ORDER BY t.ord)
  INTO v_ids, v_shas, v_contents, v_v21_batches, v_case_raw_json
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
  WHERE t.ord <= 500;

  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_shas) x WHERE x IS NOT NULL) INTO v_all_shas;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_contents) x WHERE x IS NOT NULL) INTO v_all_contents;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_v21_batches) x WHERE x IS NOT NULL) INTO v_all_v21_batches;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_case_raw_json) j, LATERAL jsonb_array_elements_text(j) x WHERE NULLIF(trim(x), '') IS NOT NULL) INTO v_all_case_hashes;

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
    v_matched_upload_case_hashes := private.active_case_hash_matches(v_all_case_hashes, NULL);
  END IF;


  RETURN QUERY
  WITH parsed AS (
    SELECT
      u.ord,
      u.item_id,
      u.sha256,
      u.content_sha256,
      u.v21_batch_id,
      ARRAY(SELECT jsonb_array_elements_text(u.case_raw_json)) AS case_raw_hashes
    FROM unnest(v_ids, v_shas, v_contents, v_v21_batches, v_case_raw_json)
      WITH ORDINALITY AS u(item_id, sha256, content_sha256, v21_batch_id, case_raw_json, ord)
  )
  SELECT
    i.item_id,
    (m.match_type IS NOT NULL) AS is_duplicate,
    m.match_type,
    m.reason
  FROM parsed i
  CROSS JOIN LATERAL (
    SELECT
      CASE
        WHEN i.sha256 IS NOT NULL AND i.sha256 = ANY(v_matched_upload_shas) THEN 'sha256'
        WHEN i.content_sha256 IS NOT NULL AND i.content_sha256 = ANY(v_matched_upload_contents) THEN 'content_sha256'
        WHEN i.v21_batch_id IS NOT NULL AND i.v21_batch_id = ANY(v_matched_upload_v21_batches) THEN 'v21_batch_id'
        WHEN array_length(i.case_raw_hashes, 1) > 0 AND i.case_raw_hashes && v_matched_upload_case_hashes THEN 'v21_case_content'
        WHEN i.sha256 IS NOT NULL AND i.sha256 = ANY(v_matched_idx_shas) THEN 'indexed_batch_sha'
        WHEN i.v21_batch_id IS NOT NULL AND i.v21_batch_id = ANY(v_matched_idx_batches) THEN 'indexed_batch_id'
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
        ELSE NULL
      END AS reason
  ) m
  ORDER BY i.ord;
END;
$function$;

REVOKE ALL ON FUNCTION public.check_corpus_duplicates_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_corpus_duplicates_batch(JSONB) TO authenticated, service_role;

-- ============================================================================
-- 42. Retire legacy V21 projections (view_json, novelty_signals, role targets)
-- ============================================================================
-- Retire the legacy V21 projection data.
--
-- corpus_index_cases.view_json / novelty_signals (~105 MB as JSON) and
-- corpus_role_targets (~110k rows, 76 MB) were last written on 2026-12-10.
-- Nothing reads them any more: exact duplicates come from corpus_case_hashes
-- (backfilled in legacy_case_hashes_backfill), the duplicate check stopped
-- reading the legacy table (duplicate_check_case_hashes) and the edge paths no
-- longer load them (2026-12-17). A permanent, restore-tested copy of the data
-- is kept in R2 under db-backups/archive/craftly-2026-12-17-legacy-v21.dump.gpg.
--
-- commit_screened_corpus_batch keeps its cid/raw/norm duplicate guard and the
-- slim corpus_index_cases row, but no longer writes the dropped columns or
-- role targets. Run VACUUM FULL public.corpus_index_cases afterwards (outside a
-- transaction) to return the space.

CREATE OR REPLACE FUNCTION public.commit_screened_corpus_batch(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_batch_id TEXT := p_payload->>'batch_id';
  v_source_sha TEXT := p_payload->>'source_sha256';
  v_candidate_sha TEXT := p_payload->>'candidate_sha256';
  v_content_sha TEXT := NULLIF(lower(trim(p_payload->>'content_sha256')), '');
  v_projection TEXT := p_payload->>'projection_hash';
  v_mode TEXT := COALESCE(p_payload->>'mode', 'admit');
  v_uploaded_by UUID := NULLIF(p_payload->>'uploaded_by', '')::UUID;
  v_orig_filename TEXT := COALESCE(NULLIF(p_payload->>'original_filename', ''), 'corpus.zip');
  v_dataset_name TEXT := COALESCE(NULLIF(p_payload->>'dataset_name', ''), 'default-corpus');
  v_model_version TEXT := COALESCE(NULLIF(p_payload->>'model_version', ''), 'v1.0');
  v_format_version TEXT := NULLIF(trim(p_payload->>'format_version'), '');
  v_r12_summary JSONB := CASE
    WHEN jsonb_typeof(p_payload->'r12_summary') = 'object' THEN p_payload->'r12_summary'
    ELSE NULL::JSONB
  END;
  v_storage_path TEXT := p_payload->>'storage_path';
  v_target_storage_path TEXT := p_payload->>'storage_path';
  v_stage_first BOOLEAN := COALESCE((p_payload->>'stage_first')::BOOLEAN, false);
  v_orig_storage_path TEXT := p_payload->>'original_storage_path';
  v_cand_storage_path TEXT := p_payload->>'candidate_storage_path';
  v_file_size BIGINT := COALESCE((p_payload->>'file_size_bytes')::BIGINT, 0);
  v_upload_batch_uuid UUID := COALESCE(NULLIF(p_payload->>'upload_batch_uuid', '')::UUID, gen_random_uuid());
  v_raw_batch_uuid_present BOOLEAN := NULLIF(trim(COALESCE(p_payload->>'upload_batch_uuid', '')), '') IS NOT NULL;
  v_effective_v21_batch TEXT;
  v_case_raw_hashes TEXT[];
  v_index_status TEXT;
  v_existing RECORD;
  v_dup_case RECORD;
  v_case JSONB;
  v_seq BIGINT := NULLIF(p_payload->>'published_corpus_seq', '')::BIGINT;
  v_upload_id UUID := NULL;
  v_event_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  v_effective_v21_batch := NULLIF(
    CASE
      WHEN v_batch_id IS NOT NULL AND trim(v_batch_id) <> ''
           AND (NOT v_raw_batch_uuid_present OR trim(v_batch_id) <> v_upload_batch_uuid::TEXT)
      THEN trim(v_batch_id)
      ELSE NULL
    END,
    ''
  );

  SELECT NULLIF(
    ARRAY(
      SELECT DISTINCT h
      FROM (
        SELECT NULLIF(lower(trim(x)), '') AS h
        FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(p_payload->'case_raw_hashes') = 'array' THEN p_payload->'case_raw_hashes' ELSE '[]'::JSONB END
        ) AS x
        UNION ALL
        SELECT NULLIF(lower(trim(c->>'raw_sha256')), '') AS h
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(p_payload->'cases') = 'array' THEN p_payload->'cases' ELSE '[]'::JSONB END
        ) AS c
      ) s
      WHERE h IS NOT NULL
    ),
    ARRAY[]::TEXT[]
  )
  INTO v_case_raw_hashes;

  SELECT index_status INTO v_index_status
  FROM public.corpus_reconciliation_state
  WHERE id = 'primary';

  IF v_mode = 'admit' AND COALESCE(v_index_status, 'partial') <> 'ready' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'http_status', 503,
      'code', 'index_incomplete',
      'message', 'Index scan is partial or stale; publication is withheld until reconciliation completes.'
    );
  END IF;

  SELECT batch_id, source_sha256, projection_hash, receipt, published_corpus_seq, decision, code
  INTO v_existing
  FROM public.corpus_index_batches
  WHERE (batch_id = v_batch_id OR source_sha256 = v_source_sha)
    AND indexed_active = true
  LIMIT 1;

  IF FOUND THEN
    IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
      UPDATE public.corpus_uploads
      SET
        sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
        content_sha256 = COALESCE(content_sha256, v_content_sha),
        v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
        v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
        format_version = COALESCE(format_version, v_format_version),
        r12_summary = COALESCE(r12_summary, v_r12_summary)
      WHERE is_trashed = false
        AND status <> 'failed'
        AND (
          (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
          OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
        )
        AND (
          sha256 IS NULL
          OR content_sha256 IS NULL
          OR v21_batch_id IS NULL
          OR v21_case_raw_hashes IS NULL
          OR (v_format_version IS NOT NULL AND format_version IS NULL)
          OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
        );
    END IF;

    IF v_existing.batch_id = v_batch_id
       AND v_existing.source_sha256 = v_source_sha
       AND v_existing.projection_hash = v_projection THEN
      RETURN jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'http_status', 200,
        'code', 'already_indexed',
        'corpus_seq', v_existing.published_corpus_seq,
        'receipt', v_existing.receipt
      );
    ELSE
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'identity_conflict',
        'message', 'Batch ID or archive digest conflicts with a previously registered archive.'
      );
    END IF;
  END IF;

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    SELECT cid, batch_id INTO v_dup_case
    FROM public.corpus_index_cases c
    WHERE c.cid = v_case->>'cid'
       OR c.raw_sha256 = v_case->>'raw_sha256'
       OR c.norm_sha256 = v_case->>'norm_sha256'
    LIMIT 1;

    IF FOUND THEN
      IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
        UPDATE public.corpus_uploads
        SET
          sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
          content_sha256 = COALESCE(content_sha256, v_content_sha),
          v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
          v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
          format_version = COALESCE(format_version, v_format_version),
          r12_summary = COALESCE(r12_summary, v_r12_summary)
        WHERE is_trashed = false
          AND status <> 'failed'
          AND (
            (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
            OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
          )
          AND (
            sha256 IS NULL
            OR content_sha256 IS NULL
            OR v21_batch_id IS NULL
            OR v21_case_raw_hashes IS NULL
            OR (v_format_version IS NOT NULL AND format_version IS NULL)
            OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
          );
      END IF;

      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'repeated_workflow',
        'colliding_case_id', v_case->>'cid',
        'existing_case_id', v_dup_case.cid,
        'existing_batch_id', v_dup_case.batch_id
      );
    END IF;
  END LOOP;

  IF v_mode = 'admit' THEN
    INSERT INTO public.corpus_uploads (
      batch_id,
      uploaded_by,
      original_filename,
      storage_path,
      file_size_bytes,
      sha256,
      content_sha256,
      v21_batch_id,
      v21_case_raw_hashes,
      format_version,
      r12_summary,
      mime_type,
      dataset_name,
      model_version,
      status
    )
    VALUES (
      v_upload_batch_uuid,
      v_uploaded_by,
      v_orig_filename,
      v_storage_path,
      v_file_size,
      COALESCE(v_candidate_sha, v_source_sha),
      v_content_sha,
      v_effective_v21_batch,
      v_case_raw_hashes,
      v_format_version,
      v_r12_summary,
      'application/zip',
      v_dataset_name,
      v_model_version,
      'queued'
    )
    RETURNING id, corpus_seq INTO v_upload_id, v_seq;

    v_target_storage_path := public.canonical_corpus_storage_path(v_uploaded_by, v_seq);
    IF NOT v_stage_first THEN
      v_storage_path := v_target_storage_path;
      UPDATE public.corpus_uploads
      SET storage_path = v_storage_path
      WHERE id = v_upload_id;
    END IF;
  ELSIF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
    UPDATE public.corpus_uploads
    SET
      sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
      content_sha256 = COALESCE(content_sha256, v_content_sha),
      v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
      v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
      format_version = COALESCE(format_version, v_format_version),
      r12_summary = COALESCE(r12_summary, v_r12_summary)
    WHERE is_trashed = false
      AND status <> 'failed'
      AND (
        (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
        OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
      )
      AND (
        sha256 IS NULL
        OR content_sha256 IS NULL
        OR v21_batch_id IS NULL
        OR v21_case_raw_hashes IS NULL
        OR (v_format_version IS NOT NULL AND format_version IS NULL)
        OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
      );
  END IF;

  INSERT INTO public.corpus_index_batches (
    batch_id,
    uploaded_by,
    original_filename,
    source_sha256,
    candidate_sha256,
    original_storage_path,
    candidate_storage_path,
    partition,
    mode,
    decision,
    code,
    projection_hash,
    case_count,
    role_row_count,
    events,
    receipt,
    published_corpus_seq,
    indexed_active
  )
  VALUES (
    v_batch_id,
    v_uploaded_by,
    v_orig_filename,
    v_source_sha,
    v_candidate_sha,
    v_orig_storage_path,
    COALESCE(v_target_storage_path, v_storage_path, v_cand_storage_path),
    'train',
    v_mode,
    'PASS',
    CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    v_projection,
    COALESCE((p_payload->>'case_count')::INT, 0),
    COALESCE((p_payload->>'role_row_count')::INT, 0),
    COALESCE(p_payload->'events', '[]'::JSONB),
    jsonb_set(
      COALESCE(p_payload->'receipt', '{}'::JSONB),
      '{corpus_seq}',
      COALESCE(to_jsonb(v_seq), 'null'::JSONB),
      true
    ),
    v_seq,
    true
  );

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_index_cases (
      cid, batch_id, root_cid, is_root, variant_relation,
      track, language, difficulty, family, domain,
      keywords, raw_sha256, norm_sha256
    )
    VALUES (
      v_case->>'cid',
      v_batch_id,
      v_case->>'root_cid',
      COALESCE((v_case->>'is_root')::BOOLEAN, true),
      COALESCE(v_case->>'variant_relation', 'primary'),
      COALESCE(v_case->>'track', 'unspecified'),
      COALESCE(v_case->>'language', 'unspecified'),
      COALESCE(v_case->>'difficulty', 'unspecified'),
      COALESCE(v_case->>'family', 'unspecified'),
      COALESCE(v_case->>'domain', 'unspecified'),
      COALESCE(v_case->'keywords', '[]'::JSONB),
      v_case->>'raw_sha256',
      v_case->>'norm_sha256'
    );
  END LOOP;

  INSERT INTO public.corpus_intake_events (
    batch_id, event_type, actor_id, source_sha256, payload
  )
  VALUES (
    v_batch_id,
    CASE WHEN v_mode = 'baseline' THEN 'baseline_indexed' ELSE 'candidate_committed' END,
    v_uploaded_by,
    v_source_sha,
    jsonb_build_object('corpus_seq', v_seq, 'candidate_sha256', v_candidate_sha)
  )
  RETURNING event_id INTO v_event_id;

  UPDATE public.corpus_reconciliation_state
  SET
    indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
    last_reconciled_at = now()
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'http_status', CASE WHEN v_mode = 'baseline' THEN 200 ELSE 201 END,
    'code', CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    'upload_id', v_upload_id,
    'corpus_seq', v_seq,
    'storage_path', v_storage_path,
    'target_storage_path', COALESCE(v_target_storage_path, v_storage_path),
    'event_id', v_event_id
  );
END;
$function$;

ALTER TABLE public.corpus_index_cases
  DROP COLUMN IF EXISTS view_json,
  DROP COLUMN IF EXISTS novelty_signals;

TRUNCATE TABLE public.corpus_role_targets;

-- ============================================================================
-- 43. Faster R2 archive offload (every 3 minutes)
-- ============================================================================
-- Run the R2 archive offload every 3 minutes instead of every 10.
--
-- A run moves up to 150 archives in about 52 seconds. More parallel workers do
-- not help (8 workers moved 291 archives in 124 s, the same rate as 4), so the
-- job runs more often instead. Each run stops starting new copies after its
-- 110 s budget and the HTTP call times out at 140 s, so runs 180 s apart do not
-- overlap. Backlog on 2026-12-17: 6,517 archives (~600 MB) in Supabase Storage,
-- now about 2 hours instead of about 7.

CREATE OR REPLACE FUNCTION public.schedule_r2_archive_offload(p_function_url TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job BIGINT;
BEGIN
  IF p_function_url IS NULL OR p_function_url !~ '^https://[A-Za-z0-9.-]+/functions/v1/corpus-upload$' THEN
    RAISE EXCEPTION 'invalid_function_url' USING ERRCODE = '22023';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'r2-archive-offload';
  SELECT cron.schedule(
    'r2-archive-offload',
    '*/3 * * * *',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-recovery-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'staged_recovery_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 140000
      );$job$,
      p_function_url || '?action=offload_archives_to_r2'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_r2_archive_offload(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_r2_archive_offload(TEXT) TO service_role;

-- Reschedule the existing job in place; environments without it are untouched.
SELECT cron.alter_job(jobid, schedule := '*/3 * * * *')
FROM cron.job
WHERE jobname = 'r2-archive-offload';

-- ============================================================================
-- 44. Ops health watchdog: file storage check
-- ============================================================================
-- Ops health watchdog: add a file-storage check.
--
-- Supabase Storage on this plan holds 1 GB. Archives are offloaded to R2, so
-- the buckets should stay small; if the offload stalls, uploads keep landing in
-- Supabase Storage until it is full and uploads fail. The new storage_size check
-- warns above 700 MB and fails above 900 MB (sum of all buckets), and reports
-- how many archives still sit in corpus-archives. The other checks are
-- unchanged.

CREATE OR REPLACE FUNCTION public.get_ops_health_report()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_checks JSONB := '[]'::JSONB;
  v_n BIGINT;
  v_detail JSONB;
  v_db_bytes BIGINT;
  v_storage_bytes BIGINT;
  v_audit JSONB;
  v_index_status TEXT;
BEGIN
  -- 1. pg_cron runs that failed.
  SELECT count(*), COALESCE(jsonb_object_agg(jobname, n), '{}'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT j.jobname, count(*) AS n
    FROM cron.job_run_details d
    JOIN cron.job j ON j.jobid = d.jobid
    WHERE d.start_time > now() - interval '2 hours'
      AND d.status = 'failed'
    GROUP BY j.jobname
  ) f;
  v_checks := v_checks || jsonb_build_object('id', 'cron_failed',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 2. Active jobs that ran before but not in the last two hours (every job runs
  --    hourly or faster). A job with no run history yet is new, not silent.
  SELECT count(*), COALESCE(jsonb_agg(jobname ORDER BY jobname), '[]'::JSONB)
  INTO v_n, v_detail
  FROM cron.job j
  WHERE j.active
    AND EXISTS (SELECT 1 FROM cron.job_run_details d WHERE d.jobid = j.jobid)
    AND NOT EXISTS (
      SELECT 1 FROM cron.job_run_details d
      WHERE d.jobid = j.jobid AND d.start_time > now() - interval '2 hours'
    );
  v_checks := v_checks || jsonb_build_object('id', 'cron_silent',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 3. Edge calls made by cron that failed or reported failures in their body.
  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object(
           'status', r.status_code, 'error', left(COALESCE(r.error_msg, r.content), 160)) ORDER BY r.id DESC)
           FILTER (WHERE r.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT x.*, row_number() OVER (ORDER BY x.id DESC) AS rn
    FROM net._http_response x
    WHERE x.created > now() - interval '2 hours'
      AND (x.timed_out IS TRUE
        OR x.error_msg IS NOT NULL
        OR x.status_code IS NULL
        OR x.status_code NOT BETWEEN 200 AND 299
        OR x.content ~ '"(failed|needs_attention)":\s*[1-9]')
  ) r;
  v_checks := v_checks || jsonb_build_object('id', 'job_http_errors',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 4 and 5. Archives missing from storage, and the intake index status.
  PERFORM public.run_corpus_storage_and_index_audit();
  v_audit := public.get_corpus_storage_audit();
  v_n := jsonb_array_length(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB));
  v_checks := v_checks || jsonb_build_object('id', 'archives_missing',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n,
      'sample', (SELECT COALESCE(jsonb_agg(e), '[]'::JSONB) FROM (
        SELECT e FROM jsonb_array_elements(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB)) e LIMIT 5) s)));
  SELECT s.index_status INTO v_index_status FROM public.corpus_reconciliation_state s WHERE s.id = 'primary';
  v_checks := v_checks || jsonb_build_object('id', 'index_status',
    'status', CASE WHEN COALESCE(v_index_status, 'ready') = 'ready' THEN 'ok' ELSE 'warn' END,
    'detail', jsonb_build_object('index_status', v_index_status));

  -- 6. Database size against the 500 MB plan limit.
  v_db_bytes := pg_database_size(current_database());
  v_checks := v_checks || jsonb_build_object('id', 'db_size',
    'status', CASE WHEN v_db_bytes > 450 * 1024 * 1024 THEN 'fail'
                   WHEN v_db_bytes > 380 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_db_bytes / 1048576.0)));

  -- 7. Upload failures caused by the system (not by archive content).
  SELECT count(*), COALESCE(jsonb_agg(DISTINCT d.error_code), '[]'::JSONB)
  INTO v_n, v_detail
  FROM public.upload_diagnostics d
  WHERE d.status = 'open'
    AND d.last_seen_at > now() - interval '2 hours'
    AND (d.stage IN ('db_commit', 'finalize', 'storage')
      OR d.error_code IN ('network_timeout', 'unexpected_server_error', 'storage_error'));
  v_checks := v_checks || jsonb_build_object('id', 'upload_system_errors',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'codes', v_detail));

  -- 8. Stored uploads that automatic recovery could not finish.
  SELECT count(*) INTO v_n FROM public.staged_upload_recoveries r WHERE r.status = 'needs_attention';
  v_checks := v_checks || jsonb_build_object('id', 'staged_needs_attention',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n));

  -- 9. File storage (all Supabase Storage buckets) against the 1 GB plan limit.
  --    Archives move to R2, so this should stay small; growth means the offload stalled.
  SELECT COALESCE(sum((o.metadata ->> 'size')::BIGINT), 0),
         count(*) FILTER (WHERE o.bucket_id = 'corpus-archives')
  INTO v_storage_bytes, v_n
  FROM storage.objects o;
  v_checks := v_checks || jsonb_build_object('id', 'storage_size',
    'status', CASE WHEN v_storage_bytes > 900 * 1024 * 1024 THEN 'fail'
                   WHEN v_storage_bytes > 700 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_storage_bytes / 1048576.0), 'archives_in_supabase', v_n));

  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);
END;
$$;
REVOKE ALL ON FUNCTION public.get_ops_health_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health_report() TO service_role;

-- ============================================================================
-- 45. Ops health watchdog: edge function 5xx check
-- ============================================================================
-- Ops health watchdog: count 5xx responses of the edge functions.
--
-- The watchdog saw failed cron calls and upload diagnostics, but not a 5xx
-- that an edge function returned to a browser or the CLI. Every function now
-- records its own 5xx responses (supabase/functions/_shared/edge_errors.ts) in
-- edge_error_events, kept for 30 days. The new edge_errors check warns on any
-- such response in the last two hours and fails at five or more. The other
-- checks are unchanged.

CREATE TABLE IF NOT EXISTS public.edge_error_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  fn TEXT NOT NULL CHECK (char_length(fn) <= 64),
  action TEXT CHECK (char_length(action) <= 80),
  method TEXT NOT NULL CHECK (char_length(method) <= 10),
  status INTEGER NOT NULL CHECK (status BETWEEN 500 AND 599),
  code TEXT CHECK (char_length(code) <= 80),
  message TEXT CHECK (char_length(message) <= 300)
);
CREATE INDEX IF NOT EXISTS idx_edge_error_events_at ON public.edge_error_events (at DESC);
ALTER TABLE public.edge_error_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.edge_error_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.edge_error_events TO service_role;

CREATE OR REPLACE FUNCTION public.get_ops_health_report()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_checks JSONB := '[]'::JSONB;
  v_n BIGINT;
  v_detail JSONB;
  v_db_bytes BIGINT;
  v_storage_bytes BIGINT;
  v_audit JSONB;
  v_index_status TEXT;
BEGIN
  -- 1. pg_cron runs that failed.
  SELECT count(*), COALESCE(jsonb_object_agg(jobname, n), '{}'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT j.jobname, count(*) AS n
    FROM cron.job_run_details d
    JOIN cron.job j ON j.jobid = d.jobid
    WHERE d.start_time > now() - interval '2 hours'
      AND d.status = 'failed'
    GROUP BY j.jobname
  ) f;
  v_checks := v_checks || jsonb_build_object('id', 'cron_failed',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 2. Active jobs that ran before but not in the last two hours (every job runs
  --    hourly or faster). A job with no run history yet is new, not silent.
  SELECT count(*), COALESCE(jsonb_agg(jobname ORDER BY jobname), '[]'::JSONB)
  INTO v_n, v_detail
  FROM cron.job j
  WHERE j.active
    AND EXISTS (SELECT 1 FROM cron.job_run_details d WHERE d.jobid = j.jobid)
    AND NOT EXISTS (
      SELECT 1 FROM cron.job_run_details d
      WHERE d.jobid = j.jobid AND d.start_time > now() - interval '2 hours'
    );
  v_checks := v_checks || jsonb_build_object('id', 'cron_silent',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 3. Edge calls made by cron that failed or reported failures in their body.
  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object(
           'status', r.status_code, 'error', left(COALESCE(r.error_msg, r.content), 160)) ORDER BY r.id DESC)
           FILTER (WHERE r.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT x.*, row_number() OVER (ORDER BY x.id DESC) AS rn
    FROM net._http_response x
    WHERE x.created > now() - interval '2 hours'
      AND (x.timed_out IS TRUE
        OR x.error_msg IS NOT NULL
        OR x.status_code IS NULL
        OR x.status_code NOT BETWEEN 200 AND 299
        OR x.content ~ '"(failed|needs_attention)":\s*[1-9]')
  ) r;
  v_checks := v_checks || jsonb_build_object('id', 'job_http_errors',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 4 and 5. Archives missing from storage, and the intake index status.
  PERFORM public.run_corpus_storage_and_index_audit();
  v_audit := public.get_corpus_storage_audit();
  v_n := jsonb_array_length(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB));
  v_checks := v_checks || jsonb_build_object('id', 'archives_missing',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n,
      'sample', (SELECT COALESCE(jsonb_agg(e), '[]'::JSONB) FROM (
        SELECT e FROM jsonb_array_elements(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB)) e LIMIT 5) s)));
  SELECT s.index_status INTO v_index_status FROM public.corpus_reconciliation_state s WHERE s.id = 'primary';
  v_checks := v_checks || jsonb_build_object('id', 'index_status',
    'status', CASE WHEN COALESCE(v_index_status, 'ready') = 'ready' THEN 'ok' ELSE 'warn' END,
    'detail', jsonb_build_object('index_status', v_index_status));

  -- 6. Database size against the 500 MB plan limit.
  v_db_bytes := pg_database_size(current_database());
  v_checks := v_checks || jsonb_build_object('id', 'db_size',
    'status', CASE WHEN v_db_bytes > 450 * 1024 * 1024 THEN 'fail'
                   WHEN v_db_bytes > 380 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_db_bytes / 1048576.0)));

  -- 7. Upload failures caused by the system (not by archive content).
  SELECT count(*), COALESCE(jsonb_agg(DISTINCT d.error_code), '[]'::JSONB)
  INTO v_n, v_detail
  FROM public.upload_diagnostics d
  WHERE d.status = 'open'
    AND d.last_seen_at > now() - interval '2 hours'
    AND (d.stage IN ('db_commit', 'finalize', 'storage')
      OR d.error_code IN ('network_timeout', 'unexpected_server_error', 'storage_error'));
  v_checks := v_checks || jsonb_build_object('id', 'upload_system_errors',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'codes', v_detail));

  -- 8. Stored uploads that automatic recovery could not finish.
  SELECT count(*) INTO v_n FROM public.staged_upload_recoveries r WHERE r.status = 'needs_attention';
  v_checks := v_checks || jsonb_build_object('id', 'staged_needs_attention',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n));

  -- 9. File storage (all Supabase Storage buckets) against the 1 GB plan limit.
  --    Archives move to R2, so this should stay small; growth means the offload stalled.
  SELECT COALESCE(sum((o.metadata ->> 'size')::BIGINT), 0),
         count(*) FILTER (WHERE o.bucket_id = 'corpus-archives')
  INTO v_storage_bytes, v_n
  FROM storage.objects o;
  v_checks := v_checks || jsonb_build_object('id', 'storage_size',
    'status', CASE WHEN v_storage_bytes > 900 * 1024 * 1024 THEN 'fail'
                   WHEN v_storage_bytes > 700 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_storage_bytes / 1048576.0), 'archives_in_supabase', v_n));

  -- 10. 5xx responses recorded by the edge functions themselves (edge_errors.ts).
  --     index_incomplete is the index_status check above, so it is not counted twice.
  DELETE FROM public.edge_error_events e WHERE e.at < now() - interval '30 days';
  SELECT count(*),
         COALESCE(jsonb_agg(jsonb_build_object('fn', x.fn, 'action', x.action, 'status', x.status,
           'code', x.code, 'message', left(x.message, 160), 'at', x.at) ORDER BY x.at DESC)
           FILTER (WHERE x.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT e.*, row_number() OVER (ORDER BY e.at DESC) AS rn
    FROM public.edge_error_events e
    WHERE e.at > now() - interval '2 hours'
      AND COALESCE(e.code, '') <> 'index_incomplete'
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'edge_errors',
    'status', CASE WHEN v_n >= 5 THEN 'fail' WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);
END;
$$;
REVOKE ALL ON FUNCTION public.get_ops_health_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health_report() TO service_role;

-- ============================================================================
-- 46. Verifiable coding-task packages (phase 1)
-- ============================================================================
-- Verifiable coding-task packages, phase 1 (ADR 0014).
--
-- coding_tasks holds one row per craftly-task/1 package. The package ZIP lives
-- in R2 under tasks/<task_id>/<sha256>.zip; the row records where, its hash,
-- and the validation state. The task runner (GitHub Actions) claims pending
-- packages with a lease and a claim token, validates them in its sandbox and
-- reports back. Only reports carrying the current claim token count.
-- Exact duplicates: no two accepted tasks may share a content fingerprint.
-- Everything is service-role only; the corpus-upload edge function is the
-- only caller.

CREATE TABLE IF NOT EXISTS public.coding_tasks (
  task_id TEXT PRIMARY KEY CHECK (task_id ~ '^ct-[a-z0-9][a-z0-9-]{2,78}$'),
  format TEXT NOT NULL DEFAULT 'craftly-task/1' CHECK (format = 'craftly-task/1'),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'validating', 'accepted', 'rejected')),
  tier TEXT CHECK (tier IN ('A', 'B', 'C')),
  kind TEXT CHECK (char_length(kind) <= 32),
  runtime_python TEXT CHECK (char_length(runtime_python) <= 8),
  statement_language TEXT CHECK (char_length(statement_language) <= 8),
  origin TEXT CHECK (char_length(origin) <= 32),
  source_ref TEXT CHECK (char_length(source_ref) <= 300),
  uploaded_by UUID,
  package_key TEXT NOT NULL UNIQUE CHECK (char_length(package_key) <= 300),
  package_sha256 TEXT NOT NULL UNIQUE CHECK (package_sha256 ~ '^[0-9a-f]{64}$'),
  package_bytes INTEGER NOT NULL CHECK (package_bytes > 0),
  fingerprint TEXT CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  f2p_count INTEGER,
  p2p_count INTEGER,
  hidden_count INTEGER,
  source_files INTEGER,
  source_lines INTEGER,
  rejection_reason TEXT CHECK (char_length(rejection_reason) <= 600),
  duplicate_of TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  claim_token UUID,
  lease_until TIMESTAMPTZ,
  validated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_coding_tasks_queue ON public.coding_tasks (created_at)
  WHERE status IN ('pending', 'validating');
CREATE UNIQUE INDEX IF NOT EXISTS uq_coding_tasks_accepted_fingerprint
  ON public.coding_tasks (fingerprint) WHERE status = 'accepted';
ALTER TABLE public.coding_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.coding_tasks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.coding_tasks TO service_role;

CREATE TABLE IF NOT EXISTS public.coding_task_validations (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES public.coding_tasks (task_id) ON DELETE CASCADE,
  claim_token UUID NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('accepted', 'rejected', 'error')),
  report JSONB NOT NULL CHECK (pg_column_size(report) <= 65536),
  runner JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (pg_column_size(runner) <= 4096),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_coding_task_validations_task
  ON public.coding_task_validations (task_id, created_at DESC);
ALTER TABLE public.coding_task_validations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.coding_task_validations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.coding_task_validations TO service_role;

-- Register an uploaded package. A rejected task may be replaced by a new
-- package under the same task_id; anything else keeps its id.
CREATE OR REPLACE FUNCTION public.register_coding_task(
  p_task_id TEXT,
  p_package_key TEXT,
  p_sha256 TEXT,
  p_bytes INTEGER,
  p_kind TEXT,
  p_runtime_python TEXT,
  p_statement_language TEXT,
  p_origin TEXT,
  p_source_ref TEXT,
  p_uploaded_by UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.coding_tasks%ROWTYPE;
  v_other TEXT;
BEGIN
  SELECT task_id INTO v_other FROM public.coding_tasks
   WHERE package_sha256 = p_sha256 AND task_id <> p_task_id;
  IF v_other IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'duplicate_package', 'task_id', v_other);
  END IF;

  SELECT * INTO v_row FROM public.coding_tasks WHERE task_id = p_task_id FOR UPDATE;
  IF FOUND THEN
    IF v_row.package_sha256 = p_sha256 THEN
      RETURN jsonb_build_object('ok', true, 'code', 'exists', 'task_id', p_task_id, 'status', v_row.status);
    END IF;
    IF v_row.status <> 'rejected' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'task_id_taken', 'task_id', p_task_id, 'status', v_row.status);
    END IF;
    UPDATE public.coding_tasks SET
      status = 'pending', tier = NULL, kind = p_kind, runtime_python = p_runtime_python,
      statement_language = p_statement_language, origin = p_origin, source_ref = p_source_ref,
      uploaded_by = p_uploaded_by, package_key = p_package_key, package_sha256 = p_sha256,
      package_bytes = p_bytes, fingerprint = NULL, f2p_count = NULL, p2p_count = NULL,
      hidden_count = NULL, source_files = NULL, source_lines = NULL, rejection_reason = NULL,
      duplicate_of = NULL, attempts = 0, claim_token = NULL, lease_until = NULL,
      validated_at = NULL, updated_at = now()
    WHERE task_id = p_task_id;
    RETURN jsonb_build_object('ok', true, 'code', 'replaced', 'task_id', p_task_id, 'status', 'pending',
      'previous_package_key', v_row.package_key);
  END IF;

  INSERT INTO public.coding_tasks (
    task_id, kind, runtime_python, statement_language, origin, source_ref, uploaded_by,
    package_key, package_sha256, package_bytes
  ) VALUES (
    p_task_id, p_kind, p_runtime_python, p_statement_language, p_origin, p_source_ref, p_uploaded_by,
    p_package_key, p_sha256, p_bytes
  );
  RETURN jsonb_build_object('ok', true, 'code', 'created', 'task_id', p_task_id, 'status', 'pending');
END;
$$;

-- Claim up to p_limit packages for validation. Expired leases are reclaimed;
-- a package claimed 5 times without a report is rejected.
CREATE OR REPLACE FUNCTION public.claim_coding_task_validations(
  p_limit INTEGER DEFAULT 10,
  p_lease_seconds INTEGER DEFAULT 900
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_out JSONB;
BEGIN
  UPDATE public.coding_tasks SET
    status = 'rejected', rejection_reason = 'runner_gave_up: no report after 5 claims',
    claim_token = NULL, lease_until = NULL, updated_at = now()
  WHERE status = 'validating' AND lease_until < now() AND attempts >= 5;

  WITH picked AS (
    SELECT task_id FROM public.coding_tasks
     WHERE status = 'pending' OR (status = 'validating' AND lease_until < now())
     ORDER BY created_at, task_id
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 100)
     FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.coding_tasks t SET
      status = 'validating',
      claim_token = gen_random_uuid(),
      lease_until = now() + make_interval(secs => LEAST(GREATEST(COALESCE(p_lease_seconds, 900), 60), 7200)),
      attempts = t.attempts + 1,
      updated_at = now()
    FROM picked WHERE t.task_id = picked.task_id
    RETURNING t.task_id, t.package_key, t.package_sha256, t.claim_token, t.attempts, t.created_at
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'task_id', task_id, 'package_key', package_key, 'package_sha256', package_sha256,
    'claim_token', claim_token, 'attempts', attempts) ORDER BY created_at, task_id), '[]'::JSONB)
  INTO v_out FROM claimed;
  RETURN v_out;
END;
$$;

-- Record a validation report for a claimed package.
CREATE OR REPLACE FUNCTION public.record_coding_task_validation(
  p_task_id TEXT,
  p_claim_token UUID,
  p_report JSONB,
  p_runner JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.coding_tasks%ROWTYPE;
  v_outcome TEXT := p_report->>'outcome';
  v_reason TEXT;
  v_dup TEXT;
  v_fp TEXT := p_report->>'fingerprint';
  v_tier TEXT := p_report->>'tier';
BEGIN
  SELECT * INTO v_row FROM public.coding_tasks WHERE task_id = p_task_id FOR UPDATE;
  IF NOT FOUND OR v_row.status <> 'validating' OR v_row.claim_token IS DISTINCT FROM p_claim_token THEN
    RETURN jsonb_build_object('ok', false, 'code', 'stale_claim');
  END IF;
  IF v_outcome IS NULL OR v_outcome NOT IN ('accepted', 'rejected', 'error') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'bad_report');
  END IF;
  IF v_outcome = 'accepted' AND (
       p_report->>'task_id' IS DISTINCT FROM p_task_id
       OR v_fp IS NULL OR v_fp !~ '^[0-9a-f]{64}$'
       OR v_tier IS NULL OR v_tier NOT IN ('A', 'B', 'C')
       OR jsonb_typeof(p_report->'checks') <> 'array'
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_report->'checks') c WHERE c->>'status' = 'fail')
     ) THEN
    v_outcome := 'rejected';
    v_reason := 'report_inconsistent: accepted report failed server checks';
  END IF;

  INSERT INTO public.coding_task_validations (task_id, claim_token, outcome, report, runner)
  VALUES (p_task_id, p_claim_token, v_outcome, p_report, COALESCE(p_runner, '{}'::JSONB));

  IF v_outcome = 'error' THEN
    UPDATE public.coding_tasks SET status = 'pending', claim_token = NULL, lease_until = NULL, updated_at = now()
    WHERE task_id = p_task_id;
    RETURN jsonb_build_object('ok', true, 'status', 'pending');
  END IF;

  IF v_outcome = 'accepted' THEN
    SELECT task_id INTO v_dup FROM public.coding_tasks
     WHERE status = 'accepted' AND fingerprint = v_fp AND task_id <> p_task_id;
    IF v_dup IS NOT NULL THEN
      v_outcome := 'rejected';
      v_reason := 'V11 exact duplicate of ' || v_dup;
    END IF;
  END IF;

  IF v_outcome = 'rejected' AND v_reason IS NULL THEN
    SELECT string_agg(c->>'id' || ' ' || COALESCE(c->>'name', '') ||
             CASE WHEN COALESCE(c->>'detail', '') <> '' THEN ' (' || (c->>'detail') || ')' ELSE '' END, '; ')
      INTO v_reason
      FROM jsonb_array_elements(COALESCE(p_report->'checks', '[]'::JSONB)) c
     WHERE c->>'status' = 'fail';
    v_reason := COALESCE(v_reason, 'rejected');
  END IF;

  UPDATE public.coding_tasks SET
    status = v_outcome,
    tier = CASE WHEN v_tier IN ('A', 'B', 'C') THEN v_tier END,
    fingerprint = CASE WHEN v_fp ~ '^[0-9a-f]{64}$' THEN v_fp END,
    f2p_count = (p_report->>'f2p_count')::INTEGER,
    p2p_count = (p_report->>'p2p_count')::INTEGER,
    hidden_count = (p_report->>'hidden_count')::INTEGER,
    source_files = (p_report->>'source_files')::INTEGER,
    source_lines = (p_report->>'source_lines')::INTEGER,
    rejection_reason = left(v_reason, 600),
    duplicate_of = v_dup,
    claim_token = NULL,
    lease_until = NULL,
    validated_at = now(),
    updated_at = now()
  WHERE task_id = p_task_id;
  RETURN jsonb_build_object('ok', true, 'status', v_outcome, 'reason', v_reason);
END;
$$;

-- Admin overview: counts by status and tier, and the latest rejections.
CREATE OR REPLACE FUNCTION public.get_coding_task_summary()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'by_status', COALESCE((SELECT jsonb_object_agg(status, n) FROM (
      SELECT status, count(*) n FROM public.coding_tasks GROUP BY status) s), '{}'::JSONB),
    'accepted_by_tier', COALESCE((SELECT jsonb_object_agg(tier, n) FROM (
      SELECT tier, count(*) n FROM public.coding_tasks WHERE status = 'accepted' GROUP BY tier) s), '{}'::JSONB),
    'oldest_pending_at', (SELECT min(created_at) FROM public.coding_tasks WHERE status IN ('pending', 'validating')),
    'recent_rejections', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'task_id', task_id, 'reason', rejection_reason, 'at', validated_at) ORDER BY validated_at DESC)
      FROM (SELECT task_id, rejection_reason, validated_at FROM public.coding_tasks
             WHERE status = 'rejected' ORDER BY validated_at DESC NULLS LAST LIMIT 20) r), '[]'::JSONB)
  );
$$;

REVOKE ALL ON FUNCTION public.register_coding_task(TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_coding_task_validations(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_coding_task_validation(TEXT, UUID, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_coding_task_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_coding_task(TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_coding_task_validations(INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_coding_task_validation(TEXT, UUID, JSONB, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_coding_task_summary() TO service_role;

-- ============================================================================
-- 47. Contributor upload keys and coding-task feedback
-- ============================================================================
-- Contributor upload keys and coding-task feedback (ADR 0014 phase 2a).
--
-- cli_api_keys.scope: 'admin' keys keep every existing power (their creator
-- must still be an admin). 'upload' keys can only upload: R12 archives and
-- craftly-task/1 packages through corpus-upload. Any contributor may create
-- upload keys for themselves; corpus-api and corpus-cli refuse them. Every
-- existing key is an admin key.
--
-- coding_task_uploads_today: per-contributor daily cap on task uploads.
-- get_my_coding_tasks: a contributor's own tasks with the checks of their
-- latest validation, for the "My coding tasks" card.

ALTER TABLE public.cli_api_keys
  ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'admin';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cli_api_keys_scope_check') THEN
    ALTER TABLE public.cli_api_keys
      ADD CONSTRAINT cli_api_keys_scope_check CHECK (scope IN ('admin', 'upload'));
  END IF;
END $$;
GRANT SELECT (scope) ON public.cli_api_keys TO authenticated;

CREATE OR REPLACE FUNCTION public.coding_task_uploads_today(p_user UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT count(*)::INTEGER FROM public.coding_tasks
   WHERE uploaded_by = p_user AND created_at > now() - interval '24 hours';
$$;

CREATE OR REPLACE FUNCTION public.get_my_coding_tasks(p_user UUID, p_limit INTEGER DEFAULT 100)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'by_status', COALESCE((SELECT jsonb_object_agg(status, n) FROM (
        SELECT status, count(*) n FROM public.coding_tasks WHERE uploaded_by = p_user GROUP BY status) s), '{}'::JSONB),
    'tasks', COALESCE((SELECT jsonb_agg(row_to_json(x)::JSONB ORDER BY x.created_at DESC) FROM (
      SELECT t.task_id, t.status, t.tier, t.kind, t.statement_language, t.f2p_count, t.p2p_count,
             t.hidden_count, t.source_files, t.source_lines, t.rejection_reason, t.duplicate_of,
             t.created_at, t.validated_at,
             (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                        'id', c->>'id', 'name', c->>'name', 'status', c->>'status', 'detail', c->>'detail')), '[]'::JSONB)
                FROM jsonb_array_elements(COALESCE(v.report->'checks', '[]'::JSONB)) c) AS checks
        FROM public.coding_tasks t
        LEFT JOIN LATERAL (
          SELECT report FROM public.coding_task_validations
           WHERE task_id = t.task_id ORDER BY created_at DESC LIMIT 1) v ON true
       WHERE t.uploaded_by = p_user
       ORDER BY t.created_at DESC
       LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)) x), '[]'::JSONB)
  );
$$;

REVOKE ALL ON FUNCTION public.coding_task_uploads_today(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_coding_tasks(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coding_task_uploads_today(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_my_coding_tasks(UUID, INTEGER) TO service_role;

-- ============================================================================
-- 48. Coding-task human review
-- ============================================================================
-- Human review of validated coding tasks (ADR 0014, phase 2).
--
-- The validator proves a task runs; an admin judges whether it is worth
-- training on: a fair statement, a non-trivial defect, hidden tests that do
-- not leak the fix. Only accepted tasks are reviewed. A review belongs to one
-- package version: a new package under the same task_id resets the review.
-- Verdicts: approved (usable), needs_fix (the author may upload a new package
-- under the same task_id) and rejected (kept out of training).
-- Nobody reviews their own upload, except tasks converted from R12 archives
-- (source_ref 'r12:...'), whose author is the archive's contributor.
-- Everything stays service-role only; corpus-upload checks the admin role.

ALTER TABLE public.coding_tasks
  ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'unreviewed',
  ADD COLUMN IF NOT EXISTS review_note TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coding_tasks_review_status_check') THEN
    ALTER TABLE public.coding_tasks ADD CONSTRAINT coding_tasks_review_status_check
      CHECK (review_status IN ('unreviewed', 'approved', 'needs_fix', 'rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coding_tasks_review_note_check') THEN
    ALTER TABLE public.coding_tasks ADD CONSTRAINT coding_tasks_review_note_check
      CHECK (char_length(review_note) <= 2000);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_coding_tasks_review_queue ON public.coding_tasks (created_at)
  WHERE status = 'accepted' AND review_status = 'unreviewed';

CREATE TABLE IF NOT EXISTS public.coding_task_reviews (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES public.coding_tasks (task_id) ON DELETE CASCADE,
  package_sha256 TEXT NOT NULL CHECK (package_sha256 ~ '^[0-9a-f]{64}$'),
  reviewer_id UUID NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('approved', 'needs_fix', 'rejected')),
  checklist JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(checklist) = 'object' AND pg_column_size(checklist) <= 2048),
  note TEXT CHECK (char_length(note) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_coding_task_reviews_task ON public.coding_task_reviews (task_id, created_at DESC);
ALTER TABLE public.coding_task_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.coding_task_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.coding_task_reviews TO service_role;

-- A new package version clears the previous review.
CREATE OR REPLACE FUNCTION public.reset_coding_task_review()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.package_sha256 IS DISTINCT FROM OLD.package_sha256 THEN
    NEW.review_status := 'unreviewed';
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.review_note := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_coding_tasks_reset_review ON public.coding_tasks;
CREATE TRIGGER trg_coding_tasks_reset_review
  BEFORE UPDATE OF package_sha256 ON public.coding_tasks
  FOR EACH ROW EXECUTE FUNCTION public.reset_coding_task_review();

-- Register an uploaded package. A rejected task, or one a reviewer sent back
-- (needs_fix), may be replaced by a new package under the same task_id.
CREATE OR REPLACE FUNCTION public.register_coding_task(
  p_task_id TEXT,
  p_package_key TEXT,
  p_sha256 TEXT,
  p_bytes INTEGER,
  p_kind TEXT,
  p_runtime_python TEXT,
  p_statement_language TEXT,
  p_origin TEXT,
  p_source_ref TEXT,
  p_uploaded_by UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.coding_tasks%ROWTYPE;
  v_other TEXT;
BEGIN
  SELECT task_id INTO v_other FROM public.coding_tasks
   WHERE package_sha256 = p_sha256 AND task_id <> p_task_id;
  IF v_other IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'duplicate_package', 'task_id', v_other);
  END IF;

  SELECT * INTO v_row FROM public.coding_tasks WHERE task_id = p_task_id FOR UPDATE;
  IF FOUND THEN
    IF v_row.package_sha256 = p_sha256 THEN
      RETURN jsonb_build_object('ok', true, 'code', 'exists', 'task_id', p_task_id, 'status', v_row.status);
    END IF;
    IF v_row.status <> 'rejected' AND v_row.review_status <> 'needs_fix' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'task_id_taken', 'task_id', p_task_id, 'status', v_row.status);
    END IF;
    UPDATE public.coding_tasks SET
      status = 'pending', tier = NULL, kind = p_kind, runtime_python = p_runtime_python,
      statement_language = p_statement_language, origin = p_origin, source_ref = p_source_ref,
      uploaded_by = p_uploaded_by, package_key = p_package_key, package_sha256 = p_sha256,
      package_bytes = p_bytes, fingerprint = NULL, f2p_count = NULL, p2p_count = NULL,
      hidden_count = NULL, source_files = NULL, source_lines = NULL, rejection_reason = NULL,
      duplicate_of = NULL, attempts = 0, claim_token = NULL, lease_until = NULL,
      validated_at = NULL, updated_at = now()
    WHERE task_id = p_task_id;
    RETURN jsonb_build_object('ok', true, 'code', 'replaced', 'task_id', p_task_id, 'status', 'pending',
      'previous_package_key', v_row.package_key);
  END IF;

  INSERT INTO public.coding_tasks (
    task_id, kind, runtime_python, statement_language, origin, source_ref, uploaded_by,
    package_key, package_sha256, package_bytes
  ) VALUES (
    p_task_id, p_kind, p_runtime_python, p_statement_language, p_origin, p_source_ref, p_uploaded_by,
    p_package_key, p_sha256, p_bytes
  );
  RETURN jsonb_build_object('ok', true, 'code', 'created', 'task_id', p_task_id, 'status', 'pending');
END;
$$;

CREATE OR REPLACE FUNCTION public.record_coding_task_review(
  p_task_id TEXT,
  p_reviewer UUID,
  p_verdict TEXT,
  p_checklist JSONB,
  p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.coding_tasks%ROWTYPE;
  v_note TEXT := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF p_verdict IS NULL OR p_verdict NOT IN ('approved', 'needs_fix', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_verdict');
  END IF;
  IF p_verdict <> 'approved' AND (v_note IS NULL OR char_length(v_note) < 10) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'note_required');
  END IF;
  IF char_length(v_note) > 2000 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'note_too_long');
  END IF;
  SELECT * INTO v_row FROM public.coding_tasks WHERE task_id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  IF v_row.status <> 'accepted' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_validated');
  END IF;
  IF v_row.uploaded_by = p_reviewer AND COALESCE(v_row.source_ref, '') NOT LIKE 'r12:%' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'own_task');
  END IF;
  INSERT INTO public.coding_task_reviews (task_id, package_sha256, reviewer_id, verdict, checklist, note)
  VALUES (p_task_id, v_row.package_sha256, p_reviewer, p_verdict, COALESCE(p_checklist, '{}'::JSONB), v_note);
  UPDATE public.coding_tasks SET
    review_status = p_verdict, review_note = v_note, reviewed_by = p_reviewer,
    reviewed_at = now(), updated_at = now()
  WHERE task_id = p_task_id;
  RETURN jsonb_build_object('ok', true, 'task_id', p_task_id, 'review_status', p_verdict);
END;
$$;

-- Admin overview: totals, per-contributor counts and a filtered task list.
-- p_status: any coding_tasks.status or NULL; p_review: any review_status or
-- NULL; 'queue' lists accepted, unreviewed tasks oldest first.
CREATE OR REPLACE FUNCTION public.get_coding_task_admin_list(
  p_status TEXT DEFAULT NULL,
  p_review TEXT DEFAULT NULL,
  p_search TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 100
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH f AS (
    SELECT t.* FROM public.coding_tasks t
     WHERE (p_status IS NULL OR t.status = p_status)
       AND (p_review IS NULL
            OR (p_review = 'queue' AND t.status = 'accepted' AND t.review_status = 'unreviewed')
            OR (p_review <> 'queue' AND t.review_status = p_review))
       AND (NULLIF(btrim(COALESCE(p_search, '')), '') IS NULL
            OR t.task_id ILIKE '%' || btrim(p_search) || '%'
            OR t.uploaded_by IN (SELECT id FROM public.profiles
                                  WHERE full_name ILIKE '%' || btrim(p_search) || '%'
                                     OR email ILIKE '%' || btrim(p_search) || '%'))
  )
  SELECT jsonb_build_object(
    'totals', jsonb_build_object(
      'all', (SELECT count(*) FROM public.coding_tasks),
      'pending', (SELECT count(*) FROM public.coding_tasks WHERE status IN ('pending', 'validating')),
      'accepted', (SELECT count(*) FROM public.coding_tasks WHERE status = 'accepted'),
      'rejected', (SELECT count(*) FROM public.coding_tasks WHERE status = 'rejected'),
      'review_queue', (SELECT count(*) FROM public.coding_tasks WHERE status = 'accepted' AND review_status = 'unreviewed'),
      'approved', (SELECT count(*) FROM public.coding_tasks WHERE review_status = 'approved'),
      'needs_fix', (SELECT count(*) FROM public.coding_tasks WHERE review_status = 'needs_fix'),
      'review_rejected', (SELECT count(*) FROM public.coding_tasks WHERE review_status = 'rejected'),
      'approved_tier_b', (SELECT count(*) FROM public.coding_tasks WHERE review_status = 'approved' AND tier IN ('B', 'C'))
    ),
    'contributors', COALESCE((SELECT jsonb_agg(row_to_json(c)::JSONB ORDER BY c.total DESC) FROM (
      SELECT t.uploaded_by AS user_id, COALESCE(p.full_name, p.email, 'Unknown') AS name,
             count(*) AS total,
             count(*) FILTER (WHERE t.status = 'accepted') AS accepted,
             count(*) FILTER (WHERE t.status = 'rejected') AS rejected,
             count(*) FILTER (WHERE t.status IN ('pending', 'validating')) AS pending,
             count(*) FILTER (WHERE t.review_status = 'approved') AS approved,
             count(*) FILTER (WHERE t.review_status = 'needs_fix') AS needs_fix,
             count(*) FILTER (WHERE t.tier IN ('B', 'C') AND t.status = 'accepted') AS tier_b,
             max(t.created_at) AS last_upload
        FROM public.coding_tasks t LEFT JOIN public.profiles p ON p.id = t.uploaded_by
       GROUP BY t.uploaded_by, p.full_name, p.email) c), '[]'::JSONB),
    'matched', (SELECT count(*) FROM f),
    'tasks', COALESCE((SELECT jsonb_agg(row_to_json(x)::JSONB) FROM (
      SELECT f.task_id, f.status, f.tier, f.kind, f.statement_language, f.origin, f.source_ref,
             f.f2p_count, f.p2p_count, f.hidden_count, f.source_files, f.source_lines,
             f.rejection_reason, f.duplicate_of, f.package_bytes, f.created_at, f.validated_at,
             f.review_status, f.review_note, f.reviewed_at, f.uploaded_by,
             COALESCE(p.full_name, p.email, 'Unknown') AS uploader_name,
             COALESCE(r.full_name, r.email) AS reviewer_name
        FROM f
        LEFT JOIN public.profiles p ON p.id = f.uploaded_by
        LEFT JOIN public.profiles r ON r.id = f.reviewed_by
       ORDER BY CASE WHEN p_review = 'queue' THEN f.created_at END ASC, f.created_at DESC
       LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)) x), '[]'::JSONB)
  );
$$;

-- One task for the review viewer: its row, latest checks and review history.
CREATE OR REPLACE FUNCTION public.get_coding_task_admin_detail(p_task_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN t.task_id IS NULL THEN NULL ELSE jsonb_build_object(
    'task_id', t.task_id, 'status', t.status, 'tier', t.tier, 'package_key', t.package_key,
    'package_sha256', t.package_sha256, 'uploaded_by', t.uploaded_by, 'source_ref', t.source_ref,
    'review_status', t.review_status,
    'checks', COALESCE((SELECT v.report->'checks' FROM public.coding_task_validations v
                         WHERE v.task_id = t.task_id ORDER BY v.created_at DESC LIMIT 1), '[]'::JSONB),
    'reviews', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'verdict', r.verdict, 'note', r.note, 'checklist', r.checklist, 'created_at', r.created_at,
          'current', r.package_sha256 = t.package_sha256,
          'reviewer_name', COALESCE(p.full_name, p.email)) ORDER BY r.created_at DESC)
        FROM public.coding_task_reviews r LEFT JOIN public.profiles p ON p.id = r.reviewer_id
       WHERE r.task_id = t.task_id), '[]'::JSONB)
  ) END
  FROM (SELECT NULL) d LEFT JOIN public.coding_tasks t ON t.task_id = p_task_id;
$$;

CREATE OR REPLACE FUNCTION public.get_my_coding_tasks(p_user UUID, p_limit INTEGER DEFAULT 100)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'by_status', COALESCE((SELECT jsonb_object_agg(status, n) FROM (
        SELECT status, count(*) n FROM public.coding_tasks WHERE uploaded_by = p_user GROUP BY status) s), '{}'::JSONB),
    'by_review', COALESCE((SELECT jsonb_object_agg(review_status, n) FROM (
        SELECT review_status, count(*) n FROM public.coding_tasks
         WHERE uploaded_by = p_user AND status = 'accepted' GROUP BY review_status) r), '{}'::JSONB),
    'tasks', COALESCE((SELECT jsonb_agg(row_to_json(x)::JSONB ORDER BY x.created_at DESC) FROM (
      SELECT t.task_id, t.status, t.tier, t.kind, t.statement_language, t.f2p_count, t.p2p_count,
             t.hidden_count, t.source_files, t.source_lines, t.rejection_reason, t.duplicate_of,
             t.created_at, t.validated_at, t.review_status, t.review_note, t.reviewed_at,
             (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                        'id', c->>'id', 'name', c->>'name', 'status', c->>'status', 'detail', c->>'detail')), '[]'::JSONB)
                FROM jsonb_array_elements(COALESCE(v.report->'checks', '[]'::JSONB)) c) AS checks
        FROM public.coding_tasks t
        LEFT JOIN LATERAL (
          SELECT report FROM public.coding_task_validations
           WHERE task_id = t.task_id ORDER BY created_at DESC LIMIT 1) v ON true
       WHERE t.uploaded_by = p_user
       ORDER BY t.created_at DESC
       LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)) x), '[]'::JSONB)
  );
$$;

REVOKE ALL ON FUNCTION public.reset_coding_task_review() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_coding_task_review(TEXT, UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_coding_task_admin_list(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_coding_task_admin_detail(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_coding_task_review(TEXT, UUID, TEXT, JSONB, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_coding_task_admin_list(TEXT, TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_coding_task_admin_detail(TEXT) TO service_role;

-- ============================================================================
-- 49. Coding-task hidden-test custody
-- ============================================================================
-- Hidden-test custody for coding tasks (ADR 0014 section 4, phase 2).
--
-- Once a package is accepted, the edge function splits it in two:
--   * the environment bundle (task.json, repo/, tests/visible/, env/), stored at
--     tasks/<task_id>/env-<sha256>.zip; package_key then points at it;
--   * the grader bundle (tests/hidden/, solution/), stored under the private
--     prefix tasks-private/<task_id>/grader-<sha256>.zip, which no signed link
--     may serve.
-- The full upload is deleted after the split. package_sha256 keeps the hash of
-- the original upload (duplicate checks and review identity); env_sha256 and
-- grader_sha256 hash the two bundles. A package with neither hidden tests nor
-- a solution keeps its upload as the environment bundle and has no grader key.

ALTER TABLE public.coding_tasks
  ADD COLUMN IF NOT EXISTS env_sha256 TEXT CHECK (env_sha256 ~ '^[0-9a-f]{64}$'),
  ADD COLUMN IF NOT EXISTS grader_key TEXT UNIQUE
    CHECK (grader_key LIKE 'tasks-private/%' AND char_length(grader_key) <= 300),
  ADD COLUMN IF NOT EXISTS grader_sha256 TEXT CHECK (grader_sha256 ~ '^[0-9a-f]{64}$'),
  ADD COLUMN IF NOT EXISTS custody_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_coding_tasks_custody_due ON public.coding_tasks (validated_at)
  WHERE status = 'accepted' AND custody_at IS NULL;

-- Accepted packages that still hold their hidden part in the upload.
CREATE OR REPLACE FUNCTION public.coding_tasks_custody_due(p_limit INTEGER DEFAULT 10)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'task_id', d.task_id, 'package_key', d.package_key, 'package_sha256', d.package_sha256)
      ORDER BY d.validated_at, d.task_id), '[]'::JSONB)
  FROM (SELECT task_id, package_key, package_sha256, validated_at FROM public.coding_tasks
         WHERE status = 'accepted' AND custody_at IS NULL
         ORDER BY validated_at, task_id
         LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50)) d;
$$;

-- Commit a split. Refused unless the row is still accepted, not yet split and
-- holds the same upload the bundles were made from.
CREATE OR REPLACE FUNCTION public.record_coding_task_custody(
  p_task_id TEXT,
  p_package_sha256 TEXT,
  p_env_key TEXT,
  p_env_sha256 TEXT,
  p_grader_key TEXT,
  p_grader_sha256 TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.coding_tasks%ROWTYPE;
BEGIN
  IF (p_grader_key IS NULL) <> (p_grader_sha256 IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_grader');
  END IF;
  IF p_env_key IS NULL OR p_env_key NOT LIKE 'tasks/%' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_env_key');
  END IF;
  SELECT * INTO v_row FROM public.coding_tasks WHERE task_id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  IF v_row.package_sha256 <> p_package_sha256 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'stale_package');
  END IF;
  IF v_row.status <> 'accepted' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_accepted');
  END IF;
  IF v_row.custody_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'already_split');
  END IF;
  UPDATE public.coding_tasks SET
    package_key = p_env_key, env_sha256 = p_env_sha256, grader_key = p_grader_key,
    grader_sha256 = p_grader_sha256, custody_at = now(), updated_at = now()
  WHERE task_id = p_task_id;
  RETURN jsonb_build_object('ok', true, 'task_id', p_task_id, 'previous_package_key', v_row.package_key);
END;
$$;

-- A replaced package also clears its custody; the caller deletes the old grader bundle.
CREATE OR REPLACE FUNCTION public.register_coding_task(
  p_task_id TEXT,
  p_package_key TEXT,
  p_sha256 TEXT,
  p_bytes INTEGER,
  p_kind TEXT,
  p_runtime_python TEXT,
  p_statement_language TEXT,
  p_origin TEXT,
  p_source_ref TEXT,
  p_uploaded_by UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.coding_tasks%ROWTYPE;
  v_other TEXT;
BEGIN
  SELECT task_id INTO v_other FROM public.coding_tasks
   WHERE package_sha256 = p_sha256 AND task_id <> p_task_id;
  IF v_other IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'duplicate_package', 'task_id', v_other);
  END IF;

  SELECT * INTO v_row FROM public.coding_tasks WHERE task_id = p_task_id FOR UPDATE;
  IF FOUND THEN
    IF v_row.package_sha256 = p_sha256 THEN
      RETURN jsonb_build_object('ok', true, 'code', 'exists', 'task_id', p_task_id, 'status', v_row.status);
    END IF;
    IF v_row.status <> 'rejected' AND v_row.review_status <> 'needs_fix' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'task_id_taken', 'task_id', p_task_id, 'status', v_row.status);
    END IF;
    UPDATE public.coding_tasks SET
      status = 'pending', tier = NULL, kind = p_kind, runtime_python = p_runtime_python,
      statement_language = p_statement_language, origin = p_origin, source_ref = p_source_ref,
      uploaded_by = p_uploaded_by, package_key = p_package_key, package_sha256 = p_sha256,
      package_bytes = p_bytes, fingerprint = NULL, f2p_count = NULL, p2p_count = NULL,
      hidden_count = NULL, source_files = NULL, source_lines = NULL, rejection_reason = NULL,
      duplicate_of = NULL, attempts = 0, claim_token = NULL, lease_until = NULL,
      validated_at = NULL, env_sha256 = NULL, grader_key = NULL, grader_sha256 = NULL,
      custody_at = NULL, updated_at = now()
    WHERE task_id = p_task_id;
    RETURN jsonb_build_object('ok', true, 'code', 'replaced', 'task_id', p_task_id, 'status', 'pending',
      'previous_package_key', v_row.package_key, 'previous_grader_key', v_row.grader_key);
  END IF;

  INSERT INTO public.coding_tasks (
    task_id, kind, runtime_python, statement_language, origin, source_ref, uploaded_by,
    package_key, package_sha256, package_bytes
  ) VALUES (
    p_task_id, p_kind, p_runtime_python, p_statement_language, p_origin, p_source_ref, p_uploaded_by,
    p_package_key, p_sha256, p_bytes
  );
  RETURN jsonb_build_object('ok', true, 'code', 'created', 'task_id', p_task_id, 'status', 'pending');
END;
$$;

-- The review viewer also needs the grader bundle.
CREATE OR REPLACE FUNCTION public.get_coding_task_admin_detail(p_task_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN t.task_id IS NULL THEN NULL ELSE jsonb_build_object(
    'task_id', t.task_id, 'status', t.status, 'tier', t.tier, 'package_key', t.package_key,
    'package_sha256', t.package_sha256, 'uploaded_by', t.uploaded_by, 'source_ref', t.source_ref,
    'review_status', t.review_status, 'env_sha256', t.env_sha256, 'grader_key', t.grader_key,
    'grader_sha256', t.grader_sha256, 'custody_at', t.custody_at,
    'checks', COALESCE((SELECT v.report->'checks' FROM public.coding_task_validations v
                         WHERE v.task_id = t.task_id ORDER BY v.created_at DESC LIMIT 1), '[]'::JSONB),
    'reviews', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'verdict', r.verdict, 'note', r.note, 'checklist', r.checklist, 'created_at', r.created_at,
          'current', r.package_sha256 = t.package_sha256,
          'reviewer_name', COALESCE(p.full_name, p.email)) ORDER BY r.created_at DESC)
        FROM public.coding_task_reviews r LEFT JOIN public.profiles p ON p.id = r.reviewer_id
       WHERE r.task_id = t.task_id), '[]'::JSONB)
  ) END
  FROM (SELECT NULL) d LEFT JOIN public.coding_tasks t ON t.task_id = p_task_id;
$$;

REVOKE ALL ON FUNCTION public.coding_tasks_custody_due(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_coding_task_custody(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.register_coding_task(TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_coding_task_admin_detail(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coding_tasks_custody_due(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_coding_task_custody(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.register_coding_task(TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_coding_task_admin_detail(TEXT) TO service_role;

-- ============================================================================
-- 50. Revoke anonymous execute on corpus list functions
-- ============================================================================
-- Revoke anonymous execute on the corpus list and summary functions.
-- They are SECURITY INVOKER, so row-level security already hides every row from
-- anon, but nothing signed-out needs them: the website calls them only after
-- sign-in. Closing them removes a probe surface and keeps anon at zero grants.
REVOKE EXECUTE ON FUNCTION public.canonical_corpus_storage_path(UUID, BIGINT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.format_corpus_serial_filename(BIGINT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_corpus_oversight_summary(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.list_corpus_upload_ids(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INTEGER) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.list_corpus_uploads_page(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.matches_corpus_status_filter(TEXT, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.canonical_corpus_storage_path(UUID, BIGINT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.format_corpus_serial_filename(BIGINT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_corpus_oversight_summary(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_corpus_upload_ids(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INTEGER) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_corpus_uploads_page(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INTEGER, INTEGER) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.matches_corpus_status_filter(TEXT, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated, service_role;

-- ============================================================================
-- 51. CLI/API key expiry (admin 90 days, upload-only 365 days)
-- ============================================================================
-- Every CLI/API key expires. Admin keys can read and change the whole corpus, so
-- they live at most 90 days; upload-only keys live at most 365 days. The cap is
-- applied in the database, so no code path can create a key that never expires.
-- The edge functions already refuse a key once expires_at has passed.
-- Keys made before this rule get a full term from today rather than expiring at once.
UPDATE public.cli_api_keys
SET expires_at = now() + CASE WHEN scope = 'upload' THEN INTERVAL '365 days' ELSE INTERVAL '90 days' END
WHERE expires_at IS NULL;

CREATE OR REPLACE FUNCTION public.cli_api_keys_cap_expiry()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cap TIMESTAMPTZ;
BEGIN
  v_cap := COALESCE(NEW.created_at, now())
    + CASE WHEN NEW.scope = 'upload' THEN INTERVAL '365 days' ELSE INTERVAL '90 days' END;
  IF NEW.expires_at IS NULL OR NEW.expires_at > v_cap THEN
    NEW.expires_at := v_cap;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.cli_api_keys_cap_expiry() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_cli_api_keys_cap_expiry ON public.cli_api_keys;
CREATE TRIGGER trg_cli_api_keys_cap_expiry
  BEFORE INSERT OR UPDATE OF expires_at, scope, created_at ON public.cli_api_keys
  FOR EACH ROW EXECUTE FUNCTION public.cli_api_keys_cap_expiry();

-- ============================================================================
-- 52. Bulk-download alert (archive_access_log + watchdog check)
-- ============================================================================
-- Bulk-download alert. Every download link an edge function issues to a caller
-- (archive_links, corpus-api, corpus-cli, training manifests) and every coding-task
-- package an admin opens is logged with the account, and the hourly ops watchdog
-- alerts when one account takes 200 or more in an hour (1,000 is a failure).
-- A stolen admin login or key shows up as a spike instead of going unnoticed.
CREATE TABLE IF NOT EXISTS public.archive_access_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor UUID,
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 40),
  objects INTEGER NOT NULL CHECK (objects > 0)
);
CREATE INDEX IF NOT EXISTS idx_archive_access_log_at ON public.archive_access_log (at);
ALTER TABLE public.archive_access_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.archive_access_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.archive_access_log TO service_role;

CREATE OR REPLACE FUNCTION public.get_ops_health_report()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_checks JSONB := '[]'::JSONB;
  v_n BIGINT;
  v_detail JSONB;
  v_db_bytes BIGINT;
  v_storage_bytes BIGINT;
  v_audit JSONB;
  v_index_status TEXT;
BEGIN
  -- 1. pg_cron runs that failed.
  SELECT count(*), COALESCE(jsonb_object_agg(jobname, n), '{}'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT j.jobname, count(*) AS n
    FROM cron.job_run_details d
    JOIN cron.job j ON j.jobid = d.jobid
    WHERE d.start_time > now() - interval '2 hours'
      AND d.status = 'failed'
    GROUP BY j.jobname
  ) f;
  v_checks := v_checks || jsonb_build_object('id', 'cron_failed',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 2. Active jobs that ran before but not in the last two hours (every job runs
  --    hourly or faster). A job with no run history yet is new, not silent.
  SELECT count(*), COALESCE(jsonb_agg(jobname ORDER BY jobname), '[]'::JSONB)
  INTO v_n, v_detail
  FROM cron.job j
  WHERE j.active
    AND EXISTS (SELECT 1 FROM cron.job_run_details d WHERE d.jobid = j.jobid)
    AND NOT EXISTS (
      SELECT 1 FROM cron.job_run_details d
      WHERE d.jobid = j.jobid AND d.start_time > now() - interval '2 hours'
    );
  v_checks := v_checks || jsonb_build_object('id', 'cron_silent',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 3. Edge calls made by cron that failed or reported failures in their body.
  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object(
           'status', r.status_code, 'error', left(COALESCE(r.error_msg, r.content), 160)) ORDER BY r.id DESC)
           FILTER (WHERE r.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT x.*, row_number() OVER (ORDER BY x.id DESC) AS rn
    FROM net._http_response x
    WHERE x.created > now() - interval '2 hours'
      AND (x.timed_out IS TRUE
        OR x.error_msg IS NOT NULL
        OR x.status_code IS NULL
        OR x.status_code NOT BETWEEN 200 AND 299
        OR x.content ~ '"(failed|needs_attention)":\s*[1-9]')
  ) r;
  v_checks := v_checks || jsonb_build_object('id', 'job_http_errors',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 4 and 5. Archives missing from storage, and the intake index status.
  PERFORM public.run_corpus_storage_and_index_audit();
  v_audit := public.get_corpus_storage_audit();
  v_n := jsonb_array_length(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB));
  v_checks := v_checks || jsonb_build_object('id', 'archives_missing',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n,
      'sample', (SELECT COALESCE(jsonb_agg(e), '[]'::JSONB) FROM (
        SELECT e FROM jsonb_array_elements(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB)) e LIMIT 5) s)));
  SELECT s.index_status INTO v_index_status FROM public.corpus_reconciliation_state s WHERE s.id = 'primary';
  v_checks := v_checks || jsonb_build_object('id', 'index_status',
    'status', CASE WHEN COALESCE(v_index_status, 'ready') = 'ready' THEN 'ok' ELSE 'warn' END,
    'detail', jsonb_build_object('index_status', v_index_status));

  -- 6. Database size against the 500 MB plan limit.
  v_db_bytes := pg_database_size(current_database());
  v_checks := v_checks || jsonb_build_object('id', 'db_size',
    'status', CASE WHEN v_db_bytes > 450 * 1024 * 1024 THEN 'fail'
                   WHEN v_db_bytes > 380 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_db_bytes / 1048576.0)));

  -- 7. Upload failures caused by the system (not by archive content).
  SELECT count(*), COALESCE(jsonb_agg(DISTINCT d.error_code), '[]'::JSONB)
  INTO v_n, v_detail
  FROM public.upload_diagnostics d
  WHERE d.status = 'open'
    AND d.last_seen_at > now() - interval '2 hours'
    AND (d.stage IN ('db_commit', 'finalize', 'storage')
      OR d.error_code IN ('network_timeout', 'unexpected_server_error', 'storage_error'));
  v_checks := v_checks || jsonb_build_object('id', 'upload_system_errors',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'codes', v_detail));

  -- 8. Stored uploads that automatic recovery could not finish.
  SELECT count(*) INTO v_n FROM public.staged_upload_recoveries r WHERE r.status = 'needs_attention';
  v_checks := v_checks || jsonb_build_object('id', 'staged_needs_attention',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n));

  -- 9. File storage (all Supabase Storage buckets) against the 1 GB plan limit.
  --    Archives move to R2, so this should stay small; growth means the offload stalled.
  SELECT COALESCE(sum((o.metadata ->> 'size')::BIGINT), 0),
         count(*) FILTER (WHERE o.bucket_id = 'corpus-archives')
  INTO v_storage_bytes, v_n
  FROM storage.objects o;
  v_checks := v_checks || jsonb_build_object('id', 'storage_size',
    'status', CASE WHEN v_storage_bytes > 900 * 1024 * 1024 THEN 'fail'
                   WHEN v_storage_bytes > 700 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_storage_bytes / 1048576.0), 'archives_in_supabase', v_n));

  -- 10. 5xx responses recorded by the edge functions themselves (edge_errors.ts).
  --     index_incomplete is the index_status check above, so it is not counted twice.
  DELETE FROM public.edge_error_events e WHERE e.at < now() - interval '30 days';
  SELECT count(*),
         COALESCE(jsonb_agg(jsonb_build_object('fn', x.fn, 'action', x.action, 'status', x.status,
           'code', x.code, 'message', left(x.message, 160), 'at', x.at) ORDER BY x.at DESC)
           FILTER (WHERE x.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT e.*, row_number() OVER (ORDER BY e.at DESC) AS rn
    FROM public.edge_error_events e
    WHERE e.at > now() - interval '2 hours'
      AND COALESCE(e.code, '') <> 'index_incomplete'
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'edge_errors',
    'status', CASE WHEN v_n >= 5 THEN 'fail' WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 11. Bulk downloads: download links issued to one account in the last hour
  --     (archive_access_log, written by the edge functions). A training export
  --     by an admin also counts: the alert names the account so they can tell.
  DELETE FROM public.archive_access_log a WHERE a.at < now() - interval '90 days';
  SELECT COALESCE(max(x.n), 0),
         COALESCE(jsonb_agg(jsonb_build_object('actor', x.actor, 'name', x.name, 'objects', x.n, 'sources', x.sources)
           ORDER BY x.n DESC) FILTER (WHERE x.n >= 200), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT a.actor, max(COALESCE(NULLIF(p.full_name, ''), p.email, a.actor::TEXT)) AS name,
           sum(a.objects) AS n, jsonb_agg(DISTINCT a.source) AS sources
    FROM public.archive_access_log a
    LEFT JOIN public.profiles p ON p.id = a.actor
    WHERE a.at > now() - interval '1 hour'
    GROUP BY a.actor
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'bulk_downloads',
    'status', CASE WHEN v_n >= 1000 THEN 'fail' WHEN v_n >= 200 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('max_per_account', v_n, 'accounts', v_detail,
      'summary', CASE WHEN v_n >= 200 THEN
        (SELECT string_agg(format('%s: %s', e ->> 'name', e ->> 'objects'), ', ')
         FROM jsonb_array_elements(v_detail) e) END));

  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_ops_health_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health_report() TO service_role;

-- ============================================================================
-- 53. Admin powers require two-step sign-in (aal2)
-- ============================================================================
-- Admin powers need two-step sign-in. private.is_current_user_admin() backs every
-- admin policy (60) and admin function (23); it now also requires the session to
-- be verified with a second factor (JWT claim aal = 'aal2'). An admin who signed
-- in with a password only is treated as a contributor until they enter the code
-- from their authenticator app; the website asks for it (or for setup) at sign-in.
-- CLI and API keys do not go through this function: creating an admin key needs
-- an aal2 session (corpus-upload caller_auth.ts), and keys expire after 90 days.
--
-- Lost authenticator: the project owner deletes the factor in the Supabase
-- dashboard (Authentication -> Users -> the user -> MFA factors), and the admin
-- sets up a new one at the next sign-in.
CREATE OR REPLACE FUNCTION private.is_current_user_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND (
          lower(trim(role)) = 'admin'
          OR is_ceo = true
          OR lower(trim(position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman')
        )
    );
$$;

-- =============================================================================
-- 54. Review priority: calibrate every contributor tier first
-- =============================================================================
-- Review priority: calibrate every contributor's tier first.
-- A contributor's tier (and so the training weight of all their unreviewed
-- archives) is only set after 10 of their cases have a final verdict. The queue
-- now sends reviewers to contributors still short of that, most R12 data first,
-- and only to R12 archives (legacy archives are not exported for training).
-- review_priority_plan() shows the plan to admins without naming contributors.

-- Per contributor: R12 archives, cases with a final verdict, cases claimed or awaiting
-- a second review, and how many more reviews the tier still needs.
CREATE OR REPLACE FUNCTION private.review_calibration()
RETURNS TABLE (
  user_id UUID,
  archives INTEGER,
  r12_archives INTEGER,
  reviewed INTEGER,
  in_progress INTEGER,
  needed INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH arch AS (
    SELECT u.uploaded_by AS uid,
           count(*)::INTEGER AS archives,
           count(*) FILTER (WHERE u.format_version = 'r12.1-zip/1')::INTEGER AS r12_archives
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by IS NOT NULL
    GROUP BY u.uploaded_by
  ),
  done AS (
    SELECT q.author_id AS uid, count(*)::INTEGER AS n
    FROM public.case_quality q
    WHERE q.final_verdict IS NOT NULL
    GROUP BY q.author_id
  ),
  open_work AS (
    SELECT u.uploaded_by AS uid, count(DISTINCT (a.upload_id, a.case_id))::INTEGER AS n
    FROM public.review_assignments a
    JOIN public.corpus_uploads u ON u.id = a.upload_id
    WHERE a.kind IN ('sample', 'double') AND a.status IN ('open', 'claimed', 'submitted')
      AND NOT EXISTS (SELECT 1 FROM public.case_quality q
                      WHERE q.upload_id = a.upload_id AND q.case_id = a.case_id AND q.final_verdict IS NOT NULL)
    GROUP BY u.uploaded_by
  )
  SELECT a.uid, a.archives, a.r12_archives,
         COALESCE(d.n, 0), COALESCE(o.n, 0),
         GREATEST(10 - COALESCE(d.n, 0) - COALESCE(o.n, 0), 0)
  FROM arch a
  LEFT JOIN done d ON d.uid = a.uid
  LEFT JOIN open_work o ON o.uid = a.uid;
$$;
REVOKE ALL ON FUNCTION private.review_calibration() FROM PUBLIC, anon, authenticated;

-- Next review task (blind: never returns who wrote the case).
--   1. resume my unfinished claims   2. ~10%: a gold case
--   3. an open second review         4. a new archive to sample (client picks cases, then claims):
--      first calibration (contributors short of 10 reviewed cases, R12 archives only),
--      then the contributor furthest behind their sample rate (R12 archives first)
CREATE OR REPLACE FUNCTION public.next_review_task()
RETURNS TABLE (
  kind TEXT,
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT,
  uploaded_at TIMESTAMPTZ,
  tier TEXT,
  sample_rate NUMERIC,
  cases_to_review INTEGER,
  assignments JSONB
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_me UUID := (select auth.uid());
  v_assignment public.review_assignments%ROWTYPE;
  v_gold public.review_gold_cases%ROWTYPE;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  PERFORM private.expire_review_claims();

  -- 1. Resume
  RETURN QUERY
  SELECT 'resume'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate,
         count(*)::INTEGER,
         jsonb_agg(jsonb_build_object('assignment_id', a.id, 'case_id', a.case_id) ORDER BY a.claimed_at, a.case_id)
  FROM public.review_assignments a
  JOIN public.corpus_uploads u ON u.id = a.upload_id
  LEFT JOIN private.contributor_review_quality() q ON q.user_id = u.uploaded_by
  WHERE a.reviewer_id = v_me AND a.status = 'claimed' AND NOT u.is_trashed
  GROUP BY u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate
  ORDER BY min(a.claimed_at)
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  -- 2. Gold (about one task in ten)
  IF random() < 0.10 THEN
    SELECT g.* INTO v_gold
    FROM public.review_gold_cases g
    JOIN public.corpus_uploads u ON u.id = g.upload_id
    WHERE g.is_active AND NOT u.is_trashed
      AND u.uploaded_by <> v_me AND g.created_by <> v_me
      AND g.source_reviewer_id IS DISTINCT FROM v_me
      AND NOT EXISTS (SELECT 1 FROM public.case_reviews r
                      WHERE r.upload_id = g.upload_id AND r.case_id = g.case_id AND r.reviewer_id = v_me)
      AND NOT EXISTS (SELECT 1 FROM public.review_assignments a WHERE a.gold_id = g.id AND a.reviewer_id = v_me)
    ORDER BY random()
    LIMIT 1;
    IF v_gold.id IS NOT NULL THEN
      INSERT INTO public.review_assignments (upload_id, case_id, kind, status, reviewer_id, gold_id, claimed_at, expires_at)
      VALUES (v_gold.upload_id, v_gold.case_id, 'gold', 'claimed', v_me, v_gold.id, now(), now() + interval '45 minutes')
      RETURNING * INTO v_assignment;
    END IF;
  END IF;

  -- 3. Second review
  IF v_assignment.id IS NULL THEN
    UPDATE public.review_assignments a
    SET status = 'claimed', reviewer_id = v_me, claimed_at = now(), expires_at = now() + interval '45 minutes'
    WHERE a.id = (
      SELECT a2.id FROM public.review_assignments a2
      JOIN public.corpus_uploads u ON u.id = a2.upload_id
      WHERE a2.kind = 'double' AND a2.status = 'open' AND NOT u.is_trashed
        AND u.uploaded_by <> v_me AND a2.exclude_reviewer_id IS DISTINCT FROM v_me
        AND NOT EXISTS (SELECT 1 FROM public.case_reviews r
                        WHERE r.upload_id = a2.upload_id AND r.case_id = a2.case_id AND r.reviewer_id = v_me)
      ORDER BY a2.created_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING a.* INTO v_assignment;
  END IF;

  IF v_assignment.id IS NOT NULL THEN
    RETURN QUERY
    SELECT 'assigned'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate, 1,
           jsonb_build_array(jsonb_build_object('assignment_id', v_assignment.id, 'case_id', v_assignment.case_id))
    FROM public.corpus_uploads u
    LEFT JOIN private.contributor_review_quality() q ON q.user_id = u.uploaded_by
    WHERE u.id = v_assignment.upload_id;
    RETURN;
  END IF;

  -- 4. New archive: the contributor furthest behind their sample rate
  RETURN QUERY
  WITH busy AS (
    SELECT DISTINCT a.upload_id FROM public.review_assignments a
    WHERE a.kind = 'sample' AND a.status IN ('claimed', 'submitted')
  ),
  coverage AS (
    SELECT u.uploaded_by AS uid,
           count(*) AS total,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = u.id)) AS reviewed
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
    GROUP BY u.uploaded_by
  ),
  candidates AS (
    SELECT u.id, u.uploaded_by, (u.format_version = 'r12.1-zip/1') AS is_r12 FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
      AND u.id NOT IN (SELECT b.upload_id FROM busy b)
      AND NOT EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM public.review_skips s WHERE s.upload_id = u.id AND s.reviewer_id = v_me)
  ),
  calibrating AS (
    -- Contributors still short of the 10 reviewed cases a tier needs, most R12 data first;
    -- one of the top three at random so the reviewer cannot tell whose archive comes next.
    SELECT rc.user_id AS uid
    FROM private.review_calibration() rc
    WHERE rc.needed > 0 AND rc.user_id <> v_me
      AND EXISTS (SELECT 1 FROM candidates cd WHERE cd.uploaded_by = rc.user_id AND cd.is_r12)
    ORDER BY rc.r12_archives DESC
    LIMIT 3
  ),
  calib_pick AS (
    SELECT cb.uid, qq.tier, qq.sample_rate, true AS r12_only
    FROM calibrating cb
    JOIN private.contributor_review_quality() qq ON qq.user_id = cb.uid
    ORDER BY random()
    LIMIT 1
  ),
  coverage_pick AS (
    SELECT c.uid, qq.tier, qq.sample_rate, false AS r12_only
    FROM coverage c
    JOIN private.contributor_review_quality() qq ON qq.user_id = c.uid
    WHERE EXISTS (SELECT 1 FROM candidates cd WHERE cd.uploaded_by = c.uid)
      AND NOT EXISTS (SELECT 1 FROM calib_pick)
    ORDER BY c.reviewed::NUMERIC / GREATEST(c.total * qq.sample_rate, 1) ASC, random()
    LIMIT 1
  ),
  picked AS (
    SELECT * FROM calib_pick
    UNION ALL
    SELECT * FROM coverage_pick
  )
  SELECT 'sample'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, pk.tier, pk.sample_rate,
         CASE WHEN pk.tier IN ('new', 'at_risk') THEN 3 ELSE 2 END,
         NULL::JSONB
  FROM picked pk
  JOIN candidates cd ON cd.uploaded_by = pk.uid AND (cd.is_r12 OR NOT pk.r12_only)
  JOIN public.corpus_uploads u ON u.id = cd.id
  ORDER BY cd.is_r12 DESC, random()
  LIMIT 1;
END;
$$;
REVOKE ALL ON FUNCTION public.next_review_task() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_review_task() TO authenticated;

-- The plan for admins, without names: one row per contributor in priority order,
-- plus whether the caller may review them (nobody reviews their own uploads).
CREATE OR REPLACE FUNCTION public.review_priority_plan()
RETURNS TABLE (
  rank INTEGER,
  phase TEXT,
  archives INTEGER,
  r12_archives INTEGER,
  share_of_r12 NUMERIC,
  reviewed INTEGER,
  in_progress INTEGER,
  needed INTEGER,
  tier TEXT,
  is_me BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_me UUID := (select auth.uid());
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH rc AS (SELECT * FROM private.review_calibration()),
  total AS (SELECT GREATEST(sum(rc.r12_archives), 1)::NUMERIC AS n FROM rc)
  SELECT (row_number() OVER (ORDER BY (rc.reviewed + rc.in_progress < 10) DESC, rc.r12_archives DESC, rc.archives DESC))::INTEGER,
         CASE WHEN rc.reviewed >= 10 THEN 'calibrated'
              WHEN rc.needed = 0 THEN 'in_review'
              WHEN rc.r12_archives = 0 THEN 'no_r12'
              ELSE 'calibrate' END,
         rc.archives, rc.r12_archives,
         round(rc.r12_archives / t.n, 4),
         rc.reviewed, rc.in_progress, rc.needed,
         COALESCE(q.tier, 'new'),
         rc.user_id = v_me
  FROM rc
  CROSS JOIN total t
  LEFT JOIN private.contributor_review_quality() q ON q.user_id = rc.user_id
  ORDER BY 1;
END;
$$;
REVOKE ALL ON FUNCTION public.review_priority_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_priority_plan() TO authenticated;

-- =============================================================================
-- 55. Weekly review report: Sunday push to admins
-- =============================================================================
-- Weekly review report: every Sunday morning (09:13 Asia/Dhaka) admins get a push
-- notification with the week's review progress: cases reviewed (and the week before),
-- contributor tiers set and the share of R12 data they cover, reviews still needed
-- before every tier is set, coding tasks reviewed and waiting, and open disputes.
-- No contributor is named. Sent by prompt-push ?action=review_report.

CREATE TABLE IF NOT EXISTS public.review_report_state (
  id TEXT PRIMARY KEY DEFAULT 'primary' CHECK (id = 'primary'),
  last_sent_at TIMESTAMPTZ,
  last_result JSONB
);
INSERT INTO public.review_report_state (id) VALUES ('primary') ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.review_report_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.review_report_state FROM PUBLIC, anon, authenticated;

-- The week's numbers. Counts only, no names or ids.
CREATE OR REPLACE FUNCTION public.get_review_weekly_report()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH rc AS (
    SELECT * FROM private.review_calibration() WHERE r12_archives > 0
  ),
  earlier AS (
    SELECT q.author_id, count(*) AS n
    FROM public.case_quality q
    WHERE q.final_verdict IS NOT NULL AND q.updated_at < now() - interval '7 days'
    GROUP BY q.author_id
  ),
  total AS (SELECT GREATEST(sum(r12_archives), 1)::NUMERIC AS n FROM rc)
  SELECT jsonb_build_object(
    'reviews_week', (SELECT count(*) FROM public.case_reviews WHERE created_at >= now() - interval '7 days'),
    'reviews_prev_week', (SELECT count(*) FROM public.case_reviews
                          WHERE created_at >= now() - interval '14 days' AND created_at < now() - interval '7 days'),
    'reviewers_week', (SELECT count(DISTINCT reviewer_id) FROM public.case_reviews WHERE created_at >= now() - interval '7 days'),
    'contributors', (SELECT count(*) FROM rc),
    'calibrated', (SELECT count(*) FROM rc WHERE rc.reviewed >= 10),
    'newly_calibrated', (SELECT count(*) FROM rc LEFT JOIN earlier e ON e.author_id = rc.user_id
                         WHERE rc.reviewed >= 10 AND COALESCE(e.n, 0) < 10),
    'calibrated_share', (SELECT round(COALESCE(sum(rc.r12_archives) FILTER (WHERE rc.reviewed >= 10), 0) / t.n, 4) FROM rc, total t GROUP BY t.n),
    'reviews_needed', (SELECT COALESCE(sum(GREATEST(10 - rc.reviewed, 0)), 0) FROM rc),
    'tasks_reviewed_week', (SELECT count(*) FROM public.coding_tasks WHERE reviewed_at >= now() - interval '7 days'),
    'tasks_waiting', (SELECT count(*) FROM public.coding_tasks WHERE status = 'accepted' AND review_status = 'unreviewed'),
    'disputes_open', (SELECT count(*) FROM public.case_quality WHERE status = 'disputed')
  );
$$;
REVOKE ALL ON FUNCTION public.get_review_weekly_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_review_weekly_report() TO service_role;

-- One report per run: a retried or doubled cron call within 12 hours sends nothing.
CREATE OR REPLACE FUNCTION public.claim_review_weekly_report()
RETURNS BOOLEAN
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH c AS (
    UPDATE public.review_report_state
    SET last_sent_at = now()
    WHERE id = 'primary' AND (last_sent_at IS NULL OR last_sent_at < now() - interval '12 hours')
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM c);
$$;
REVOKE ALL ON FUNCTION public.claim_review_weekly_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_review_weekly_report() TO service_role;

-- Schedules (or reschedules) the weekly report for this environment, e.g.
--   SELECT public.schedule_review_weekly_report('https://<ref>.supabase.co/functions/v1/prompt-push');
-- Sunday 03:13 UTC = 09:13 in Dhaka, the start of the working week.
CREATE OR REPLACE FUNCTION public.schedule_review_weekly_report(p_function_url TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job BIGINT;
BEGIN
  IF p_function_url IS NULL OR p_function_url !~ '^https://[A-Za-z0-9.-]+/functions/v1/prompt-push$' THEN
    RAISE EXCEPTION 'invalid_function_url' USING ERRCODE = '22023';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'review-weekly-report';
  SELECT cron.schedule(
    'review-weekly-report',
    '13 3 * * 0',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
        ),
        body := '{"action":"review_report"}'::jsonb,
        timeout_milliseconds := 25000
      );$job$,
      p_function_url || '?action=review_report'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_review_weekly_report(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_review_weekly_report(TEXT) TO service_role;

-- =============================================================================
-- 56. Upload diagnostics: auto-resolve rule rejections after a later upload
-- =============================================================================
-- Upload diagnostics: keep the open list for real problems.
-- Most open rows were upload-rule rejections: the gate refused a ZIP, the contributor saw
-- the reason, fixed it and uploaded successfully. Those are now resolved automatically
-- as soon as the same contributor gets an upload in. Rule rejections from someone who
-- never gets an upload in stay open (they are stuck), and system errors (storage,
-- commit, network, unexpected server errors) are never auto-resolved.

-- 'content' = the upload rules refused the ZIP (new rows carry diagnostics.kind);
-- older rows are judged by where they came from.
CREATE OR REPLACE FUNCTION private.is_content_diagnostic(
  p_source TEXT,
  p_stage TEXT,
  p_error_code TEXT,
  p_diagnostics JSONB
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_diagnostics->>'kind' IN ('content', 'system') THEN p_diagnostics->>'kind' = 'content'
    WHEN p_error_code IN ('invalid_archive', 'intake_error') THEN true
    WHEN p_source = 'cli' AND jsonb_typeof(p_diagnostics->'defects') = 'array'
      AND jsonb_array_length(p_diagnostics->'defects') > 0 THEN true
    WHEN p_source = 'web' AND p_stage = 'preflight'
      AND COALESCE(p_error_code, '') NOT IN ('network_timeout', 'session_expired') THEN true
    ELSE false
  END;
$$;
REVOKE ALL ON FUNCTION private.is_content_diagnostic(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- After uploads are inserted: resolve that contributor's earlier open rule rejections.
-- Never blocks an upload: any error here is swallowed.
CREATE OR REPLACE FUNCTION private.autoresolve_content_diagnostics()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  BEGIN
    UPDATE public.upload_diagnostics d
    SET status = 'resolved',
        resolved_at = now(),
        resolution_note = 'Auto-resolved: the upload rules refused this ZIP and showed the contributor why; they uploaded successfully afterwards.',
        updated_at = now()
    FROM (
      SELECT n.uploaded_by, max(n.created_at) AS at
      FROM new_rows n
      WHERE n.uploaded_by IS NOT NULL
      GROUP BY n.uploaded_by
    ) u
    WHERE d.user_id = u.uploaded_by
      AND d.status = 'open'
      AND d.last_seen_at <= u.at
      AND private.is_content_diagnostic(d.source, d.stage, d.error_code, d.diagnostics);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.autoresolve_content_diagnostics() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_corpus_uploads_autoresolve_diagnostics ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_autoresolve_diagnostics
  AFTER INSERT ON public.corpus_uploads
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION private.autoresolve_content_diagnostics();

-- =============================================================================
-- 57. Upload path speed: cached coverage snapshot, cheap and throttled audit
-- =============================================================================
-- Upload path speed: keep the database free for sign-in and uploads.
-- Every upload ran the storage and index audit (up to 8 s: it unpacked the stored
-- case-hash array of every upload row) and read the coverage snapshot up to three
-- times (about 4 s each, recomputed from the frozen V21 index every time). With
-- two shared CPU cores, a contributor sending many ZIPs at once kept the database
-- busy and others' sign-ins and uploads ran into timeouts; an audit that timed out
-- also left index_status stuck at 'stale', which refused API uploads for hours.


-- 1. Which uploads carry case hashes, kept in a small side table by a trigger, so the
-- audit reads no array and no corpus_uploads row is rewritten (a rewrite would lock the
-- table and send every row change to every open browser through Realtime).
CREATE TABLE IF NOT EXISTS private.corpus_uploads_with_hashes (
  upload_id UUID PRIMARY KEY
);
REVOKE ALL ON TABLE private.corpus_uploads_with_hashes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.track_corpus_upload_hashes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF COALESCE(cardinality(NEW.v21_case_raw_hashes), 0) > 0 THEN
    INSERT INTO private.corpus_uploads_with_hashes (upload_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  ELSIF TG_OP = 'UPDATE' THEN
    DELETE FROM private.corpus_uploads_with_hashes WHERE upload_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.track_corpus_upload_hashes() FROM PUBLIC, anon, authenticated;

INSERT INTO private.corpus_uploads_with_hashes (upload_id)
SELECT u.id FROM public.corpus_uploads u
WHERE COALESCE(cardinality(u.v21_case_raw_hashes), 0) > 0
ON CONFLICT DO NOTHING;
ANALYZE private.corpus_uploads_with_hashes;

-- The audit reads the stored flag.
CREATE OR REPLACE FUNCTION public.run_corpus_storage_and_index_audit()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
  v_storage_audit JSONB;
  v_missing_from_storage JSONB;
  v_orphaned_storage JSONB;
  v_storage_count INT := 0;
  v_total_uploads BIGINT := 0;
  v_published_uploads BIGINT := 0;
  v_failed_uploads BIGINT := 0;
  v_missing_seq_uploads BIGINT := 0;
  v_indexed_batches BIGINT := 0;
  v_unindexed_batches TEXT[] := ARRAY[]::TEXT[];
  v_removed_batches TEXT[] := ARRAY[]::TEXT[];
  v_has_drift BOOLEAN := false;
BEGIN
  -- A clean audit less than two minutes old stands: a bulk upload no longer scans
  -- storage and the index once per ZIP. Drift is always re-checked.
  IF EXISTS (
    SELECT 1 FROM public.corpus_reconciliation_state s
    WHERE s.id = 'primary'
      AND s.index_status = 'ready'
      AND (s.audit_summary->>'audited_at')::TIMESTAMPTZ > now() - interval '2 minutes'
  ) THEN
    RETURN jsonb_build_object('ok', true, 'has_drift', false, 'recent', true);
  END IF;

  v_storage_audit := public.get_corpus_storage_audit();
  v_storage_count := COALESCE((v_storage_audit->>'storage_objects_count')::INT, 0);
  v_total_uploads := COALESCE((v_storage_audit->>'db_total_uploads')::BIGINT, 0);
  v_published_uploads := COALESCE((v_storage_audit->>'db_published_uploads')::BIGINT, 0);
  v_failed_uploads := COALESCE((v_storage_audit->>'db_failed_uploads')::BIGINT, 0);
  v_missing_seq_uploads := COALESCE((v_storage_audit->>'db_missing_seq_uploads')::BIGINT, 0);
  v_indexed_batches := COALESCE((v_storage_audit->>'indexed_archives_count')::BIGINT, 0);
  v_missing_from_storage := COALESCE(v_storage_audit->'missing_from_storage', '[]'::jsonb);
  v_orphaned_storage := COALESCE(v_storage_audit->'orphaned_storage_objects', '[]'::jsonb);

  -- Intake duplicate checks read corpus_case_hashes, which every commit
  -- writes. corpus_index_batches is the legacy V21 index: it has taken no new
  -- archive since 2026-12-10, so an upload missing from it is expected and
  -- must not hold index_status at 'stale'. An upload is unindexed when it has
  -- case hashes that corpus_case_hashes does not hold.
  SELECT COALESCE(ARRAY(
    SELECT u.batch_id::TEXT
    FROM private.corpus_uploads_with_hashes f
    JOIN public.corpus_uploads u ON u.id = f.upload_id
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND NOT EXISTS (SELECT 1 FROM public.corpus_case_hashes h WHERE h.upload_id = u.id)
    ORDER BY u.created_at ASC, u.id
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_unindexed_batches;

  SELECT COALESCE(ARRAY(
    SELECT b.batch_id
    FROM public.corpus_index_batches b
    WHERE b.indexed_active = true
      AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u
                      WHERE u.is_trashed = false AND u.status <> 'failed'
                        AND u.corpus_seq = b.published_corpus_seq)
      AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u
                      WHERE b.published_corpus_seq IS NULL
                        AND u.is_trashed = false AND u.status <> 'failed'
                        AND u.batch_id::TEXT = b.batch_id)
    ORDER BY b.batch_id
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_removed_batches;

  v_has_drift := (
    jsonb_array_length(v_missing_from_storage) > 0
    OR COALESCE(array_length(v_unindexed_batches, 1), 0) > 0
    OR COALESCE(array_length(v_removed_batches, 1), 0) > 0
    OR v_missing_seq_uploads > 0
  );

  UPDATE public.corpus_reconciliation_state
  SET
    storage_objects_count = v_storage_count,
    indexed_archives_count = v_indexed_batches,
    missing_archives = v_missing_from_storage,
    index_status = CASE
      WHEN jsonb_array_length(v_missing_from_storage) > 0 THEN 'partial'
      WHEN v_has_drift THEN 'stale'
      ELSE 'ready'
    END,
    unindexed_archives = CASE WHEN v_has_drift THEN to_jsonb(v_unindexed_batches) ELSE '[]'::jsonb END,
    removed_archives = CASE WHEN v_has_drift THEN to_jsonb(v_removed_batches) ELSE '[]'::jsonb END,
    audit_summary = jsonb_build_object(
      'audited_at', now(),
      'storage_objects_count', v_storage_count,
      'db_total_uploads', v_total_uploads,
      'db_published_uploads', v_published_uploads,
      'db_failed_uploads', v_failed_uploads,
      'db_missing_seq_uploads', v_missing_seq_uploads,
      'indexed_archives_count', v_indexed_batches,
      'missing_from_storage_count', jsonb_array_length(v_missing_from_storage),
      'orphaned_storage_objects_count', jsonb_array_length(v_orphaned_storage),
      'orphaned_storage_objects', (
        SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
        FROM (SELECT elem FROM jsonb_array_elements(v_orphaned_storage) AS elem LIMIT 100) sub
      )
    )
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'has_drift', v_has_drift,
    'storage_objects_count', v_storage_count,
    'db_published_uploads', v_published_uploads,
    'indexed_archives_count', v_indexed_batches
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.run_corpus_storage_and_index_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_corpus_storage_and_index_audit() TO service_role;

-- 2. Coverage snapshot: computed once and kept until the index or the targets change.
CREATE TABLE IF NOT EXISTS private.corpus_coverage_snapshot_cache (
  cache_key TEXT PRIMARY KEY,
  snapshot JSONB NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE private.corpus_coverage_snapshot_cache FROM PUBLIC, anon, authenticated;

DO $do$
BEGIN
  IF to_regprocedure('private.compute_corpus_coverage_snapshot(integer,text,text)') IS NULL THEN
    ALTER FUNCTION public.get_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) RENAME TO compute_corpus_coverage_snapshot;
    ALTER FUNCTION public.compute_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) SET SCHEMA private;
  END IF;
END;
$do$;
REVOKE ALL ON FUNCTION private.compute_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_corpus_coverage_snapshot(
  p_limit INTEGER DEFAULT 12,
  p_after_family TEXT DEFAULT '',
  p_after_domain TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key TEXT := concat_ws('|', LEAST(GREATEST(COALESCE(p_limit, 12), 1), 200), COALESCE(p_after_family, ''), COALESCE(p_after_domain, ''));
  v_snapshot JSONB;
BEGIN
  SELECT c.snapshot INTO v_snapshot
  FROM private.corpus_coverage_snapshot_cache c
  WHERE c.cache_key = v_key AND c.computed_at > now() - interval '6 hours';
  IF v_snapshot IS NOT NULL THEN
    RETURN v_snapshot;
  END IF;

  v_snapshot := private.compute_corpus_coverage_snapshot(p_limit, p_after_family, p_after_domain);
  INSERT INTO private.corpus_coverage_snapshot_cache AS c (cache_key, snapshot, computed_at)
  VALUES (v_key, v_snapshot, now())
  ON CONFLICT (cache_key) DO UPDATE SET snapshot = EXCLUDED.snapshot, computed_at = EXCLUDED.computed_at;
  RETURN v_snapshot;
END;
$$;
REVOKE ALL ON FUNCTION public.get_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION private.clear_corpus_coverage_snapshot_cache()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM private.corpus_coverage_snapshot_cache;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.clear_corpus_coverage_snapshot_cache() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_coverage_cache_cases ON public.corpus_index_cases;
CREATE TRIGGER trg_coverage_cache_cases
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.corpus_index_cases
  FOR EACH STATEMENT EXECUTE FUNCTION private.clear_corpus_coverage_snapshot_cache();
DROP TRIGGER IF EXISTS trg_coverage_cache_batches ON public.corpus_index_batches;
CREATE TRIGGER trg_coverage_cache_batches
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.corpus_index_batches
  FOR EACH STATEMENT EXECUTE FUNCTION private.clear_corpus_coverage_snapshot_cache();
DROP TRIGGER IF EXISTS trg_coverage_cache_targets ON public.corpus_coverage_targets;
CREATE TRIGGER trg_coverage_cache_targets
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.corpus_coverage_targets
  FOR EACH STATEMENT EXECUTE FUNCTION private.clear_corpus_coverage_snapshot_cache();

-- 3. Keep the side table current. Last, so the lock it takes on corpus_uploads is
-- held only until this migration commits.
DROP TRIGGER IF EXISTS trg_corpus_uploads_track_hashes ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_track_hashes
  AFTER INSERT OR UPDATE OF v21_case_raw_hashes ON public.corpus_uploads
  FOR EACH ROW EXECUTE FUNCTION private.track_corpus_upload_hashes();

-- =============================================================================
-- 58. Bulk downloads: admins and the CEO are not counted
-- =============================================================================
-- Bulk downloads: admins (and the CEO) may download as many archives at once as they
-- need. The hourly watchdog no longer counts their downloads toward the bulk_downloads
-- alert; every download is still logged in archive_access_log, and any other account
-- downloading 200 or more archives in an hour still raises it.
CREATE OR REPLACE FUNCTION public.get_ops_health_report()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
  v_checks JSONB := '[]'::JSONB;
  v_n BIGINT;
  v_detail JSONB;
  v_db_bytes BIGINT;
  v_storage_bytes BIGINT;
  v_audit JSONB;
  v_index_status TEXT;
BEGIN
  -- 1. pg_cron runs that failed.
  SELECT count(*), COALESCE(jsonb_object_agg(jobname, n), '{}'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT j.jobname, count(*) AS n
    FROM cron.job_run_details d
    JOIN cron.job j ON j.jobid = d.jobid
    WHERE d.start_time > now() - interval '2 hours'
      AND d.status = 'failed'
    GROUP BY j.jobname
  ) f;
  v_checks := v_checks || jsonb_build_object('id', 'cron_failed',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 2. Active jobs that ran before but not in the last two hours (every job runs
  --    hourly or faster). A job with no run history yet is new, not silent.
  SELECT count(*), COALESCE(jsonb_agg(jobname ORDER BY jobname), '[]'::JSONB)
  INTO v_n, v_detail
  FROM cron.job j
  WHERE j.active
    AND EXISTS (SELECT 1 FROM cron.job_run_details d WHERE d.jobid = j.jobid)
    AND NOT EXISTS (
      SELECT 1 FROM cron.job_run_details d
      WHERE d.jobid = j.jobid AND d.start_time > now() - interval '2 hours'
    );
  v_checks := v_checks || jsonb_build_object('id', 'cron_silent',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 3. Edge calls made by cron that failed or reported failures in their body.
  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object(
           'status', r.status_code, 'error', left(COALESCE(r.error_msg, r.content), 160)) ORDER BY r.id DESC)
           FILTER (WHERE r.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT x.*, row_number() OVER (ORDER BY x.id DESC) AS rn
    FROM net._http_response x
    WHERE x.created > now() - interval '2 hours'
      AND (x.timed_out IS TRUE
        OR x.error_msg IS NOT NULL
        OR x.status_code IS NULL
        OR x.status_code NOT BETWEEN 200 AND 299
        OR x.content ~ '"(failed|needs_attention)":\s*[1-9]')
  ) r;
  v_checks := v_checks || jsonb_build_object('id', 'job_http_errors',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 4 and 5. Archives missing from storage, and the intake index status.
  PERFORM public.run_corpus_storage_and_index_audit();
  v_audit := public.get_corpus_storage_audit();
  v_n := jsonb_array_length(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB));
  v_checks := v_checks || jsonb_build_object('id', 'archives_missing',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n,
      'sample', (SELECT COALESCE(jsonb_agg(e), '[]'::JSONB) FROM (
        SELECT e FROM jsonb_array_elements(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB)) e LIMIT 5) s)));
  SELECT s.index_status INTO v_index_status FROM public.corpus_reconciliation_state s WHERE s.id = 'primary';
  v_checks := v_checks || jsonb_build_object('id', 'index_status',
    'status', CASE WHEN COALESCE(v_index_status, 'ready') = 'ready' THEN 'ok' ELSE 'warn' END,
    'detail', jsonb_build_object('index_status', v_index_status));

  -- 6. Database size against the 500 MB plan limit.
  v_db_bytes := pg_database_size(current_database());
  v_checks := v_checks || jsonb_build_object('id', 'db_size',
    'status', CASE WHEN v_db_bytes > 450 * 1024 * 1024 THEN 'fail'
                   WHEN v_db_bytes > 380 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_db_bytes / 1048576.0)));

  -- 7. Upload failures caused by the system (not by archive content).
  SELECT count(*), COALESCE(jsonb_agg(DISTINCT d.error_code), '[]'::JSONB)
  INTO v_n, v_detail
  FROM public.upload_diagnostics d
  WHERE d.status = 'open'
    AND d.last_seen_at > now() - interval '2 hours'
    AND (d.stage IN ('db_commit', 'finalize', 'storage')
      OR d.error_code IN ('network_timeout', 'unexpected_server_error', 'storage_error'));
  v_checks := v_checks || jsonb_build_object('id', 'upload_system_errors',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'codes', v_detail));

  -- 8. Stored uploads that automatic recovery could not finish.
  SELECT count(*) INTO v_n FROM public.staged_upload_recoveries r WHERE r.status = 'needs_attention';
  v_checks := v_checks || jsonb_build_object('id', 'staged_needs_attention',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n));

  -- 9. File storage (all Supabase Storage buckets) against the 1 GB plan limit.
  --    Archives move to R2, so this should stay small; growth means the offload stalled.
  SELECT COALESCE(sum((o.metadata ->> 'size')::BIGINT), 0),
         count(*) FILTER (WHERE o.bucket_id = 'corpus-archives')
  INTO v_storage_bytes, v_n
  FROM storage.objects o;
  v_checks := v_checks || jsonb_build_object('id', 'storage_size',
    'status', CASE WHEN v_storage_bytes > 900 * 1024 * 1024 THEN 'fail'
                   WHEN v_storage_bytes > 700 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_storage_bytes / 1048576.0), 'archives_in_supabase', v_n));

  -- 10. 5xx responses recorded by the edge functions themselves (edge_errors.ts).
  --     index_incomplete is the index_status check above, so it is not counted twice.
  DELETE FROM public.edge_error_events e WHERE e.at < now() - interval '30 days';
  SELECT count(*),
         COALESCE(jsonb_agg(jsonb_build_object('fn', x.fn, 'action', x.action, 'status', x.status,
           'code', x.code, 'message', left(x.message, 160), 'at', x.at) ORDER BY x.at DESC)
           FILTER (WHERE x.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT e.*, row_number() OVER (ORDER BY e.at DESC) AS rn
    FROM public.edge_error_events e
    WHERE e.at > now() - interval '2 hours'
      AND COALESCE(e.code, '') <> 'index_incomplete'
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'edge_errors',
    'status', CASE WHEN v_n >= 5 THEN 'fail' WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 11. Bulk downloads: download links issued to one account in the last hour
  --     (archive_access_log, written by the edge functions). Admin and CEO
  --     accounts are not counted: they may download in bulk.
  DELETE FROM public.archive_access_log a WHERE a.at < now() - interval '90 days';
  SELECT COALESCE(max(x.n), 0),
         COALESCE(jsonb_agg(jsonb_build_object('actor', x.actor, 'name', x.name, 'objects', x.n, 'sources', x.sources)
           ORDER BY x.n DESC) FILTER (WHERE x.n >= 200), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT a.actor, max(COALESCE(NULLIF(p.full_name, ''), p.email, a.actor::TEXT)) AS name,
           sum(a.objects) AS n, jsonb_agg(DISTINCT a.source) AS sources
    FROM public.archive_access_log a
    LEFT JOIN public.profiles p ON p.id = a.actor
    WHERE a.at > now() - interval '1 hour'
      -- Admins (and the CEO) may download as many archives as they need at once.
      AND NOT (lower(COALESCE(p.role, '')) = 'admin' OR COALESCE(p.is_ceo, false))
    GROUP BY a.actor
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'bulk_downloads',
    'status', CASE WHEN v_n >= 1000 THEN 'fail' WHEN v_n >= 200 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('max_per_account', v_n, 'accounts', v_detail,
      'summary', CASE WHEN v_n >= 200 THEN
        (SELECT string_agg(format('%s: %s', e ->> 'name', e ->> 'objects'), ', ')
         FROM jsonb_array_elements(v_detail) e) END));

  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_ops_health_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health_report() TO service_role;

-- =============================================================================
-- 59. Server screen of website uploads; no direct corpus_uploads inserts
--     (migration 20261219040000_upload_server_screen)
-- =============================================================================
-- Server-side screening of website uploads (security audit, finding F1).
--
-- Website uploads were screened only in the browser: a signed-in account could
-- insert corpus_uploads rows directly through the REST API, and the
-- submit_corpus_uploads_batch RPC took hashes, format_version and r12_summary
-- from the client. This migration:
--   1. drops the direct-INSERT policy (the website commits through the RPC);
--   2. adds corpus_upload_screens, where corpus-upload records the server's own
--      r12.1-zip/1 screen and SHA-256 of every upload since this release
--      (finalize, plus a sweeper in the staged-upload-recovery cron).
-- Results live in their own table so corpus_uploads gets no extra writes,
-- triggers or Realtime events. A rejection is recorded and reported to admins;
-- it does not yet change the upload's status.

DROP POLICY IF EXISTS "Contributors can insert their own uploads" ON public.corpus_uploads;

CREATE TABLE IF NOT EXISTS public.corpus_upload_screens (
  upload_id UUID PRIMARY KEY REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  screened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  via TEXT NOT NULL CHECK (via IN ('finalize', 'sweep')),
  outcome TEXT NOT NULL CHECK (outcome IN ('passed', 'rejected', 'error')),
  reason TEXT,
  server_sha256 TEXT CHECK (server_sha256 IS NULL OR server_sha256 ~ '^[0-9a-f]{64}$'),
  sha256_matches BOOLEAN
);
CREATE INDEX IF NOT EXISTS idx_corpus_upload_screens_outcome
  ON public.corpus_upload_screens (outcome, screened_at DESC);

ALTER TABLE public.corpus_upload_screens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_upload_screens FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.corpus_upload_screens TO authenticated;
DROP POLICY IF EXISTS "Admins read upload screens" ON public.corpus_upload_screens;
CREATE POLICY "Admins read upload screens" ON public.corpus_upload_screens
  FOR SELECT TO authenticated
  USING ((SELECT private.is_current_user_admin()));

-- Uploads since p_since that the server has not screened yet (errors retried after an hour).
CREATE OR REPLACE FUNCTION public.list_unscreened_corpus_uploads(p_since TIMESTAMPTZ, p_limit INTEGER DEFAULT 5)
RETURNS TABLE (
  id UUID, uploaded_by UUID, storage_path TEXT, sha256 TEXT, file_size_bytes BIGINT,
  original_filename TEXT, batch_id UUID, corpus_seq INTEGER
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT u.id, u.uploaded_by, u.storage_path, u.sha256, u.file_size_bytes,
         u.original_filename, u.batch_id, u.corpus_seq
  FROM public.corpus_uploads u
  WHERE u.created_at >= p_since
    AND u.created_at < now() - interval '10 minutes'
    AND NOT u.is_trashed
    AND u.status <> 'failed'
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_upload_screens s
      WHERE s.upload_id = u.id
        AND (s.outcome <> 'error' OR s.screened_at > now() - interval '1 hour')
    )
  ORDER BY u.created_at
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 5), 1), 25);
$$;
REVOKE ALL ON FUNCTION public.list_unscreened_corpus_uploads(TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_unscreened_corpus_uploads(TIMESTAMPTZ, INTEGER) TO service_role;

-- Every 5 minutes corpus-upload screens a few unscreened uploads (action=screen_uploads).
SELECT cron.unschedule('upload-server-screen') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'upload-server-screen');
SELECT cron.schedule(
  'upload-server-screen',
  '1-59/5 * * * *',
  $job$SELECT net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/corpus-upload?action=screen_uploads',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-recovery-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'staged_recovery_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );$job$
);

-- =============================================================================
-- 60. Coverage-cache trigger passes the safeupdate guard (DELETE ... WHERE true)
--     (migration 20261219050000_coverage_cache_clear_where)
-- =============================================================================
-- Fix: CLI uploads failed with "DELETE requires a WHERE clause".
--
-- The coverage-cache trigger from upload_path_speed emptied the cache with a
-- bare DELETE. Requests through PostgREST run with Supabase's safeupdate guard,
-- which refuses DELETE and UPDATE without a WHERE clause, so every statement
-- that wrote corpus_index_cases / corpus_index_batches / corpus_coverage_targets
-- through the API (commit_screened_corpus_batch for CLI and API uploads, the
-- reconcile) failed. WHERE true keeps the same effect and passes the guard.

CREATE OR REPLACE FUNCTION private.clear_corpus_coverage_snapshot_cache()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM private.corpus_coverage_snapshot_cache WHERE true;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.clear_corpus_coverage_snapshot_cache() FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- 61. Admin approval for new sign-ups (held at the auth level until approved)
--     (migration 20261219060000_signup_approval)
-- =============================================================================
-- Admin approval for new sign-ups (security audit, finding F5).
--
-- Anyone with an email address could sign up and was a contributor at once:
-- they could read the team chat, their department's documents and the
-- feedback board, and upload. Now a self-service sign-up is held at the auth
-- level: auth.users.banned_until is set far in the future when the account is
-- created, so Supabase Auth issues it no session at all (no RLS, function,
-- storage, edge function or CLI access) until an admin approves it.
--   * public.hold_new_signup (BEFORE INSERT on auth.users) holds the account;
--     accounts created already confirmed (by an admin in the dashboard) are not held.
--   * public.record_signup_request (AFTER INSERT) adds a signup_requests row.
--   * list_signup_requests / decide_signup_request: admin list and decision
--     (approve lifts the hold and confirms the email; reject keeps the hold).
--   * claim_signup_notices + cron signup-approval-notice: prompt-push tells
--     admin devices about new requests every 5 minutes.
-- Existing accounts are not touched.

CREATE TABLE IF NOT EXISTS public.signup_requests (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  full_name TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by UUID,
  decided_at TIMESTAMPTZ,
  notified_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_signup_requests_status ON public.signup_requests (status, requested_at DESC);
ALTER TABLE public.signup_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.signup_requests FROM PUBLIC, anon, authenticated;

-- A far-future date, not the infinity value: Supabase Auth parses banned_until as a time.
CREATE OR REPLACE FUNCTION public.hold_new_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NULL
     AND NOT COALESCE(NEW.is_anonymous, false)
     AND NOT COALESCE(NEW.is_sso_user, false) THEN
    NEW.banned_until := TIMESTAMPTZ '2999-01-01 00:00:00+00';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.hold_new_signup() FROM PUBLIC, anon, authenticated;

-- Never blocks a sign-up: any error here is swallowed.
CREATE OR REPLACE FUNCTION public.record_signup_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.banned_until IS NOT NULL AND NEW.banned_until > now() THEN
    BEGIN
      INSERT INTO public.signup_requests (user_id, email, full_name)
      VALUES (NEW.id, NEW.email, NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''))
      ON CONFLICT (user_id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.record_signup_request() FROM PUBLIC, anon, authenticated;

-- A held sign-up gets its profile only when an admin approves it, so pending
-- accounts appear in no member list, directory or leaderboard.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.banned_until IS NOT NULL AND NEW.banned_until > now() THEN
    RETURN NEW;
  END IF;
  PERFORM private.create_contributor_profile(NEW.id, NEW.email, NEW.raw_user_meta_data);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.create_contributor_profile(p_id UUID, p_email TEXT, p_meta JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url, role, department, position_title, is_ceo)
  VALUES (
    p_id,
    p_email,
    COALESCE(NULLIF(trim(p_meta->>'full_name'), ''), split_part(p_email, '@', 1)),
    NULLIF(trim(p_meta->>'avatar_url'), ''),
    'contributor',
    'operations',
    'Contributor',
    false
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    avatar_url = COALESCE(NULLIF(trim(public.profiles.avatar_url), ''), NULLIF(trim(EXCLUDED.avatar_url), '')),
    role = public.profiles.role,
    department = public.profiles.department,
    position_title = public.profiles.position_title,
    is_ceo = public.profiles.is_ceo,
    updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION private.create_contributor_profile(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_hold_signup ON auth.users;
CREATE TRIGGER on_auth_user_hold_signup
  BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.hold_new_signup();
DROP TRIGGER IF EXISTS on_auth_user_signup_request ON auth.users;
CREATE TRIGGER on_auth_user_signup_request
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.record_signup_request();

-- Admin list: pending first, then the last 30 days of decisions.
CREATE OR REPLACE FUNCTION public.list_signup_requests()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'user_id', r.user_id,
      'email', r.email,
      'full_name', r.full_name,
      'requested_at', r.requested_at,
      'status', r.status,
      'decided_at', r.decided_at,
      'email_confirmed', u.email_confirmed_at IS NOT NULL
    ) ORDER BY (r.status = 'pending') DESC, r.requested_at DESC)
    FROM public.signup_requests r
    LEFT JOIN auth.users u ON u.id = r.user_id
    WHERE r.status = 'pending' OR r.decided_at > now() - interval '30 days'
  ), '[]'::JSONB);
END;
$$;
REVOKE ALL ON FUNCTION public.list_signup_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_signup_requests() TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_signup_request(p_user_id UUID, p_decision TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status TEXT;
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Decision must be approve or reject' USING ERRCODE = '22023';
  END IF;
  SELECT r.status INTO v_status FROM public.signup_requests r WHERE r.user_id = p_user_id FOR UPDATE;
  IF v_status IS NULL THEN
    RAISE EXCEPTION 'No sign-up request for this account' USING ERRCODE = 'P0002';
  END IF;

  IF p_decision = 'approve' THEN
    UPDATE auth.users u
    SET banned_until = NULL,
        email_confirmed_at = COALESCE(u.email_confirmed_at, now()),
        updated_at = now()
    WHERE u.id = p_user_id;
    PERFORM private.create_contributor_profile(u.id, u.email, u.raw_user_meta_data)
    FROM auth.users u WHERE u.id = p_user_id;
  ELSE
    UPDATE auth.users u
    SET banned_until = TIMESTAMPTZ '2999-01-01 00:00:00+00', updated_at = now()
    WHERE u.id = p_user_id;
  END IF;

  UPDATE public.signup_requests r
  SET status = CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END,
      decided_by = auth.uid(),
      decided_at = now()
  WHERE r.user_id = p_user_id;
  RETURN jsonb_build_object('user_id', p_user_id, 'status', CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END);
END;
$$;
REVOKE ALL ON FUNCTION public.decide_signup_request(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_signup_request(UUID, TEXT) TO authenticated;

-- prompt-push: pending requests not yet announced (marks them announced).
CREATE OR REPLACE FUNCTION public.claim_signup_notices()
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH claimed AS (
    UPDATE public.signup_requests r
    SET notified_at = now()
    WHERE r.status = 'pending' AND r.notified_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::INTEGER FROM claimed;
$$;
REVOKE ALL ON FUNCTION public.claim_signup_notices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_signup_notices() TO service_role;

SELECT cron.unschedule('signup-approval-notice') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'signup-approval-notice');
SELECT cron.schedule(
  'signup-approval-notice',
  '2-59/5 * * * *',
  $job$SELECT net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/prompt-push?action=signup_notice',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
    ),
    body := '{"action":"signup_notice"}'::jsonb,
    timeout_milliseconds := 25000
  );$job$
);

-- =============================================================================
-- 62. Ops watchdog: daily and weekly cron jobs get an eight-day silence window
--     (migration 20261220010000_ops_health_weekly_jobs)
-- =============================================================================
-- Ops watchdog: the weekly review report (cron review-weekly-report, Sundays 03:13 UTC)
-- was reported as "silent" two hours after every successful run, because the check
-- assumed every job runs hourly. Jobs pinned to an hour of the day now get an eight-day
-- window; hourly and faster jobs keep the two-hour window.
CREATE OR REPLACE FUNCTION public.get_ops_health_report()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
  v_checks JSONB := '[]'::JSONB;
  v_n BIGINT;
  v_detail JSONB;
  v_db_bytes BIGINT;
  v_storage_bytes BIGINT;
  v_audit JSONB;
  v_index_status TEXT;
BEGIN
  -- 1. pg_cron runs that failed.
  SELECT count(*), COALESCE(jsonb_object_agg(jobname, n), '{}'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT j.jobname, count(*) AS n
    FROM cron.job_run_details d
    JOIN cron.job j ON j.jobid = d.jobid
    WHERE d.start_time > now() - interval '2 hours'
      AND d.status = 'failed'
    GROUP BY j.jobname
  ) f;
  v_checks := v_checks || jsonb_build_object('id', 'cron_failed',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 2. Active jobs that ran before but not recently. A job that runs every hour or
  --    faster (hour field * or */N) must have run in the last two hours; a job pinned
  --    to an hour (daily or weekly, such as review-weekly-report) in the last eight
  --    days. A job with no run history yet is new, not silent.
  SELECT count(*), COALESCE(jsonb_agg(jobname ORDER BY jobname), '[]'::JSONB)
  INTO v_n, v_detail
  FROM cron.job j
  WHERE j.active
    AND EXISTS (SELECT 1 FROM cron.job_run_details d WHERE d.jobid = j.jobid)
    AND NOT EXISTS (
      SELECT 1 FROM cron.job_run_details d
      WHERE d.jobid = j.jobid
        AND d.start_time > now() - CASE
          WHEN split_part(trim(j.schedule), ' ', 2) ~ '^\*(/[0-9]+)?$' THEN interval '2 hours'
          ELSE interval '8 days'
        END
    );
  v_checks := v_checks || jsonb_build_object('id', 'cron_silent',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 3. Edge calls made by cron that failed or reported failures in their body.
  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object(
           'status', r.status_code, 'error', left(COALESCE(r.error_msg, r.content), 160)) ORDER BY r.id DESC)
           FILTER (WHERE r.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT x.*, row_number() OVER (ORDER BY x.id DESC) AS rn
    FROM net._http_response x
    WHERE x.created > now() - interval '2 hours'
      AND (x.timed_out IS TRUE
        OR x.error_msg IS NOT NULL
        OR x.status_code IS NULL
        OR x.status_code NOT BETWEEN 200 AND 299
        OR x.content ~ '"(failed|needs_attention)":\s*[1-9]')
  ) r;
  v_checks := v_checks || jsonb_build_object('id', 'job_http_errors',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 4 and 5. Archives missing from storage, and the intake index status.
  PERFORM public.run_corpus_storage_and_index_audit();
  v_audit := public.get_corpus_storage_audit();
  v_n := jsonb_array_length(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB));
  v_checks := v_checks || jsonb_build_object('id', 'archives_missing',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n,
      'sample', (SELECT COALESCE(jsonb_agg(e), '[]'::JSONB) FROM (
        SELECT e FROM jsonb_array_elements(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB)) e LIMIT 5) s)));
  SELECT s.index_status INTO v_index_status FROM public.corpus_reconciliation_state s WHERE s.id = 'primary';
  v_checks := v_checks || jsonb_build_object('id', 'index_status',
    'status', CASE WHEN COALESCE(v_index_status, 'ready') = 'ready' THEN 'ok' ELSE 'warn' END,
    'detail', jsonb_build_object('index_status', v_index_status));

  -- 6. Database size against the 500 MB plan limit.
  v_db_bytes := pg_database_size(current_database());
  v_checks := v_checks || jsonb_build_object('id', 'db_size',
    'status', CASE WHEN v_db_bytes > 450 * 1024 * 1024 THEN 'fail'
                   WHEN v_db_bytes > 380 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_db_bytes / 1048576.0)));

  -- 7. Upload failures caused by the system (not by archive content).
  SELECT count(*), COALESCE(jsonb_agg(DISTINCT d.error_code), '[]'::JSONB)
  INTO v_n, v_detail
  FROM public.upload_diagnostics d
  WHERE d.status = 'open'
    AND d.last_seen_at > now() - interval '2 hours'
    AND (d.stage IN ('db_commit', 'finalize', 'storage')
      OR d.error_code IN ('network_timeout', 'unexpected_server_error', 'storage_error'));
  v_checks := v_checks || jsonb_build_object('id', 'upload_system_errors',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'codes', v_detail));

  -- 8. Stored uploads that automatic recovery could not finish.
  SELECT count(*) INTO v_n FROM public.staged_upload_recoveries r WHERE r.status = 'needs_attention';
  v_checks := v_checks || jsonb_build_object('id', 'staged_needs_attention',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n));

  -- 9. File storage (all Supabase Storage buckets) against the 1 GB plan limit.
  --    Archives move to R2, so this should stay small; growth means the offload stalled.
  SELECT COALESCE(sum((o.metadata ->> 'size')::BIGINT), 0),
         count(*) FILTER (WHERE o.bucket_id = 'corpus-archives')
  INTO v_storage_bytes, v_n
  FROM storage.objects o;
  v_checks := v_checks || jsonb_build_object('id', 'storage_size',
    'status', CASE WHEN v_storage_bytes > 900 * 1024 * 1024 THEN 'fail'
                   WHEN v_storage_bytes > 700 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_storage_bytes / 1048576.0), 'archives_in_supabase', v_n));

  -- 10. 5xx responses recorded by the edge functions themselves (edge_errors.ts).
  --     index_incomplete is the index_status check above, so it is not counted twice.
  DELETE FROM public.edge_error_events e WHERE e.at < now() - interval '30 days';
  SELECT count(*),
         COALESCE(jsonb_agg(jsonb_build_object('fn', x.fn, 'action', x.action, 'status', x.status,
           'code', x.code, 'message', left(x.message, 160), 'at', x.at) ORDER BY x.at DESC)
           FILTER (WHERE x.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT e.*, row_number() OVER (ORDER BY e.at DESC) AS rn
    FROM public.edge_error_events e
    WHERE e.at > now() - interval '2 hours'
      AND COALESCE(e.code, '') <> 'index_incomplete'
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'edge_errors',
    'status', CASE WHEN v_n >= 5 THEN 'fail' WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 11. Bulk downloads: download links issued to one account in the last hour
  --     (archive_access_log, written by the edge functions). Admin and CEO
  --     accounts are not counted: they may download in bulk.
  DELETE FROM public.archive_access_log a WHERE a.at < now() - interval '90 days';
  SELECT COALESCE(max(x.n), 0),
         COALESCE(jsonb_agg(jsonb_build_object('actor', x.actor, 'name', x.name, 'objects', x.n, 'sources', x.sources)
           ORDER BY x.n DESC) FILTER (WHERE x.n >= 200), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT a.actor, max(COALESCE(NULLIF(p.full_name, ''), p.email, a.actor::TEXT)) AS name,
           sum(a.objects) AS n, jsonb_agg(DISTINCT a.source) AS sources
    FROM public.archive_access_log a
    LEFT JOIN public.profiles p ON p.id = a.actor
    WHERE a.at > now() - interval '1 hour'
      -- Admins (and the CEO) may download as many archives as they need at once.
      AND NOT (lower(COALESCE(p.role, '')) = 'admin' OR COALESCE(p.is_ceo, false))
    GROUP BY a.actor
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'bulk_downloads',
    'status', CASE WHEN v_n >= 1000 THEN 'fail' WHEN v_n >= 200 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('max_per_account', v_n, 'accounts', v_detail,
      'summary', CASE WHEN v_n >= 200 THEN
        (SELECT string_agg(format('%s: %s', e ->> 'name', e ->> 'objects'), ', ')
         FROM jsonb_array_elements(v_detail) e) END));

  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_ops_health_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health_report() TO service_role;

-- =============================================================================
-- 63. Upload diagnostics: auto-resolve sweep and trigger warnings
--     (migration 20261220020000_upload_diagnostics_autoresolve_sweep)
-- =============================================================================
-- Upload diagnostics: a sweep backs up the auto-resolve trigger.
--
-- On 2026-12-20, 14 open rule rejections belonged to contributors who had uploaded
-- successfully afterwards (website batches at 2026-12-19 15:28, 22:43, 2026-12-20
-- 00:37 and 05:23), so the AFTER INSERT trigger should have resolved them. Its logic
-- resolves them when replayed by hand, but the trigger swallows every error, so the
-- failure left no trace. Now:
--   1. the trigger still never fails an upload, but logs a WARNING with the error;
--   2. private.sweep_content_diagnostics() applies the same rule to every open row;
--   3. cron diagnostics-autoresolve-sweep runs it every 10 minutes, and once now.

CREATE OR REPLACE FUNCTION private.autoresolve_content_diagnostics()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  BEGIN
    UPDATE public.upload_diagnostics d
    SET status = 'resolved',
        resolved_at = now(),
        resolution_note = 'Auto-resolved: the upload rules refused this ZIP and showed the contributor why; they uploaded successfully afterwards.',
        updated_at = now()
    FROM (
      SELECT n.uploaded_by, max(n.created_at) AS at
      FROM new_rows n
      WHERE n.uploaded_by IS NOT NULL
      GROUP BY n.uploaded_by
    ) u
    WHERE d.user_id = u.uploaded_by
      AND d.status = 'open'
      AND d.last_seen_at <= u.at
      AND private.is_content_diagnostic(d.source, d.stage, d.error_code, d.diagnostics);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'autoresolve_content_diagnostics skipped: % (SQLSTATE %)', SQLERRM, SQLSTATE;
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.autoresolve_content_diagnostics() FROM PUBLIC, anon, authenticated;

-- Resolves every open rule rejection whose contributor has uploaded successfully since
-- it was last seen. Same rule as the trigger; safe to run any number of times.
CREATE OR REPLACE FUNCTION private.sweep_content_diagnostics()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.upload_diagnostics d
  SET status = 'resolved',
      resolved_at = now(),
      resolution_note = 'Auto-resolved: the upload rules refused this ZIP and showed the contributor why; they uploaded successfully afterwards.',
      updated_at = now()
  WHERE d.status = 'open'
    AND private.is_content_diagnostic(d.source, d.stage, d.error_code, d.diagnostics)
    AND EXISTS (
      SELECT 1 FROM public.corpus_uploads c
      WHERE c.uploaded_by = d.user_id AND c.created_at >= d.last_seen_at
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION private.sweep_content_diagnostics() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule('diagnostics-autoresolve-sweep') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'diagnostics-autoresolve-sweep');
SELECT cron.schedule(
  'diagnostics-autoresolve-sweep',
  '4-59/10 * * * *',
  $job$SELECT private.sweep_content_diagnostics();$job$
);

SELECT private.sweep_content_diagnostics();

-- =============================================================================
-- 64. Storage audit counts indexed archives from the case-hash index
--     (migration 20261220030000_storage_audit_case_hash_count)
-- =============================================================================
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

-- =============================================================================
-- 65. Gate flags: cases the batch gate found broken are held back from training
--     (migration 20261220040000_case_gate_flags)
-- =============================================================================
-- Gate flags: cases the batch gate found broken are held back from training as needs_fix.
--
-- The corpus notes of 20 Dec found 1,680 cases in archives 010155-011304 whose quotes are not
-- in the exhibit they cite (they quote a .pdf/.docx/.xlsx companion or the deliverable), all
-- marked "approved" by their authors. The upload gate now refuses such quotes, but the
-- archives already uploaded stay in the corpus. Each broken case gets a row here; the
-- training selection lists it with include false and reason 'needs_fix_gate' until the flag
-- is resolved (the contributor re-uploads a fixed archive, or an admin clears it). No human
-- review is written, so reviewer statistics and contributor tiers are untouched, and the
-- rest of each archive still trains.

CREATE TABLE IF NOT EXISTS private.case_gate_flags (
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL,
  rule TEXT NOT NULL CHECK (char_length(rule) BETWEEN 1 AND 64),
  verdict TEXT NOT NULL DEFAULT 'needs_fix' CHECK (verdict = 'needs_fix'),
  detail TEXT NOT NULL DEFAULT '' CHECK (char_length(detail) <= 2000),
  source TEXT NOT NULL DEFAULT 'batch_gate' CHECK (char_length(source) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolution_note TEXT,
  PRIMARY KEY (upload_id, case_id, rule)
);
CREATE INDEX IF NOT EXISTS idx_case_gate_flags_open ON private.case_gate_flags (upload_id, case_id) WHERE resolved_at IS NULL;
REVOKE ALL ON private.case_gate_flags FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.case_gate_flags TO service_role;

-- Per-archive plan for a (normalised) policy.
--   decision 'include': unreviewed cases kept with unreviewed_weight; reviewed cases follow `cases`
--   decision 'exclude': nothing from this archive (reason says why)
--   cases: [{case_id, include, weight, reason}] for every reviewed case of the archive
-- Reviewed, approved cases at or above min_overall are kept with weight final_overall / 5 even when
-- the archive's unreviewed cases are dropped (a person checked them). A case with an open gate
-- flag (private.case_gate_flags) is listed with include false and reason 'needs_fix_gate',
-- whatever its review says, until the flag is resolved.
CREATE OR REPLACE FUNCTION private.training_archive_plan(p_policy JSONB)
RETURNS TABLE (
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT,
  sha256 TEXT,
  format TEXT,
  author_id UUID,
  tier TEXT,
  case_count INTEGER,
  decision TEXT,
  reason TEXT,
  unreviewed_weight NUMERIC,
  cases JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH pol AS (SELECT private.training_policy(p_policy) AS p),
  tiers AS (SELECT q.user_id, q.tier FROM private.contributor_review_quality() q),
  flags AS (
    SELECT cq.upload_id
    FROM public.case_quality cq
    WHERE cq.final_verdict IS NOT NULL
    GROUP BY cq.upload_id
    HAVING count(*) FILTER (WHERE cq.final_verdict = 'rejected') >= 1
        OR count(*) FILTER (WHERE cq.final_verdict = 'needs_fix') >= 2
        OR count(*) FILTER (WHERE cq.final_verdict <> 'approved')::NUMERIC / count(*) >= 0.5
  ),
  gate AS (
    SELECT DISTINCT g.upload_id, g.case_id
    FROM private.case_gate_flags g
    WHERE g.resolved_at IS NULL
  ),
  reviewed_items AS (
    SELECT cq.upload_id, cq.case_id,
           CASE WHEN g.case_id IS NOT NULL THEN
             jsonb_build_object('case_id', cq.case_id, 'include', false, 'weight', 0, 'reason', 'needs_fix_gate')
           ELSE jsonb_build_object(
             'case_id', cq.case_id,
             'include', COALESCE(cq.final_verdict = 'approved' AND cq.final_overall >= (pol.p ->> 'min_overall')::NUMERIC, false),
             'weight', CASE WHEN cq.final_verdict = 'approved' AND cq.final_overall >= (pol.p ->> 'min_overall')::NUMERIC
                            THEN round(cq.final_overall / 5, 2) ELSE 0 END,
             'reason', CASE
               WHEN cq.status = 'disputed' THEN 'disputed'
               WHEN cq.final_verdict = 'rejected' THEN 'rejected'
               WHEN cq.final_verdict = 'needs_fix' THEN 'needs_fix'
               WHEN cq.final_overall < (pol.p ->> 'min_overall')::NUMERIC THEN 'below_min_overall'
               ELSE 'human_approved' END
           ) END AS item
    FROM public.case_quality cq
    CROSS JOIN pol
    LEFT JOIN gate g ON g.upload_id = cq.upload_id AND g.case_id = cq.case_id
    UNION ALL
    -- Gate-flagged cases nobody reviewed yet: listed so the export drops them.
    SELECT g.upload_id, g.case_id,
           jsonb_build_object('case_id', g.case_id, 'include', false, 'weight', 0, 'reason', 'needs_fix_gate')
    FROM gate g
    WHERE NOT EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = g.upload_id AND cq.case_id = g.case_id)
  ),
  reviewed AS (
    SELECT ri.upload_id, jsonb_agg(ri.item ORDER BY ri.case_id) AS cases
    FROM reviewed_items ri
    GROUP BY ri.upload_id
  ),
  base AS (
    SELECT u.id, u.corpus_seq, u.storage_path, u.sha256,
           CASE WHEN u.format_version = 'r12.1-zip/1' THEN 'r12' ELSE 'legacy' END AS fmt,
           u.uploaded_by, COALESCE(t.tier, 'new') AS tier,
           COALESCE((u.r12_summary ->> 'case_count')::INTEGER, cardinality(u.v21_case_raw_hashes)) AS case_count,
           (f.upload_id IS NOT NULL) AS flagged,
           r.cases
    FROM public.corpus_uploads u
    LEFT JOIN tiers t ON t.user_id = u.uploaded_by
    LEFT JOIN flags f ON f.upload_id = u.id
    LEFT JOIN reviewed r ON r.upload_id = u.id
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.status <> 'failed'
  )
  SELECT b.id, b.corpus_seq, b.storage_path, b.sha256, b.fmt, b.uploaded_by, b.tier, b.case_count,
         d.decision, d.reason,
         CASE WHEN d.decision = 'include' THEN (pol.p -> 'tier_weights' ->> b.tier)::NUMERIC ELSE 0 END,
         COALESCE(b.cases, '[]'::JSONB)
  FROM base b, pol,
  LATERAL (
    SELECT CASE
             WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'exclude'
             WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'exclude'
             WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'exclude'
             ELSE 'include' END AS decision,
           CASE
             WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'format_excluded'
             WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'flagged_archive'
             WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'tier_excluded'
             ELSE 'included' END AS reason
  ) d;
$$;
REVOKE ALL ON FUNCTION private.training_archive_plan(JSONB) FROM PUBLIC, anon, authenticated;

-- Admin view of gate flags: totals by rule and the open flags, newest first.
CREATE OR REPLACE FUNCTION public.list_case_gate_flags(p_open_only BOOLEAN DEFAULT true, p_limit INTEGER DEFAULT 200)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'open', (SELECT count(*) FROM private.case_gate_flags WHERE resolved_at IS NULL),
    'resolved', (SELECT count(*) FROM private.case_gate_flags WHERE resolved_at IS NOT NULL),
    'by_rule', (SELECT COALESCE(jsonb_object_agg(rule, n), '{}'::JSONB) FROM (
        SELECT rule, count(*) AS n FROM private.case_gate_flags WHERE resolved_at IS NULL GROUP BY rule) x),
    'flags', (SELECT COALESCE(jsonb_agg(f ORDER BY f.created_at DESC), '[]'::JSONB) FROM (
        SELECT g.upload_id, u.corpus_seq, u.uploaded_by, g.case_id, g.rule, g.verdict, g.detail, g.created_at, g.resolved_at
        FROM private.case_gate_flags g
        JOIN public.corpus_uploads u ON u.id = g.upload_id
        WHERE NOT p_open_only OR g.resolved_at IS NULL
        ORDER BY g.created_at DESC
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 1000)) f)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.list_case_gate_flags(BOOLEAN, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_case_gate_flags(BOOLEAN, INTEGER) TO authenticated;

-- 66. Case hashes for the batch gate's repeat check
--     (migration 20261220050000_case_hash_export)
-- reveals nothing of the case. Service role only (called by the edge function).
create or replace function public.export_case_hashes(p_after bigint default null, p_limit integer default 20000)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with page as (
    select hkey from public.corpus_case_hashes
    where hkey > coalesce(p_after, -9223372036854775808)
    order by hkey
    limit greatest(1, least(coalesce(p_limit, 20000), 50000))
  ), edge as (
    select max(hkey) as last_key, count(*) as n from page
  )
  select jsonb_build_object(
    'hashes', coalesce((
      select string_agg(distinct h.hash, E'\n')
      from public.corpus_case_hashes h, edge
      where h.hkey > coalesce(p_after, -9223372036854775808) and h.hkey <= edge.last_key
    ), ''),
    'next_after', (select case when n >= greatest(1, least(coalesce(p_limit, 20000), 50000)) then last_key end from edge)
  );
$$;

revoke all on function public.export_case_hashes(bigint, integer) from public, anon, authenticated;
grant execute on function public.export_case_hashes(bigint, integer) to service_role;

-- 67. Review: gate-flagged cases cannot be approved; reviewers see open flags
--     (migration 20261220060000_review_gate_flags)
create or replace function private.refuse_approving_gate_flagged()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  if new.verdict = 'approved' and exists (
    select 1 from private.case_gate_flags f
    where f.upload_id = new.upload_id and f.case_id = new.case_id and f.resolved_at is null
  ) then
    raise exception 'gate_flagged_case' using errcode = '22023',
      detail = 'The batch gate found this case broken (for example a quote that is not in its source). Mark it needs_fix.';
  end if;
  return new;
end;
$$;

drop trigger if exists case_reviews_refuse_gate_flagged on public.case_reviews;
create trigger case_reviews_refuse_gate_flagged
  before insert or update of verdict on public.case_reviews
  for each row execute function private.refuse_approving_gate_flagged();

create or replace function public.gate_flags_for_review(p_upload_id uuid)
returns table (case_id text, rule text, detail text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_current_user_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  return query
    select f.case_id, f.rule, f.detail, f.created_at
    from private.case_gate_flags f
    where f.upload_id = p_upload_id and f.resolved_at is null
    order by f.case_id, f.rule;
end;
$$;

revoke all on function public.gate_flags_for_review(uuid) from public, anon;
grant execute on function public.gate_flags_for_review(uuid) to authenticated;

-- 68. Intake repeat keys for intake_check.py (rule D1), seeded from the lead list, swept from 11415 on
--     (migration 20261220070000_intake_hashes)
create table if not exists private.case_intake_hashes (
  qa_hash text primary key check (qa_hash ~ '^[0-9a-f]{16}$'),
  upload_id uuid references public.corpus_uploads(id) on delete set null,
  source text not null default 'sweep',
  created_at timestamptz not null default now()
);
alter table private.case_intake_hashes enable row level security;

create table if not exists private.case_intake_hash_runs (
  upload_id uuid primary key references public.corpus_uploads(id) on delete cascade,
  hashed_at timestamptz not null default now(),
  keys integer not null default 0,
  error text
);
alter table private.case_intake_hash_runs enable row level security;

-- Seeded archives (to 11414) are covered by the lead's list.
create or replace function public.list_uploads_for_intake_hashes(p_limit integer default 10)
returns table (id uuid, storage_path text, corpus_seq integer, file_size_bytes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.storage_path, u.corpus_seq, u.file_size_bytes
  from public.corpus_uploads u
  where u.corpus_seq > 11414
    and u.format_version = 'r12.1-zip/1'
    and not u.is_trashed
    and u.status <> 'failed'
    and u.created_at < now() - interval '5 minutes'
    and not exists (
      select 1 from private.case_intake_hash_runs r
      where r.upload_id = u.id and (r.error is null or r.hashed_at > now() - interval '1 hour')
    )
  order by u.corpus_seq
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;
revoke all on function public.list_uploads_for_intake_hashes(integer) from public, anon, authenticated;
grant execute on function public.list_uploads_for_intake_hashes(integer) to service_role;

create or replace function public.record_intake_hashes(p_upload_id uuid, p_hashes text[], p_error text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer := 0;
begin
  if p_error is null then
    insert into private.case_intake_hashes (qa_hash, upload_id, source)
    select distinct h, p_upload_id, 'sweep' from unnest(coalesce(p_hashes, '{}'::text[])) h
    where h ~ '^[0-9a-f]{16}$'
    on conflict (qa_hash) do nothing;
    get diagnostics n = row_count;
  end if;
  insert into private.case_intake_hash_runs (upload_id, hashed_at, keys, error)
  values (p_upload_id, now(), coalesce(array_length(p_hashes, 1), 0), left(p_error, 500))
  on conflict (upload_id) do update set hashed_at = excluded.hashed_at, keys = excluded.keys, error = excluded.error;
  return n;
end;
$$;
revoke all on function public.record_intake_hashes(uuid, text[], text) from public, anon, authenticated;
grant execute on function public.record_intake_hashes(uuid, text[], text) to service_role;

-- One page of keys after p_after, in order; next_after is null on the last page.
create or replace function public.export_intake_hashes(p_after text default null, p_limit integer default 50000)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with page as (
    select qa_hash from private.case_intake_hashes
    where qa_hash > coalesce(p_after, '')
    order by qa_hash
    limit least(greatest(coalesce(p_limit, 50000), 1), 50000)
  )
  select jsonb_build_object(
    'hashes', coalesce((select string_agg(qa_hash, E'\n' order by qa_hash) from page), ''),
    'next_after', (select case when count(*) >= least(greatest(coalesce(p_limit, 50000), 1), 50000) then max(qa_hash) end from page)
  );
$$;
revoke all on function public.export_intake_hashes(text, integer) from public, anon, authenticated;
grant execute on function public.export_intake_hashes(text, integer) to service_role;

select cron.unschedule('intake-hash-sweep') where exists (select 1 from cron.job where jobname = 'intake-hash-sweep');
select cron.schedule(
  'intake-hash-sweep',
  '3-59/10 * * * *',
  $job$select net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/corpus-upload?action=intake_hash_sweep',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-recovery-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'staged_recovery_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );$job$
);

-- 69. Diagnostics: a web preflight report with a validator message is a rule rejection (kind content)
--     (migration 20261220080000_diagnostics_rule_kind)
create or replace function private.diagnostic_kind_from_message()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.source = 'web' and new.stage = 'preflight'
     and coalesce(new.diagnostics->>'kind', 'system') = 'system'
     and coalesce(new.error_message, '') !~* '^\s*could not read file'
     and coalesce(new.error_message, '') ~* '^\s*(case \S+:|library/|manifest\.json|cases\.jsonl|exhibits/|batch must|source judgement|coding drift|justified-decline|multi-turn deficit|family grouping|assistant turn ratio|final assistant replies|duplicate \(task)'
  then
    new.diagnostics := coalesce(new.diagnostics, '{}'::jsonb) || jsonb_build_object('kind', 'content');
  end if;
  return new;
end;
$$;

drop trigger if exists upload_diagnostics_rule_kind on public.upload_diagnostics;
create trigger upload_diagnostics_rule_kind
  before insert or update of diagnostics, error_message on public.upload_diagnostics
  for each row execute function private.diagnostic_kind_from_message();

-- ===== 20261221010000_notification_inbox.sql =====
-- Notification inbox: every push the server sends is also kept here, one row per account,
-- so the website can show a red unread count on the bell even when the phone or laptop
-- notification was ignored. Opening the Notifications page marks them read.
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'general',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '/',
  tag TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created
  ON public.user_notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_notifications_unread
  ON public.user_notifications (user_id) WHERE read_at IS NULL;
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_notifications_select_own ON public.user_notifications;
CREATE POLICY user_notifications_select_own ON public.user_notifications
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
REVOKE ALL ON public.user_notifications FROM anon, authenticated;
GRANT SELECT ON public.user_notifications TO authenticated;

-- Server side (prompt-push): store one notification for each account. NULL ids = every account.
-- Rows older than 90 days are trimmed on the way. With p_dedupe_hours > 0 an account that
-- already got the same tag, title and body in that window is skipped (hourly alert retries).
CREATE OR REPLACE FUNCTION public.record_user_notifications(
  p_user_ids UUID[], p_kind TEXT, p_title TEXT, p_body TEXT, p_url TEXT, p_tag TEXT,
  p_dedupe_hours INTEGER DEFAULT 0
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  inserted INTEGER;
BEGIN
  DELETE FROM public.user_notifications WHERE created_at < now() - interval '90 days';
  INSERT INTO public.user_notifications (user_id, kind, title, body, url, tag)
  SELECT p.id, coalesce(nullif(p_kind, ''), 'general'), left(p_title, 200), left(coalesce(p_body, ''), 1000),
         CASE WHEN p_url LIKE '/%' THEN p_url ELSE '/' END, p_tag
  FROM public.profiles p
  WHERE (p_user_ids IS NULL OR p.id = ANY (p_user_ids))
    AND NOT (coalesce(p_dedupe_hours, 0) > 0 AND EXISTS (
      SELECT 1 FROM public.user_notifications n
      WHERE n.user_id = p.id AND n.tag IS NOT DISTINCT FROM p_tag
        AND n.title = left(p_title, 200) AND n.body = left(coalesce(p_body, ''), 1000)
        AND n.created_at > now() - make_interval(hours => p_dedupe_hours)
    ));
  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN inserted;
END;
$$;
REVOKE ALL ON FUNCTION public.record_user_notifications(UUID[], TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_user_notifications(UUID[], TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER) TO service_role;

-- The bell: how many notifications this account has not seen yet.
CREATE OR REPLACE FUNCTION public.my_unread_notification_count()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT count(*)::INTEGER FROM public.user_notifications
  WHERE user_id = (SELECT auth.uid()) AND read_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.my_unread_notification_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_unread_notification_count() TO authenticated;

-- Opening the Notifications page: everything seen so far is read.
CREATE OR REPLACE FUNCTION public.mark_my_notifications_read()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  changed INTEGER;
BEGIN
  UPDATE public.user_notifications SET read_at = now()
  WHERE user_id = (SELECT auth.uid()) AND read_at IS NULL;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_my_notifications_read() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_my_notifications_read() TO authenticated;

-- From migration 20261222010000_screen_rules_at_upload_time.sql
-- Two false alarms on the ops watchdog (22 Dec 2026, 00:08 Dhaka):
-- 1. cron_failed: at 16:45 UTC pg_cron hit "job startup timeout" for four jobs due in the
--    same minute; every one ran fine a minute later, yet the alert stayed for two hours.
--    A startup timeout followed by a successful run of the same job no longer counts.
-- 2. upload_system_errors: the server screen judged an upload made at 17:48 UTC by the
--    text-hygiene rule that started at 18:00 UTC, because it screened at 18:01. The
--    screen now applies the rules that were in force when the upload was made, so
--    list_unscreened_corpus_uploads also returns created_at.

DROP FUNCTION IF EXISTS public.list_unscreened_corpus_uploads(TIMESTAMPTZ, INTEGER);
CREATE FUNCTION public.list_unscreened_corpus_uploads(p_since TIMESTAMPTZ, p_limit INTEGER DEFAULT 5)
RETURNS TABLE (
  id UUID, uploaded_by UUID, storage_path TEXT, sha256 TEXT, file_size_bytes BIGINT,
  original_filename TEXT, batch_id UUID, corpus_seq INTEGER, created_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT u.id, u.uploaded_by, u.storage_path, u.sha256, u.file_size_bytes,
         u.original_filename, u.batch_id, u.corpus_seq, u.created_at
  FROM public.corpus_uploads u
  WHERE u.created_at >= p_since
    AND u.created_at < now() - interval '10 minutes'
    AND NOT u.is_trashed
    AND u.status <> 'failed'
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_upload_screens s
      WHERE s.upload_id = u.id
        AND (s.outcome <> 'error' OR s.screened_at > now() - interval '1 hour')
    )
  ORDER BY u.created_at
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 5), 1), 25);
$$;
REVOKE ALL ON FUNCTION public.list_unscreened_corpus_uploads(TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_unscreened_corpus_uploads(TIMESTAMPTZ, INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.get_ops_health_report()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_checks JSONB := '[]'::JSONB;
  v_n BIGINT;
  v_detail JSONB;
  v_db_bytes BIGINT;
  v_storage_bytes BIGINT;
  v_audit JSONB;
  v_index_status TEXT;
BEGIN
  -- 1. pg_cron runs that failed (a startup timeout the job has since recovered from is not a failure).
  SELECT count(*), COALESCE(jsonb_object_agg(jobname, n), '{}'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT j.jobname, count(*) AS n
    FROM cron.job_run_details d
    JOIN cron.job j ON j.jobid = d.jobid
    WHERE d.start_time > now() - interval '2 hours'
      AND d.status = 'failed'
      -- pg_cron could not start a worker (several jobs due in the same minute). The job
      -- itself never ran; once a later run of it succeeded there is nothing to fix.
      AND NOT (
        COALESCE(d.return_message, '') ILIKE 'job startup timeout%'
        AND EXISTS (
          SELECT 1 FROM cron.job_run_details l
          WHERE l.jobid = d.jobid AND l.start_time > d.start_time AND l.status = 'succeeded'
        )
      )
    GROUP BY j.jobname
  ) f;
  v_checks := v_checks || jsonb_build_object('id', 'cron_failed',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 2. Active jobs that ran before but not recently. A job that runs every hour or
  --    faster (hour field * or */N) must have run in the last two hours; a job pinned
  --    to an hour (daily or weekly, such as review-weekly-report) in the last eight
  --    days. A job with no run history yet is new, not silent.
  SELECT count(*), COALESCE(jsonb_agg(jobname ORDER BY jobname), '[]'::JSONB)
  INTO v_n, v_detail
  FROM cron.job j
  WHERE j.active
    AND EXISTS (SELECT 1 FROM cron.job_run_details d WHERE d.jobid = j.jobid)
    AND NOT EXISTS (
      SELECT 1 FROM cron.job_run_details d
      WHERE d.jobid = j.jobid
        AND d.start_time > now() - CASE
          WHEN split_part(trim(j.schedule), ' ', 2) ~ '^\*(/[0-9]+)?$' THEN interval '2 hours'
          ELSE interval '8 days'
        END
    );
  v_checks := v_checks || jsonb_build_object('id', 'cron_silent',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 3. Edge calls made by cron that failed or reported failures in their body.
  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object(
           'status', r.status_code, 'error', left(COALESCE(r.error_msg, r.content), 160)) ORDER BY r.id DESC)
           FILTER (WHERE r.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT x.*, row_number() OVER (ORDER BY x.id DESC) AS rn
    FROM net._http_response x
    WHERE x.created > now() - interval '2 hours'
      AND (x.timed_out IS TRUE
        OR x.error_msg IS NOT NULL
        OR x.status_code IS NULL
        OR x.status_code NOT BETWEEN 200 AND 299
        OR x.content ~ '"(failed|needs_attention)":\s*[1-9]')
  ) r;
  v_checks := v_checks || jsonb_build_object('id', 'job_http_errors',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 4 and 5. Archives missing from storage, and the intake index status.
  PERFORM public.run_corpus_storage_and_index_audit();
  v_audit := public.get_corpus_storage_audit();
  v_n := jsonb_array_length(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB));
  v_checks := v_checks || jsonb_build_object('id', 'archives_missing',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n,
      'sample', (SELECT COALESCE(jsonb_agg(e), '[]'::JSONB) FROM (
        SELECT e FROM jsonb_array_elements(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB)) e LIMIT 5) s)));
  SELECT s.index_status INTO v_index_status FROM public.corpus_reconciliation_state s WHERE s.id = 'primary';
  v_checks := v_checks || jsonb_build_object('id', 'index_status',
    'status', CASE WHEN COALESCE(v_index_status, 'ready') = 'ready' THEN 'ok' ELSE 'warn' END,
    'detail', jsonb_build_object('index_status', v_index_status));

  -- 6. Database size against the 500 MB plan limit.
  v_db_bytes := pg_database_size(current_database());
  v_checks := v_checks || jsonb_build_object('id', 'db_size',
    'status', CASE WHEN v_db_bytes > 450 * 1024 * 1024 THEN 'fail'
                   WHEN v_db_bytes > 380 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_db_bytes / 1048576.0)));

  -- 7. Upload failures caused by the system (not by archive content).
  SELECT count(*), COALESCE(jsonb_agg(DISTINCT d.error_code), '[]'::JSONB)
  INTO v_n, v_detail
  FROM public.upload_diagnostics d
  WHERE d.status = 'open'
    AND d.last_seen_at > now() - interval '2 hours'
    AND (d.stage IN ('db_commit', 'finalize', 'storage')
      OR d.error_code IN ('network_timeout', 'unexpected_server_error', 'storage_error'));
  v_checks := v_checks || jsonb_build_object('id', 'upload_system_errors',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'codes', v_detail));

  -- 8. Stored uploads that automatic recovery could not finish.
  SELECT count(*) INTO v_n FROM public.staged_upload_recoveries r WHERE r.status = 'needs_attention';
  v_checks := v_checks || jsonb_build_object('id', 'staged_needs_attention',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n));

  -- 9. File storage (all Supabase Storage buckets) against the 1 GB plan limit.
  --    Archives move to R2, so this should stay small; growth means the offload stalled.
  SELECT COALESCE(sum((o.metadata ->> 'size')::BIGINT), 0),
         count(*) FILTER (WHERE o.bucket_id = 'corpus-archives')
  INTO v_storage_bytes, v_n
  FROM storage.objects o;
  v_checks := v_checks || jsonb_build_object('id', 'storage_size',
    'status', CASE WHEN v_storage_bytes > 900 * 1024 * 1024 THEN 'fail'
                   WHEN v_storage_bytes > 700 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_storage_bytes / 1048576.0), 'archives_in_supabase', v_n));

  -- 10. 5xx responses recorded by the edge functions themselves (edge_errors.ts).
  --     index_incomplete is the index_status check above, so it is not counted twice.
  DELETE FROM public.edge_error_events e WHERE e.at < now() - interval '30 days';
  SELECT count(*),
         COALESCE(jsonb_agg(jsonb_build_object('fn', x.fn, 'action', x.action, 'status', x.status,
           'code', x.code, 'message', left(x.message, 160), 'at', x.at) ORDER BY x.at DESC)
           FILTER (WHERE x.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT e.*, row_number() OVER (ORDER BY e.at DESC) AS rn
    FROM public.edge_error_events e
    WHERE e.at > now() - interval '2 hours'
      AND COALESCE(e.code, '') <> 'index_incomplete'
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'edge_errors',
    'status', CASE WHEN v_n >= 5 THEN 'fail' WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 11. Bulk downloads: download links issued to one account in the last hour
  --     (archive_access_log, written by the edge functions). Admin and CEO
  --     accounts are not counted: they may download in bulk.
  DELETE FROM public.archive_access_log a WHERE a.at < now() - interval '90 days';
  SELECT COALESCE(max(x.n), 0),
         COALESCE(jsonb_agg(jsonb_build_object('actor', x.actor, 'name', x.name, 'objects', x.n, 'sources', x.sources)
           ORDER BY x.n DESC) FILTER (WHERE x.n >= 200), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT a.actor, max(COALESCE(NULLIF(p.full_name, ''), p.email, a.actor::TEXT)) AS name,
           sum(a.objects) AS n, jsonb_agg(DISTINCT a.source) AS sources
    FROM public.archive_access_log a
    LEFT JOIN public.profiles p ON p.id = a.actor
    WHERE a.at > now() - interval '1 hour'
      -- Admins (and the CEO) may download as many archives as they need at once.
      AND NOT (lower(COALESCE(p.role, '')) = 'admin' OR COALESCE(p.is_ceo, false))
    GROUP BY a.actor
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'bulk_downloads',
    'status', CASE WHEN v_n >= 1000 THEN 'fail' WHEN v_n >= 200 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('max_per_account', v_n, 'accounts', v_detail,
      'summary', CASE WHEN v_n >= 200 THEN
        (SELECT string_agg(format('%s: %s', e ->> 'name', e ->> 'objects'), ', ')
         FROM jsonb_array_elements(v_detail) e) END));

  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);
END;
$function$;
REVOKE ALL ON FUNCTION public.get_ops_health_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health_report() TO service_role;

-- From migration 20261222020000_upload_load_safety.sql
-- Upload load safety (22 Dec 2026): what keeps the system up when hundreds of people
-- upload at once. See docs/runbooks/load-and-security.md.
--
-- 1. No realtime fan-out of corpus_uploads. Every open tab subscribed to every change of
--    corpus_uploads and corpus_leaderboard_stats and then reloaded the heavy upload page
--    (three RPCs of 400-850 ms). With N tabs open each upload cost N reloads, so load grew
--    with the square of the users. Tabs now poll public.corpus_change_marker() (a few
--    milliseconds) and reload only when their own data changed.
-- 2. Backpressure on Supabase Storage. Archives wait in Supabase Storage only until the
--    offload moves them to R2. public.upload_capacity() and the storage insert policy
--    refuse new staging uploads while Supabase Storage holds more than 600 MB (of the
--    1 GB plan) or the caller already has 300 archives waiting there; the browser waits
--    and retries instead of failing.
-- 3. Bounded commit concurrency. submit_corpus_uploads_batch takes one of six commit
--    slots or fails at once with craftly_busy (55P03); commit_screened_corpus_batch waits
--    at most four seconds for the index admit lock. Before, every waiting commit held a
--    database connection for as long as the queue took, so a burst could use all 60.
-- 4. Faster offload: an archive can move to R2 one minute after it is committed (was
--    30), and the cron runs every minute (was every three).

-- 1. Change marker -------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.corpus_change_marker();
-- p_scope 'mine': a fingerprint of the caller's own rows (read through the uploader index;
-- the largest contributor has about 2,500). 'all': the one-row counter table the statement
-- triggers keep, which changes with every upload, trash, restore or status flip.
CREATE OR REPLACE FUNCTION public.corpus_change_marker(p_scope TEXT DEFAULT 'mine')
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_out TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_scope = 'all' THEN
    SELECT md5(c::TEXT) INTO v_out FROM public.corpus_oversight_counters c LIMIT 1;
  ELSE
    SELECT count(*)::TEXT || ':' || COALESCE(max(u.created_at)::TEXT, '-') || ':' ||
           COALESCE(sum(hashtextextended(concat_ws('|', u.status, u.is_trashed, u.training_status,
             u.in_quality_queue, u.quality_status, u.storage_path, u.original_filename), 0)), 0)::TEXT
    INTO v_out
    FROM public.corpus_uploads u
    WHERE u.uploaded_by = v_uid;
  END IF;
  RETURN COALESCE(v_out, '-');
END;
$$;
REVOKE ALL ON FUNCTION public.corpus_change_marker(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.corpus_change_marker(TEXT) TO authenticated, service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'corpus_uploads') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.corpus_uploads;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'corpus_leaderboard_stats') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.corpus_leaderboard_stats;
  END IF;
END;
$$;

-- 2. Storage backpressure ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.upload_capacity_state (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  supabase_bytes BIGINT NOT NULL DEFAULT 0,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO private.upload_capacity_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
REVOKE ALL ON private.upload_capacity_state FROM PUBLIC, anon, authenticated;

-- Soft ceiling for everything in Supabase Storage (plan: 1 GB) and per-caller queue.
CREATE OR REPLACE FUNCTION private.upload_capacity_limits()
RETURNS TABLE (max_supabase_bytes BIGINT, max_waiting_per_user INTEGER)
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT 629145600::BIGINT, 300 $$;

-- Recomputed by every offload run (each minute) and by the watchdog; cheap to read.
CREATE OR REPLACE FUNCTION public.refresh_upload_capacity()
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_bytes BIGINT;
BEGIN
  SELECT COALESCE(sum((o.metadata->>'size')::BIGINT), 0) INTO v_bytes FROM storage.objects o;
  UPDATE private.upload_capacity_state SET supabase_bytes = v_bytes, checked_at = now() WHERE id = 1;
  RETURN v_bytes;
END;
$$;
REVOKE ALL ON FUNCTION public.refresh_upload_capacity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_upload_capacity() TO service_role;

-- NULL when the caller may stage another archive, else the reason. A stale reading
-- (no offload run for 15 minutes) does not block uploads: the watchdog reports that.
CREATE OR REPLACE FUNCTION private.corpus_upload_room(p_uid UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_state private.upload_capacity_state%ROWTYPE;
  v_lim RECORD;
  v_waiting INTEGER;
BEGIN
  SELECT * INTO v_lim FROM private.upload_capacity_limits();
  SELECT * INTO v_state FROM private.upload_capacity_state WHERE id = 1;
  IF v_state.checked_at > now() - interval '15 minutes' AND v_state.supabase_bytes > v_lim.max_supabase_bytes THEN
    RETURN 'storage_busy';
  END IF;
  IF p_uid IS NOT NULL THEN
    SELECT count(*) INTO v_waiting FROM (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives' AND o.name LIKE lower(p_uid::TEXT) || '/%'
      LIMIT v_lim.max_waiting_per_user + 1
    ) w;
    IF v_waiting > v_lim.max_waiting_per_user THEN
      RETURN 'queue_full';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.corpus_upload_room(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.corpus_upload_room(UUID) TO authenticated, service_role;

-- A signed-in caller always asks for itself; the service role (edge functions) names
-- the uploader in p_user.
CREATE OR REPLACE FUNCTION public.upload_capacity(p_user UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_service BOOLEAN := (SELECT auth.role()) = 'service_role';
  v_uid UUID := CASE WHEN (SELECT auth.role()) = 'service_role' THEN p_user ELSE (SELECT auth.uid()) END;
  v_reason TEXT;
BEGIN
  IF v_uid IS NULL AND NOT v_service THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  v_reason := private.corpus_upload_room(v_uid);
  RETURN jsonb_build_object(
    'ok', v_reason IS NULL,
    'reason', v_reason,
    'retry_after_seconds', CASE v_reason WHEN 'storage_busy' THEN 60 WHEN 'queue_full' THEN 30 ELSE 0 END
  );
END;
$$;
REVOKE ALL ON FUNCTION public.upload_capacity(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upload_capacity(UUID) TO authenticated, service_role;

-- The browser's staging insert obeys the same room check, so a client that skips
-- upload_capacity() cannot fill Supabase Storage either.
DROP POLICY IF EXISTS "Allow authenticated uploads to user folder" ON storage.objects;
CREATE POLICY "Allow authenticated uploads to user folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'corpus-archives'
    AND lower((storage.foldername(name))[1]) = lower(((SELECT auth.uid()))::TEXT)
    AND name !~ '(^|/)\.\.(/|$)'
    AND lower(name) LIKE '%.zip'
    AND private.corpus_upload_room((SELECT auth.uid())) IS NULL
  );

-- 3. Bounded commit concurrency -------------------------------------------------------
CREATE OR REPLACE FUNCTION private.take_commit_slot(p_slots INTEGER DEFAULT 6)
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  i INTEGER;
BEGIN
  FOR i IN 1..GREATEST(p_slots, 1) LOOP
    IF pg_try_advisory_xact_lock(hashtext('craftly.commit_slot'), i) THEN
      RETURN i;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'craftly_busy: every upload commit slot is in use; retry in a few seconds'
    USING ERRCODE = '55P03';
END;
$$;
REVOKE ALL ON FUNCTION private.take_commit_slot(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.take_commit_slot(INTEGER) TO authenticated, service_role;

-- Patch the two commit functions in place (their bodies are long and change often):
-- each edit must apply exactly once, and re-running this migration changes nothing.
DO $$
DECLARE
  v_def TEXT;
  v_old TEXT;
  v_new TEXT;
BEGIN
  v_def := pg_get_functiondef('public.submit_corpus_uploads_batch(jsonb)'::regprocedure);
  IF position('private.take_commit_slot' IN v_def) = 0 THEN
    v_old := E'BEGIN\n  IF v_caller_uid IS NULL AND NOT v_is_service THEN';
    IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
      RAISE EXCEPTION 'submit_corpus_uploads_batch: commit-slot anchor not found exactly once';
    END IF;
    v_new := E'BEGIN\n  PERFORM private.take_commit_slot();\n  IF v_caller_uid IS NULL AND NOT v_is_service THEN';
    EXECUTE replace(v_def, v_old, v_new);
  END IF;

  v_def := pg_get_functiondef('public.commit_screened_corpus_batch(jsonb)'::regprocedure);
  IF position('craftly_busy' IN v_def) = 0 THEN
    v_old := E'  PERFORM pg_advisory_xact_lock(hashtext(''public.corpus_index.admit_lock''));';
    IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
      RAISE EXCEPTION 'commit_screened_corpus_batch: admit-lock anchor not found exactly once';
    END IF;
    v_new := E'  PERFORM set_config(''lock_timeout'', ''4s'', true);\n'
          || E'  BEGIN\n'
          || E'    PERFORM pg_advisory_xact_lock(hashtext(''public.corpus_index.admit_lock''));\n'
          || E'  EXCEPTION WHEN lock_not_available THEN\n'
          || E'    RAISE EXCEPTION ''craftly_busy: the corpus index is admitting other uploads; retry in a few seconds'' USING ERRCODE = ''55P03'';\n'
          || E'  END;\n'
          || E'  PERFORM set_config(''lock_timeout'', ''0'', true);';
    EXECUTE replace(v_def, v_old, v_new);
  END IF;
END;
$$;

-- 4. Faster offload ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_r2_offload_candidates(p_limit INTEGER DEFAULT 100, p_min_age INTERVAL DEFAULT '00:01:00'::INTERVAL)
RETURNS TABLE (id UUID, storage_path TEXT, file_size_bytes BIGINT, sha256 TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id, u.storage_path, u.file_size_bytes, u.sha256
  FROM public.corpus_uploads u
  WHERE u.storage_provider = 'supabase'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND u.storage_path = public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq)
    AND u.created_at < now() - GREATEST(COALESCE(p_min_age, INTERVAL '1 minute'), INTERVAL '1 minute')
    AND u.updated_at < now() - GREATEST(COALESCE(p_min_age, INTERVAL '1 minute'), INTERVAL '1 minute')
    AND EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives' AND o.name = u.storage_path
    )
  ORDER BY u.corpus_seq
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
$$;
REVOKE ALL ON FUNCTION public.list_r2_offload_candidates(INTEGER, INTERVAL) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_r2_offload_candidates(INTEGER, INTERVAL) TO service_role;

DO $$
DECLARE
  v_cmd TEXT;
BEGIN
  SELECT command INTO v_cmd FROM cron.job WHERE jobname = 'r2-archive-offload';
  IF v_cmd IS NOT NULL THEN
    PERFORM cron.unschedule('r2-archive-offload');
    PERFORM cron.schedule('r2-archive-offload', '* * * * *', v_cmd);
  END IF;
END;
$$;

-- 5. Self-cleaning storage. corpus-staging kept a copy of every API upload (originals/,
--    candidates/) and nothing ever removed them: 1,817 objects, 536 MB. The edge function
--    no longer writes them; scheduled offload runs copy what is left to R2 under
--    staging-archive/ (verified), then delete the Supabase copy. Signed CLI uploads that
--    never committed leave pending/ objects in corpus-archives; they go after a day.
CREATE OR REPLACE FUNCTION public.list_storage_sweep_objects(p_kind TEXT, p_limit INTEGER DEFAULT 100)
RETURNS TABLE (name TEXT, size_bytes BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.name, NULLIF(o.metadata->>'size', '')::BIGINT
  FROM storage.objects o
  WHERE (p_kind = 'staging'
          AND o.bucket_id = 'corpus-staging'
          AND o.created_at <= now() - interval '60 minutes')
     OR (p_kind = 'pending'
          AND o.bucket_id = 'corpus-archives'
          AND o.name LIKE 'pending/%'
          AND o.created_at <= now() - interval '1 day')
  ORDER BY o.created_at ASC, o.name ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
$$;
REVOKE ALL ON FUNCTION public.list_storage_sweep_objects(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_storage_sweep_objects(TEXT, INTEGER) TO service_role;

-- 6. Per-account upload rate limit for API/CLI uploads (edge function only). Busiest real
--    minute so far: 283 uploads from one account. A stolen or runaway upload key is held
--    to 300 a minute and 6,000 an hour; admins are not limited. The client gets 429 with
--    Retry-After and the CLI waits.
CREATE TABLE IF NOT EXISTS private.upload_rate_window (
  user_id UUID NOT NULL,
  minute_start TIMESTAMPTZ NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, minute_start)
);
REVOKE ALL ON private.upload_rate_window FROM PUBLIC, anon, authenticated;

-- 0 when the upload may go ahead (and is counted), else seconds to wait.
CREATE OR REPLACE FUNCTION public.take_upload_token(p_user UUID, p_per_minute INTEGER DEFAULT 300, p_per_hour INTEGER DEFAULT 6000)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_minute TIMESTAMPTZ := date_trunc('minute', now());
  v_now_n INTEGER;
  v_hour_n INTEGER;
BEGIN
  IF p_user IS NULL THEN
    RETURN 0;
  END IF;
  SELECT COALESCE(sum(n), 0) INTO v_hour_n FROM private.upload_rate_window
   WHERE user_id = p_user AND minute_start > now() - interval '1 hour';
  IF v_hour_n >= p_per_hour THEN
    RETURN 300;
  END IF;
  INSERT INTO private.upload_rate_window (user_id, minute_start, n) VALUES (p_user, v_minute, 1)
  ON CONFLICT (user_id, minute_start) DO UPDATE SET n = private.upload_rate_window.n + 1
  RETURNING n INTO v_now_n;
  IF random() < 0.01 THEN
    DELETE FROM private.upload_rate_window WHERE minute_start < now() - interval '2 hours';
  END IF;
  IF v_now_n > p_per_minute THEN
    RETURN GREATEST(1, 60 - extract(second FROM now())::INTEGER);
  END IF;
  RETURN 0;
END;
$$;
REVOKE ALL ON FUNCTION public.take_upload_token(UUID, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_upload_token(UUID, INTEGER, INTEGER) TO service_role;

-- From migration 20261222030000_cheap_change_marker.sql
-- corpus_change_marker('mine') read every row of the caller (29 ms for the largest
-- contributor, 2,533 rows). At 1,000 polling tabs that is close to a full CPU. The
-- statement triggers already keep one corpus_leaderboard_stats row per uploader (counts by
-- status, training, quality, bytes, last upload, updated_at), so the marker reads that one
-- row by primary key instead. 'all' is unchanged (the one-row counter table).
CREATE OR REPLACE FUNCTION public.corpus_change_marker(p_scope TEXT DEFAULT 'mine')
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_out TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_scope = 'all' THEN
    SELECT md5(c::TEXT) INTO v_out FROM public.corpus_oversight_counters c LIMIT 1;
  ELSE
    SELECT md5(l::TEXT) INTO v_out FROM public.corpus_leaderboard_stats l WHERE l.user_id = v_uid;
  END IF;
  RETURN COALESCE(v_out, '-');
END;
$$;
REVOKE ALL ON FUNCTION public.corpus_change_marker(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.corpus_change_marker(TEXT) TO authenticated, service_role;

-- From migration 20261222040000_corpus_size_range.sql
-- One corpus ZIP must be 200–800 KB (docs/decisions/0017-upload-size-range.md). The website
-- commits through submit_corpus_uploads_batch, which already compares the declared size with
-- the stored object, so the rule here cannot be skipped by an old tab or a hand-made request.
-- Existing archives are not touched. Same numbers and text as uploadSize.model.ts and
-- corpus-upload/upload_size.ts.
CREATE OR REPLACE FUNCTION private.corpus_size_refusal(p_bytes BIGINT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_bytes BETWEEN 204800 AND 819200 THEN NULL
    ELSE 'Archive is ' || to_char(round(COALESCE(p_bytes, 0) / 1024.0, 1), 'FM9999999990.0')
      || ' KB; a corpus ZIP must be 200–800 KB. '
      || CASE WHEN COALESCE(p_bytes, 0) < 204800
           THEN 'Put about 60 cases with their full real source pages in one ZIP; never pad or repeat text.'
           ELSE 'Split the cases into two ZIPs.' END
  END;
$$;
REVOKE ALL ON FUNCTION private.corpus_size_refusal(BIGINT) FROM PUBLIC, anon, authenticated;

-- The edit must apply exactly once, and re-running this migration changes nothing.
DO $$
DECLARE
  v_def TEXT := pg_get_functiondef('public.submit_corpus_uploads_batch(jsonb)'::regprocedure);
  v_if TEXT := 'IF v_rec.file_size_bytes <= 0 OR v_rec.file_size_bytes > 5242880 THEN';
  v_reason TEXT := 'v_out_reasons := array_append(v_out_reasons, ''Exceeds 5 MB limit'');';
BEGIN
  IF position('private.corpus_size_refusal' IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_if, ''))) / length(v_if) <> 1
     OR (length(v_def) - length(replace(v_def, v_reason, ''))) / length(v_reason) <> 1 THEN
    RAISE EXCEPTION 'submit_corpus_uploads_batch: size-check anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_if, 'IF private.corpus_size_refusal(v_rec.file_size_bytes) IS NOT NULL THEN');
  v_def := replace(v_def, v_reason, 'v_out_reasons := array_append(v_out_reasons, private.corpus_size_refusal(v_rec.file_size_bytes));');
  EXECUTE v_def;
END;
$$;

-- From migration 20261222050000_r2_vault.sql
-- A second copy of every archive in a locked R2 bucket (craftly-corpus-vault).
-- The bucket's lock rule stops deletes and overwrites, also with a leaked R2 key. The
-- scheduled edge job (action vault_sync) copies each archive there once, inside R2, checks
-- it, and marks it here. The watchdog warns when a copy is more than two hours late.
-- Safe to run twice.

ALTER TABLE public.corpus_r2_objects ADD COLUMN IF NOT EXISTS vaulted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_corpus_r2_objects_unvaulted
  ON public.corpus_r2_objects (stored_at) WHERE vaulted_at IS NULL;

-- New bytes under an old name need a vault copy of their own.
CREATE OR REPLACE FUNCTION private.reset_vault_mark()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.sha256 IS DISTINCT FROM OLD.sha256 THEN NEW.vaulted_at := NULL; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS corpus_r2_objects_reset_vault_mark ON public.corpus_r2_objects;
CREATE TRIGGER corpus_r2_objects_reset_vault_mark
  BEFORE UPDATE OF sha256 ON public.corpus_r2_objects
  FOR EACH ROW EXECUTE FUNCTION private.reset_vault_mark();

CREATE OR REPLACE FUNCTION public.list_r2_vault_candidates(p_limit INTEGER DEFAULT 500)
RETURNS TABLE (name TEXT, size_bytes BIGINT, sha256 TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.name, r.size_bytes, r.sha256
  FROM public.corpus_r2_objects r
  WHERE r.vaulted_at IS NULL
  ORDER BY r.stored_at
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 1000);
$$;
REVOKE ALL ON FUNCTION public.list_r2_vault_candidates(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_r2_vault_candidates(INTEGER) TO service_role;

-- p_items: [{name, sha256}]; the hash must still be the one that was copied.
CREATE OR REPLACE FUNCTION public.mark_r2_objects_vaulted(p_items JSONB)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_n INTEGER;
BEGIN
  -- Rows are locked in name order, so two runs at once wait instead of deadlocking.
  PERFORM 1 FROM public.corpus_r2_objects r
  WHERE r.name IN (SELECT i->>'name' FROM jsonb_array_elements(p_items) i) ORDER BY r.name FOR UPDATE;
  UPDATE public.corpus_r2_objects r SET vaulted_at = now()
  FROM jsonb_to_recordset(p_items) AS i(name TEXT, sha256 TEXT)
  WHERE r.name = i.name AND r.sha256 = i.sha256 AND r.vaulted_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_r2_objects_vaulted(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_r2_objects_vaulted(JSONB) TO service_role;

-- Watchdog check 12, added to the report in force.
DO $$
DECLARE
  v_def TEXT := pg_get_functiondef('public.get_ops_health_report()'::regprocedure);
  v_anchor CONSTANT TEXT := $a$  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);$a$;
  v_new CONSTANT TEXT := $n$  -- 12. Archives without a copy in the locked vault bucket two hours after they reached R2.
  SELECT count(*) INTO v_n FROM public.corpus_r2_objects r
  WHERE r.vaulted_at IS NULL AND r.stored_at < now() - interval '2 hours';
  v_checks := v_checks || jsonb_build_object('id', 'vault_lag',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n));

$n$;
BEGIN
  IF position('vault_lag' IN v_def) > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'get_ops_health_report: anchor not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_anchor, v_new || v_anchor);
END;
$$;

-- Every five minutes, with the URL and secret of the offload job.
DO $$
DECLARE v_cmd TEXT;
BEGIN
  SELECT command INTO v_cmd FROM cron.job WHERE jobname = 'r2-archive-offload';
  IF v_cmd IS NOT NULL THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'r2-vault-sync';
    PERFORM cron.schedule('r2-vault-sync', '3-59/5 * * * *', replace(v_cmd, 'action=offload_archives_to_r2', 'action=vault_sync'));
  END IF;
END;
$$;

-- From migration 20261222060000_case_shapes.sql
-- Templated archives are refused at upload (ADR 0019). A case's "shape" is five 32-bit keys
-- of its first question and last answer with the numbers masked (r12.caseShape.ts). Two cases
-- that differ only in names and numbers share a key. An archive with a fifth or more of its
-- cases repeating the shape of another case, in it or in an earlier upload, is refused.
-- Measured on all 11,875 archives (21 Dec 2026): 0 of 3,129 good archives since 14 December
-- would be refused, and 98.6% of the ones made from templates.
-- The screens put the keys in r12_summary.shape_keys ({case_id: [k1..k5]}); a trigger moves
-- them here, so they never stay in corpus_uploads. Safe to run twice.

CREATE TABLE IF NOT EXISTS private.corpus_case_shapes (
  upload_id UUID PRIMARY KEY,
  keys INTEGER[] NOT NULL,
  cases INTEGER NOT NULL,
  repeated INTEGER,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_corpus_case_shapes_keys ON private.corpus_case_shapes USING gin (keys);
REVOKE ALL ON private.corpus_case_shapes FROM PUBLIC, anon, authenticated;

-- One row per refused archive: who sends templated work, and how much.
CREATE TABLE IF NOT EXISTS private.case_shape_refusals (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uploaded_by UUID,
  cases INTEGER NOT NULL,
  repeated INTEGER NOT NULL,
  refused_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON private.case_shape_refusals FROM PUBLIC, anon, authenticated;

-- {total, repeated, sample: [case ids], like: [corpus_seq]}; p_seen holds the keys of
-- archives of the same batch that are not in the table yet; p_self is left out.
CREATE OR REPLACE FUNCTION private.case_shape_repeats(p_keys JSONB, p_seen INTEGER[] DEFAULT '{}', p_self UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET enable_seqscan = off AS $$
DECLARE
  -- The planner overrates how many rows share one of 300 keys and would read the whole table.
  v_all INTEGER[];
  v_out JSONB;
BEGIN
  IF p_keys IS NULL OR jsonb_typeof(p_keys) <> 'object' THEN RETURN NULL; END IF;
  SELECT array_agg(DISTINCT x.k::INTEGER) INTO v_all
  FROM jsonb_each(p_keys) c, jsonb_array_elements_text(c.value) x(k);
  WITH k AS (
    SELECT c.key AS cid, x.k::INTEGER AS k, min(c.key) OVER (PARTITION BY x.k) AS first_cid
    FROM jsonb_each(p_keys) c, jsonb_array_elements_text(c.value) x(k)
  ), hits AS MATERIALIZED (
    SELECT s.upload_id, s.keys FROM private.corpus_case_shapes s
    WHERE s.keys && v_all AND s.upload_id IS DISTINCT FROM p_self
  ), earlier AS MATERIALIZED (
    SELECT DISTINCT u.corpus_seq, h.k
    FROM hits
    JOIN public.corpus_uploads u ON u.id = hits.upload_id AND NOT u.is_trashed AND u.status <> 'failed'
    CROSS JOIN LATERAL unnest(hits.keys) AS h(k)
    JOIN (SELECT DISTINCT k.k FROM k) mine ON mine.k = h.k
  ), rep AS (
    SELECT DISTINCT k.cid FROM k
    WHERE k.first_cid <> k.cid OR k.k = ANY(COALESCE(p_seen, '{}')) OR k.k IN (SELECT e.k FROM earlier e)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM jsonb_object_keys(p_keys)),
    'repeated', (SELECT count(*) FROM rep),
    'sample', (SELECT COALESCE(jsonb_agg(r.cid), '[]') FROM (SELECT cid FROM rep ORDER BY cid LIMIT 5) r),
    'like', (SELECT COALESCE(jsonb_agg(e.corpus_seq), '[]') FROM (
      SELECT corpus_seq FROM earlier GROUP BY corpus_seq ORDER BY count(*) DESC, corpus_seq LIMIT 3) e)
  ) INTO v_out;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION private.case_shape_repeats(JSONB, INTEGER[], UUID) FROM PUBLIC, anon, authenticated;

-- The refusal shown to the contributor, or NULL when the archive may be stored.
CREATE OR REPLACE FUNCTION private.case_shape_refusal_text(p_repeats JSONB)
RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN (p_repeats->>'total')::INTEGER >= 5
      AND (p_repeats->>'repeated')::INTEGER * 5 >= (p_repeats->>'total')::INTEGER
    THEN format('Templated cases: %s of %s cases repeat the wording of another case with only names or numbers changed (the limit is 20%%), e.g. %s%s. Write each question and answer new, from its own page; a template with new names is not a new case.',
      p_repeats->>'repeated', p_repeats->>'total',
      (SELECT string_agg(s, ', ') FROM jsonb_array_elements_text(p_repeats->'sample') s),
      CASE WHEN jsonb_array_length(p_repeats->'like') > 0 THEN
        '; closest earlier uploads: ' || (SELECT string_agg('corpus_' || lpad(l, 6, '0'), ', ') FROM jsonb_array_elements_text(p_repeats->'like') l)
      ELSE '' END)
  END;
$$;
REVOKE ALL ON FUNCTION private.case_shape_refusal_text(JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.refuse_case_shapes(p_keys JSONB, p_seen INTEGER[], p_uploader UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_rep JSONB := private.case_shape_repeats(p_keys, p_seen);
  v_text TEXT := private.case_shape_refusal_text(v_rep);
BEGIN
  IF v_text IS NOT NULL THEN
    INSERT INTO private.case_shape_refusals (uploaded_by, cases, repeated)
    VALUES (p_uploader, (v_rep->>'total')::INTEGER, (v_rep->>'repeated')::INTEGER);
  END IF;
  RETURN v_text;
END;
$$;
REVOKE ALL ON FUNCTION private.refuse_case_shapes(JSONB, INTEGER[], UUID) FROM PUBLIC, anon, authenticated;

-- API and CLI uploads ask before they store anything.
CREATE OR REPLACE FUNCTION public.case_shape_refusal(p_keys JSONB, p_uploader UUID)
RETURNS TEXT
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.refuse_case_shapes(p_keys, '{}', p_uploader);
$$;
REVOKE ALL ON FUNCTION public.case_shape_refusal(JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.case_shape_refusal(JSONB, UUID) TO service_role;

CREATE OR REPLACE FUNCTION private.case_shape_key_list(p_keys JSONB)
RETURNS INTEGER[]
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT COALESCE(array_agg(DISTINCT x.k::INTEGER), '{}')
  FROM jsonb_each(CASE WHEN jsonb_typeof(p_keys) = 'object' THEN p_keys ELSE '{}'::JSONB END) c,
       jsonb_array_elements_text(c.value) x(k);
$$;
REVOKE ALL ON FUNCTION private.case_shape_key_list(JSONB) FROM PUBLIC, anon, authenticated;

-- The server screen of a website upload records the keys it computed itself (the browser's may
-- be missing or wrong) and gets the refusal the upload should have met.
CREATE OR REPLACE FUNCTION public.record_case_shapes(p_upload_id UUID, p_keys JSONB)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_rep JSONB := private.case_shape_repeats(p_keys, '{}', p_upload_id);
DECLARE v_known BOOLEAN := EXISTS (SELECT 1 FROM private.corpus_case_shapes s WHERE s.upload_id = p_upload_id AND s.keys = private.case_shape_key_list(p_keys));
BEGIN
  IF v_rep IS NULL OR v_known THEN RETURN NULL; END IF;
  INSERT INTO private.corpus_case_shapes (upload_id, keys, cases, repeated)
  VALUES (p_upload_id, private.case_shape_key_list(p_keys), (v_rep->>'total')::INTEGER, (v_rep->>'repeated')::INTEGER)
  ON CONFLICT (upload_id) DO UPDATE SET keys = EXCLUDED.keys, cases = EXCLUDED.cases, repeated = EXCLUDED.repeated;
  RETURN private.case_shape_refusal_text(v_rep);
END;
$$;
REVOKE ALL ON FUNCTION public.record_case_shapes(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_case_shapes(UUID, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION private.store_case_shapes()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_rep JSONB;
BEGIN
  v_rep := private.case_shape_repeats(NEW.r12_summary->'shape_keys', '{}', NEW.id);
  IF v_rep IS NOT NULL THEN
    INSERT INTO private.corpus_case_shapes (upload_id, keys, cases, repeated)
    VALUES (NEW.id, private.case_shape_key_list(NEW.r12_summary->'shape_keys'), (v_rep->>'total')::INTEGER, (v_rep->>'repeated')::INTEGER)
    ON CONFLICT (upload_id) DO UPDATE SET keys = EXCLUDED.keys, cases = EXCLUDED.cases, repeated = EXCLUDED.repeated;
  END IF;
  NEW.r12_summary := NEW.r12_summary - 'shape_keys';
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_corpus_uploads_store_shapes ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_store_shapes
  BEFORE INSERT OR UPDATE OF r12_summary ON public.corpus_uploads
  FOR EACH ROW WHEN (NEW.r12_summary ? 'shape_keys')
  EXECUTE FUNCTION private.store_case_shapes();

CREATE OR REPLACE FUNCTION private.delete_case_shapes()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM private.corpus_case_shapes s USING old_rows o WHERE s.upload_id = o.id;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_corpus_uploads_delete_shapes ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_delete_shapes
  AFTER DELETE ON public.corpus_uploads REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION private.delete_case_shapes();

-- Website batches: each archive is compared with the stored ones and with those accepted
-- before it in the same batch. Three edits, each on an anchor that must occur exactly once.
DO $do$
DECLARE
  v_def TEXT := pg_get_functiondef('public.submit_corpus_uploads_batch(jsonb)'::regprocedure);
  v_from TEXT[] := ARRAY[
    '  v_seen_case_hashes TEXT[] := ARRAY[]::TEXT[];',
    '    SELECT NULLIF(o.metadata->>''size'', '''')::BIGINT',
    '    v_uid_new := gen_random_uuid();'
  ];
  v_to TEXT[] := ARRAY[
    '  v_seen_case_hashes TEXT[] := ARRAY[]::TEXT[];
  v_seen_shapes INTEGER[] := ARRAY[]::INTEGER[];
  v_shape_reason TEXT;',
    '    v_shape_reason := private.refuse_case_shapes(v_rec.r12_summary->''shape_keys'', v_seen_shapes, v_rec.owner_uid);
    IF v_shape_reason IS NOT NULL THEN
      v_out_statuses := array_append(v_out_statuses, ''skipped_duplicate'');
      v_out_reasons := array_append(v_out_reasons, v_shape_reason);
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    SELECT NULLIF(o.metadata->>''size'', '''')::BIGINT',
    '    v_seen_shapes := v_seen_shapes || private.case_shape_key_list(v_rec.r12_summary->''shape_keys'');
    v_uid_new := gen_random_uuid();'
  ];
BEGIN
  IF position('refuse_case_shapes' IN v_def) > 0 THEN RETURN; END IF;
  FOR i IN 1 .. 3 LOOP
    IF (length(v_def) - length(replace(v_def, v_from[i], ''))) / length(v_from[i]) <> 1 THEN
      RAISE EXCEPTION 'submit_corpus_uploads_batch: shape anchor % not found exactly once', i;
    END IF;
    v_def := replace(v_def, v_from[i], v_to[i]);
  END LOOP;
  EXECUTE v_def;
END;
$do$;

-- Diagnostics: an open rule rejection older than a day is closed (the contributor was shown
-- the reason), and a new rejection of the same file replaces the earlier one, so the list
-- shows one line per file instead of one per attempt.
CREATE OR REPLACE FUNCTION private.sweep_content_diagnostics()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.upload_diagnostics d
  SET status = 'resolved',
      resolved_at = now(),
      resolution_note = CASE
        WHEN EXISTS (SELECT 1 FROM public.corpus_uploads c WHERE c.uploaded_by = d.user_id AND c.created_at >= d.last_seen_at)
          THEN 'Auto-resolved: the upload rules refused this ZIP and showed the contributor why; they uploaded successfully afterwards.'
        WHEN d.last_seen_at < now() - interval '1 day'
          THEN 'Auto-resolved: the upload rules refused this ZIP and showed the contributor why; not retried for a day.'
        ELSE 'Auto-resolved: a later attempt of the same file was reported again.'
      END,
      updated_at = now()
  WHERE d.status = 'open'
    AND private.is_content_diagnostic(d.source, d.stage, d.error_code, d.diagnostics)
    AND (
      d.last_seen_at < now() - interval '1 day'
      OR EXISTS (
        SELECT 1 FROM public.corpus_uploads c
        WHERE c.uploaded_by = d.user_id AND c.created_at >= d.last_seen_at
      )
      OR EXISTS (
        SELECT 1 FROM public.upload_diagnostics n
        WHERE n.user_id = d.user_id AND n.file_name = d.file_name AND n.id <> d.id
          AND n.status = 'open'
          AND private.is_content_diagnostic(n.source, n.stage, n.error_code, n.diagnostics)
          AND (n.last_seen_at, n.id) > (d.last_seen_at, d.id)
      )
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION private.sweep_content_diagnostics() FROM PUBLIC, anon, authenticated;

-- From migration 20261222070000_audit_single_flight.sql
-- The storage and index audit reads every upload and storage row. Each API upload asks for it,
-- and a clean one stood for only two minutes, so a steady stream of uploads ran it all day, and
-- several at once when it was slow. Now a clean audit stands for ten minutes and only one runs at
-- a time; the others use the stored state. Exact duplicates are still checked in every commit.
-- Safe to run twice.
SET lock_timeout = '3s';
DO $do$
DECLARE
  v_def TEXT := pg_get_functiondef('public.run_corpus_storage_and_index_audit()'::regprocedure);
  v_age TEXT := 'now() - interval ''2 minutes''';
  v_end TEXT := '  v_storage_audit := public.get_corpus_storage_audit();';
BEGIN
  IF position('pg_try_advisory_xact_lock' IN v_def) > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_age, ''))) / length(v_age) <> 1
     OR (length(v_def) - length(replace(v_def, v_end, ''))) / length(v_end) <> 1 THEN
    RAISE EXCEPTION 'run_corpus_storage_and_index_audit: anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_age, 'now() - interval ''10 minutes''');
  v_def := replace(v_def, v_end, '  -- Another run is under way: its result will be the stored state.
  IF NOT pg_try_advisory_xact_lock(hashtext(''public.run_corpus_storage_and_index_audit'')) THEN
    RETURN jsonb_build_object(''ok'', true, ''has_drift'', false, ''recent'', true, ''running'', true);
  END IF;

' || v_end);
  EXECUTE v_def;
END;
$do$;

-- From migration 20261222080000_member_verification.sql
-- Passkeys and recovery codes as a second sign-in step (docs/decisions/0020).
-- Only the edge function account-verify (service role) reads or writes these tables.
-- Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.member_passkeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports TEXT[] NOT NULL DEFAULT '{}',
  rp_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_member_passkeys_user ON public.member_passkeys (user_id);

-- SHA-256 of each code; the codes themselves are shown once and never stored.
CREATE TABLE IF NOT EXISTS public.member_recovery_codes (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, code_hash)
);

-- One challenge per member and purpose; it is deleted when it is answered.
CREATE TABLE IF NOT EXISTS public.member_passkey_challenges (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('register', 'login')),
  challenge TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, kind)
);

-- The authenticator the server holds for a member: after it has checked a passkey or a recovery
-- code, the function enters this factor's code, so Supabase Auth itself verifies the session.
CREATE TABLE IF NOT EXISTS public.member_server_factors (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  factor_id UUID NOT NULL,
  secret TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $do$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['member_passkeys', 'member_recovery_codes', 'member_passkey_challenges', 'member_server_factors'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', t);
  END LOOP;
END;
$do$;

-- For a member who lost the phone, every passkey and every recovery code. Run by the project owner:
--   SELECT private.reset_member_verification('<user id>');
-- It signs the member out everywhere; at the next sign-in they set everything up again.
CREATE OR REPLACE FUNCTION private.reset_member_verification(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_factors INTEGER;
BEGIN
  DELETE FROM public.member_passkeys WHERE user_id = p_user_id;
  DELETE FROM public.member_recovery_codes WHERE user_id = p_user_id;
  DELETE FROM public.member_passkey_challenges WHERE user_id = p_user_id;
  DELETE FROM public.member_server_factors WHERE user_id = p_user_id;
  DELETE FROM auth.mfa_factors WHERE user_id = p_user_id;
  GET DIAGNOSTICS v_factors = ROW_COUNT;
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
  RETURN jsonb_build_object('ok', true, 'factors_removed', v_factors);
END;
$$;
REVOKE ALL ON FUNCTION private.reset_member_verification(UUID) FROM PUBLIC, anon, authenticated, service_role;

-- From migration 20261222090000_account_recovery.sql
-- Account recovery without an admin (docs/decisions/0021): password, emailed code, a waiting time
-- in which the member can stop it, another emailed code, then the second step is set up again.
-- Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.member_account_recoveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'done', 'stopped', 'expired')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ready_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_member_account_recoveries_waiting
  ON public.member_account_recoveries (user_id) WHERE status = 'waiting';

-- Limits for the emailed codes: how many were sent today, and wrong tries on the last one.
CREATE TABLE IF NOT EXISTS public.member_recovery_mails (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  day_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent INTEGER NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ,
  tries INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE public.member_account_recoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_recovery_mails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.member_account_recoveries, public.member_recovery_mails FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.member_account_recoveries, public.member_recovery_mails TO service_role;
-- The website warns a signed-in member about a recovery of their own account.
GRANT SELECT ON TABLE public.member_account_recoveries TO authenticated;
DROP POLICY IF EXISTS "Members see their own recoveries" ON public.member_account_recoveries;
CREATE POLICY "Members see their own recoveries" ON public.member_account_recoveries
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- One code a minute and five a day.
CREATE OR REPLACE FUNCTION public.claim_recovery_mail(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.member_recovery_mails (user_id) VALUES (p_user_id) ON CONFLICT (user_id) DO NOTHING;
  UPDATE public.member_recovery_mails m
  SET sent = CASE WHEN m.day_start < now() - interval '1 day' THEN 1 ELSE m.sent + 1 END,
      day_start = CASE WHEN m.day_start < now() - interval '1 day' THEN now() ELSE m.day_start END,
      sent_at = now(),
      tries = 0
  WHERE m.user_id = p_user_id
    AND (m.sent_at IS NULL OR m.sent_at < now() - interval '1 minute')
    AND (m.sent < 5 OR m.day_start < now() - interval '1 day');
  RETURN FOUND;
END;
$$;

-- A mail that could not be sent does not count.
CREATE OR REPLACE FUNCTION public.release_recovery_mail(p_user_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.member_recovery_mails SET sent = GREATEST(sent - 1, 0), sent_at = NULL WHERE user_id = p_user_id;
$$;

-- Counted before the code is checked, so parallel guesses cannot get past five.
CREATE OR REPLACE FUNCTION public.claim_recovery_try(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.member_recovery_mails m SET tries = m.tries + 1
  WHERE m.user_id = p_user_id AND m.tries < 5 AND m.sent_at > now() - interval '30 minutes';
  RETURN FOUND;
END;
$$;

-- 24 hours for contributors, 72 for admins; it can then be finished for seven days.
CREATE OR REPLACE FUNCTION public.start_account_recovery(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_wait INTERVAL := interval '24 hours';
  v_new INTEGER;
  v_admins UUID[];
  v_row public.member_account_recoveries;
BEGIN
  -- The same people as in private.is_current_user_admin().
  SELECT array_agg(p.id) INTO v_admins FROM public.profiles p
  WHERE lower(trim(p.role)) = 'admin' OR p.is_ceo = true
    OR lower(trim(p.position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman');
  IF p_user_id = ANY (v_admins) THEN
    v_wait := interval '72 hours';
  ELSE
    v_admins := NULL;
  END IF;
  UPDATE public.member_account_recoveries SET status = 'expired', closed_at = now()
  WHERE user_id = p_user_id AND status = 'waiting' AND expires_at < now();
  INSERT INTO public.member_account_recoveries (user_id, ready_at, expires_at)
  VALUES (p_user_id, now() + v_wait, now() + v_wait + interval '7 days')
  ON CONFLICT (user_id) WHERE status = 'waiting' DO NOTHING;
  GET DIAGNOSTICS v_new = ROW_COUNT;
  SELECT * INTO v_row FROM public.member_account_recoveries WHERE user_id = p_user_id AND status = 'waiting';
  RETURN jsonb_build_object('ready_at', v_row.ready_at, 'expires_at', v_row.expires_at, 'is_new', v_new = 1,
    'other_admins', to_jsonb(array_remove(COALESCE(v_admins, '{}'), p_user_id)));
END;
$$;

-- Removes every second step and signs out every other session; the caller then sets up a new app.
-- A normal verified sign-in since the start means the member is not locked out: that stops it.
CREATE OR REPLACE FUNCTION public.finish_account_recovery(p_user_id UUID, p_session_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.member_account_recoveries;
BEGIN
  SELECT * INTO v_row FROM public.member_account_recoveries
  WHERE user_id = p_user_id AND status = 'waiting' FOR UPDATE;
  IF v_row.id IS NULL OR v_row.expires_at < now() THEN RETURN 'none'; END IF;
  IF v_row.ready_at > now() THEN RETURN 'not_ready'; END IF;
  IF EXISTS (
    SELECT 1 FROM auth.sessions s JOIN auth.mfa_amr_claims a ON a.session_id = s.id
    WHERE s.user_id = p_user_id AND a.authentication_method = 'totp' AND a.updated_at > v_row.started_at
  ) THEN
    UPDATE public.member_account_recoveries SET status = 'stopped', closed_at = now() WHERE id = v_row.id;
    RETURN 'signed_in';
  END IF;
  DELETE FROM public.member_passkeys WHERE user_id = p_user_id;
  DELETE FROM public.member_recovery_codes WHERE user_id = p_user_id;
  DELETE FROM public.member_passkey_challenges WHERE user_id = p_user_id;
  DELETE FROM public.member_server_factors WHERE user_id = p_user_id;
  DELETE FROM auth.mfa_factors WHERE user_id = p_user_id;
  DELETE FROM auth.sessions WHERE user_id = p_user_id AND id IS DISTINCT FROM p_session_id;
  UPDATE public.member_account_recoveries SET status = 'done', closed_at = now() WHERE id = v_row.id;
  RETURN 'done';
END;
$$;

DO $do$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['claim_recovery_mail(uuid)', 'release_recovery_mail(uuid)', 'claim_recovery_try(uuid)', 'start_account_recovery(uuid)', 'finish_account_recovery(uuid,uuid)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO service_role';
  END LOOP;
END;
$do$;

-- From migration 20261222100000_signup_without_email.sql
-- Sign-up no longer depends on an email being sent (docs/decisions/0022): the account waits for an
-- admin, several can be approved at once, and whether the email is really the member's is kept
-- apart from the approval. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.member_verified_emails (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.member_verified_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.member_verified_emails FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.member_verified_emails TO service_role;

-- Members from before the approval step confirmed through the emailed link.
INSERT INTO public.member_verified_emails (user_id, email, verified_at)
SELECT u.id, lower(u.email), u.email_confirmed_at FROM auth.users u
WHERE u.email IS NOT NULL AND u.email_confirmed_at > u.confirmation_sent_at + interval '3 seconds'
  AND NOT EXISTS (SELECT 1 FROM public.signup_requests r WHERE r.user_id = u.id)
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.list_signup_requests()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'user_id', r.user_id,
      'email', r.email,
      'full_name', r.full_name,
      'requested_at', r.requested_at,
      'status', r.status,
      'decided_at', r.decided_at,
      'email_verified', EXISTS (
        SELECT 1 FROM public.member_verified_emails v WHERE v.user_id = u.id AND v.email = lower(u.email)
      )
    ) ORDER BY (r.status = 'pending') DESC, r.requested_at DESC)
    FROM public.signup_requests r
    LEFT JOIN auth.users u ON u.id = r.user_id
    WHERE r.status = 'pending' OR r.decided_at > now() - interval '30 days'
  ), '[]'::JSONB);
END;
$$;

-- Several at once. Only requests still waiting are decided, so a list that is a few minutes old
-- cannot turn another admin's decision around.
CREATE OR REPLACE FUNCTION public.decide_signup_requests(p_user_ids UUID[], p_decision TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id UUID;
  v_count INTEGER := 0;
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(cardinality(p_user_ids), 0) > 200 THEN
    RAISE EXCEPTION 'At most 200 sign-ups at once' USING ERRCODE = '22023';
  END IF;
  FOR v_id IN
    SELECT r.user_id FROM public.signup_requests r
    WHERE r.user_id = ANY (p_user_ids) AND r.status = 'pending'
    ORDER BY r.user_id FOR UPDATE
  LOOP
    PERFORM public.decide_signup_request(v_id, p_decision);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.decide_signup_requests(UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_signup_requests(UUID[], TEXT) TO authenticated;

-- From migration 20261222110000_hold_rejected_uploads.sql
-- An archive the server refuses leaves the corpus by itself (docs/decisions/0023). The browser's
-- checks can be bypassed; the server's own screen decides. Safe to run twice.
SET lock_timeout = '3s';

-- Marks a refused upload as failed: out of training, listings, API and CLI downloads, counts and the
-- leaderboard. The file and its number stay, the fixed archive can be uploaded again, and an admin
-- can restore the row. Returns 'held', 'already' or 'paused'.
CREATE OR REPLACE FUNCTION public.hold_rejected_upload(p_upload_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.hold_rejected_upload'));
  -- Many refusals in a day point to a fault in our rules, not in the archives: stop and let an admin
  -- look. The archives stay out of training meanwhile, because they have no passed check.
  IF (SELECT count(*) FROM public.corpus_upload_screens s JOIN public.corpus_uploads u ON u.id = s.upload_id
      WHERE s.outcome = 'rejected' AND u.status = 'failed' AND s.screened_at > now() - interval '24 hours') >= 30 THEN
    RETURN 'paused';
  END IF;
  UPDATE public.corpus_uploads u
  SET status = 'failed', training_status = 'none', training_queued_at = NULL, training_queued_by = NULL,
      in_quality_queue = false
  WHERE u.id = p_upload_id AND u.status <> 'failed' AND NOT u.is_trashed;
  RETURN CASE WHEN FOUND THEN 'held' ELSE 'already' END;
END;
$$;
REVOKE ALL ON FUNCTION public.hold_rejected_upload(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hold_rejected_upload(UUID) TO service_role;

-- The server's check now decides, so it runs every minute (300 archives an hour) instead of every five.
SELECT cron.alter_job(job_id := j.jobid, schedule := '* * * * *') FROM cron.job j WHERE j.jobname = 'upload-server-screen';

-- Training plan: as before (migration 20261220040000), plus: a new archive waits for the server's check.
CREATE OR REPLACE FUNCTION private.training_archive_plan(p_policy jsonb)
 RETURNS TABLE(upload_id uuid, corpus_seq integer, storage_path text, sha256 text, format text, author_id uuid, tier text, case_count integer, decision text, reason text, unreviewed_weight numeric, cases jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH pol AS (SELECT private.training_policy(p_policy) AS p),
  tiers AS (SELECT q.user_id, q.tier FROM private.contributor_review_quality() q),
  flags AS (
    SELECT cq.upload_id
    FROM public.case_quality cq
    WHERE cq.final_verdict IS NOT NULL
    GROUP BY cq.upload_id
    HAVING count(*) FILTER (WHERE cq.final_verdict = 'rejected') >= 1
        OR count(*) FILTER (WHERE cq.final_verdict = 'needs_fix') >= 2
        OR count(*) FILTER (WHERE cq.final_verdict <> 'approved')::NUMERIC / count(*) >= 0.5
  ),
  gate AS (
    SELECT DISTINCT g.upload_id, g.case_id
    FROM private.case_gate_flags g
    WHERE g.resolved_at IS NULL
  ),
  reviewed_items AS (
    SELECT cq.upload_id, cq.case_id,
           CASE WHEN g.case_id IS NOT NULL THEN
             jsonb_build_object('case_id', cq.case_id, 'include', false, 'weight', 0, 'reason', 'needs_fix_gate')
           ELSE jsonb_build_object(
             'case_id', cq.case_id,
             'include', COALESCE(cq.final_verdict = 'approved' AND cq.final_overall >= (pol.p ->> 'min_overall')::NUMERIC, false),
             'weight', CASE WHEN cq.final_verdict = 'approved' AND cq.final_overall >= (pol.p ->> 'min_overall')::NUMERIC
                            THEN round(cq.final_overall / 5, 2) ELSE 0 END,
             'reason', CASE
               WHEN cq.status = 'disputed' THEN 'disputed'
               WHEN cq.final_verdict = 'rejected' THEN 'rejected'
               WHEN cq.final_verdict = 'needs_fix' THEN 'needs_fix'
               WHEN cq.final_overall < (pol.p ->> 'min_overall')::NUMERIC THEN 'below_min_overall'
               ELSE 'human_approved' END
           ) END AS item
    FROM public.case_quality cq
    CROSS JOIN pol
    LEFT JOIN gate g ON g.upload_id = cq.upload_id AND g.case_id = cq.case_id
    UNION ALL
    -- Gate-flagged cases nobody reviewed yet: listed so the export drops them.
    SELECT g.upload_id, g.case_id,
           jsonb_build_object('case_id', g.case_id, 'include', false, 'weight', 0, 'reason', 'needs_fix_gate')
    FROM gate g
    WHERE NOT EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = g.upload_id AND cq.case_id = g.case_id)
  ),
  reviewed AS (
    SELECT ri.upload_id, jsonb_agg(ri.item ORDER BY ri.case_id) AS cases
    FROM reviewed_items ri
    GROUP BY ri.upload_id
  ),
  base AS (
    SELECT u.id, u.corpus_seq, u.storage_path, u.sha256,
           CASE WHEN u.format_version = 'r12.1-zip/1' THEN 'r12' ELSE 'legacy' END AS fmt,
           u.uploaded_by, COALESCE(t.tier, 'new') AS tier,
           COALESCE((u.r12_summary ->> 'case_count')::INTEGER, cardinality(u.v21_case_raw_hashes)) AS case_count,
           (f.upload_id IS NOT NULL) AS flagged,
           -- The server has not passed this archive itself yet. (One it refused has status 'failed',
           -- so it is not listed at all; refused and restored means an admin decided.)
           (u.created_at >= TIMESTAMPTZ '2026-12-19 15:00:00+00' AND NOT EXISTS (
              SELECT 1 FROM public.corpus_upload_screens s WHERE s.upload_id = u.id AND s.outcome <> 'error'
           )) AS unscreened,
           r.cases
    FROM public.corpus_uploads u
    LEFT JOIN tiers t ON t.user_id = u.uploaded_by
    LEFT JOIN flags f ON f.upload_id = u.id
    LEFT JOIN reviewed r ON r.upload_id = u.id
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.status <> 'failed'
  )
  SELECT b.id, b.corpus_seq, b.storage_path, b.sha256, b.fmt, b.uploaded_by, b.tier, b.case_count,
         d.decision, d.reason,
         CASE WHEN d.decision = 'include' THEN (pol.p -> 'tier_weights' ->> b.tier)::NUMERIC ELSE 0 END,
         CASE WHEN b.unscreened THEN '[]'::JSONB ELSE COALESCE(b.cases, '[]'::JSONB) END
  FROM base b, pol,
  LATERAL (
    SELECT CASE
             WHEN b.unscreened THEN 'exclude'
             WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'exclude'
             WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'exclude'
             WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'exclude'
             ELSE 'include' END AS decision,
           CASE
             WHEN b.unscreened THEN 'awaiting_server_check'
             WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'format_excluded'
             WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'flagged_archive'
             WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'tier_excluded'
             ELSE 'included' END AS reason
  ) d;
$function$;
REVOKE ALL ON FUNCTION private.training_archive_plan(JSONB) FROM PUBLIC, anon, authenticated;

-- Review queue: as before, without held archives.
CREATE OR REPLACE FUNCTION public.next_review_task()
 RETURNS TABLE(kind text, upload_id uuid, corpus_seq integer, storage_path text, uploaded_at timestamp with time zone, tier text, sample_rate numeric, cases_to_review integer, assignments jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
  v_me UUID := (select auth.uid());
  v_assignment public.review_assignments%ROWTYPE;
  v_gold public.review_gold_cases%ROWTYPE;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  PERFORM private.expire_review_claims();

  -- 1. Resume
  RETURN QUERY
  SELECT 'resume'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate,
         count(*)::INTEGER,
         jsonb_agg(jsonb_build_object('assignment_id', a.id, 'case_id', a.case_id) ORDER BY a.claimed_at, a.case_id)
  FROM public.review_assignments a
  JOIN public.corpus_uploads u ON u.id = a.upload_id
  LEFT JOIN private.contributor_review_quality() q ON q.user_id = u.uploaded_by
  WHERE a.reviewer_id = v_me AND a.status = 'claimed' AND NOT u.is_trashed AND u.status <> 'failed'
  GROUP BY u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate
  ORDER BY min(a.claimed_at)
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  -- 2. Gold (about one task in ten)
  IF random() < 0.10 THEN
    SELECT g.* INTO v_gold
    FROM public.review_gold_cases g
    JOIN public.corpus_uploads u ON u.id = g.upload_id
    WHERE g.is_active AND NOT u.is_trashed AND u.status <> 'failed'
      AND u.uploaded_by <> v_me AND g.created_by <> v_me
      AND g.source_reviewer_id IS DISTINCT FROM v_me
      AND NOT EXISTS (SELECT 1 FROM public.case_reviews r
                      WHERE r.upload_id = g.upload_id AND r.case_id = g.case_id AND r.reviewer_id = v_me)
      AND NOT EXISTS (SELECT 1 FROM public.review_assignments a WHERE a.gold_id = g.id AND a.reviewer_id = v_me)
    ORDER BY random()
    LIMIT 1;
    IF v_gold.id IS NOT NULL THEN
      INSERT INTO public.review_assignments (upload_id, case_id, kind, status, reviewer_id, gold_id, claimed_at, expires_at)
      VALUES (v_gold.upload_id, v_gold.case_id, 'gold', 'claimed', v_me, v_gold.id, now(), now() + interval '45 minutes')
      RETURNING * INTO v_assignment;
    END IF;
  END IF;

  -- 3. Second review
  IF v_assignment.id IS NULL THEN
    UPDATE public.review_assignments a
    SET status = 'claimed', reviewer_id = v_me, claimed_at = now(), expires_at = now() + interval '45 minutes'
    WHERE a.id = (
      SELECT a2.id FROM public.review_assignments a2
      JOIN public.corpus_uploads u ON u.id = a2.upload_id
      WHERE a2.kind = 'double' AND a2.status = 'open' AND NOT u.is_trashed AND u.status <> 'failed'
        AND u.uploaded_by <> v_me AND a2.exclude_reviewer_id IS DISTINCT FROM v_me
        AND NOT EXISTS (SELECT 1 FROM public.case_reviews r
                        WHERE r.upload_id = a2.upload_id AND r.case_id = a2.case_id AND r.reviewer_id = v_me)
      ORDER BY a2.created_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING a.* INTO v_assignment;
  END IF;

  IF v_assignment.id IS NOT NULL THEN
    RETURN QUERY
    SELECT 'assigned'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate, 1,
           jsonb_build_array(jsonb_build_object('assignment_id', v_assignment.id, 'case_id', v_assignment.case_id))
    FROM public.corpus_uploads u
    LEFT JOIN private.contributor_review_quality() q ON q.user_id = u.uploaded_by
    WHERE u.id = v_assignment.upload_id;
    RETURN;
  END IF;

  -- 4. New archive: the contributor furthest behind their sample rate
  RETURN QUERY
  WITH busy AS (
    SELECT DISTINCT a.upload_id FROM public.review_assignments a
    WHERE a.kind = 'sample' AND a.status IN ('claimed', 'submitted')
  ),
  coverage AS (
    SELECT u.uploaded_by AS uid,
           count(*) AS total,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = u.id)) AS reviewed
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.status <> 'failed' AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
    GROUP BY u.uploaded_by
  ),
  candidates AS (
    SELECT u.id, u.uploaded_by, (u.format_version = 'r12.1-zip/1') AS is_r12 FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.status <> 'failed' AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
      AND u.id NOT IN (SELECT b.upload_id FROM busy b)
      AND NOT EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM public.review_skips s WHERE s.upload_id = u.id AND s.reviewer_id = v_me)
  ),
  calibrating AS (
    -- Contributors still short of the 10 reviewed cases a tier needs, most R12 data first;
    -- one of the top three at random so the reviewer cannot tell whose archive comes next.
    SELECT rc.user_id AS uid
    FROM private.review_calibration() rc
    WHERE rc.needed > 0 AND rc.user_id <> v_me
      AND EXISTS (SELECT 1 FROM candidates cd WHERE cd.uploaded_by = rc.user_id AND cd.is_r12)
    ORDER BY rc.r12_archives DESC
    LIMIT 3
  ),
  calib_pick AS (
    SELECT cb.uid, qq.tier, qq.sample_rate, true AS r12_only
    FROM calibrating cb
    JOIN private.contributor_review_quality() qq ON qq.user_id = cb.uid
    ORDER BY random()
    LIMIT 1
  ),
  coverage_pick AS (
    SELECT c.uid, qq.tier, qq.sample_rate, false AS r12_only
    FROM coverage c
    JOIN private.contributor_review_quality() qq ON qq.user_id = c.uid
    WHERE EXISTS (SELECT 1 FROM candidates cd WHERE cd.uploaded_by = c.uid)
      AND NOT EXISTS (SELECT 1 FROM calib_pick)
    ORDER BY c.reviewed::NUMERIC / GREATEST(c.total * qq.sample_rate, 1) ASC, random()
    LIMIT 1
  ),
  picked AS (
    SELECT * FROM calib_pick
    UNION ALL
    SELECT * FROM coverage_pick
  )
  SELECT 'sample'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, pk.tier, pk.sample_rate,
         CASE WHEN pk.tier IN ('new', 'at_risk') THEN 3 ELSE 2 END,
         NULL::JSONB
  FROM picked pk
  JOIN candidates cd ON cd.uploaded_by = pk.uid AND (cd.is_r12 OR NOT pk.r12_only)
  JOIN public.corpus_uploads u ON u.id = cd.id
  ORDER BY cd.is_r12 DESC, random()
  LIMIT 1;
END;
$function$;
REVOKE ALL ON FUNCTION public.next_review_task() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_review_task() TO authenticated;

-- From migration 20261222120000_unit_chat_membership.sql
-- Unit chat: only the people of a unit read and write it, and a message carries its sender's real
-- name (docs/decisions/0024). Before, any signed-in member could read every unit except the
-- chairmen's through the API, and send under any name. Safe to run twice.
SET lock_timeout = '3s';

-- CEO rights need the second sign-in step, like admin rights.
CREATE OR REPLACE FUNCTION private.is_current_user_ceo()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND (
          is_ceo = true
          OR lower(trim(position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman')
        )
    );
$$;

-- The same units as resolveUserChatUnits() in src/lib/workspaceChat.ts.
CREATE OR REPLACE FUNCTION private.can_use_chat_unit(p_unit_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT private.is_current_user_admin())
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p_unit_key IN (
          CASE WHEN COALESCE(NULLIF(lower(trim(p.department)), ''), 'operations') = 'operations'
               THEN 'unit:executive_operations'
               ELSE 'unit:dept_' || lower(trim(p.department)) END,
          'unit:owner:' || p.id::TEXT,
          'unit:owner:' || p.reports_to::TEXT
        )
    );
$$;
REVOKE ALL ON FUNCTION private.can_use_chat_unit(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_use_chat_unit(TEXT) TO authenticated, service_role;

DROP POLICY IF EXISTS "Authorized unit members read unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Authorized unit members read unit chat messages"
  ON public.unit_chat_messages FOR SELECT TO authenticated
  USING (private.can_use_chat_unit(unit_key));

DROP POLICY IF EXISTS "Authorized unit members send unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Authorized unit members send unit chat messages"
  ON public.unit_chat_messages FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = sender_id AND private.can_use_chat_unit(unit_key));

-- Who sent it, when, and what it answers come from the database, not from the browser.
CREATE OR REPLACE FUNCTION private.stamp_unit_chat_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reply TEXT;
BEGIN
  SELECT COALESCE(NULLIF(trim(p.full_name), ''), split_part(COALESCE(p.email, ''), '@', 1), 'Member'),
         p.avatar_url, COALESCE(NULLIF(trim(p.position_title), ''), 'Contributor')
  INTO NEW.sender_name, NEW.sender_avatar_url, NEW.sender_role_title
  FROM public.profiles p
  WHERE p.id = NEW.sender_id;
  IF NEW.reply_to_id IS NOT NULL THEN
    SELECT left(m.body, 140) INTO v_reply FROM public.unit_chat_messages m
    WHERE m.id = NEW.reply_to_id AND m.unit_key = NEW.unit_key;
    IF v_reply IS NULL THEN NEW.reply_to_id := NULL; END IF;
  END IF;
  NEW.reply_preview := v_reply;
  NEW.bump_count := 0;
  NEW.bumped_by := '{}';
  NEW.bumped_at := NULL;
  NEW.seen_by := ARRAY[NEW.sender_id];
  NEW.created_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.stamp_unit_chat_message() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_stamp
  BEFORE INSERT ON public.unit_chat_messages
  FOR EACH ROW EXECUTE FUNCTION private.stamp_unit_chat_message();

CREATE OR REPLACE FUNCTION public.bump_unit_chat_message(target_message_id uuid)
 RETURNS unit_chat_messages
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid UUID := (select auth.uid());
  v_row public.unit_chat_messages;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT *
  INTO v_row
  FROM public.unit_chat_messages
  WHERE id = target_message_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  IF NOT private.can_use_chat_unit(v_row.unit_key) THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  UPDATE public.unit_chat_messages
  SET
    bump_count = bump_count + 1,
    bumped_by = CASE
      WHEN v_uid = ANY(bumped_by) THEN bumped_by
      ELSE array_append(bumped_by, v_uid)
    END,
    bumped_at = now()
  WHERE id = target_message_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_unit_chat_seen(target_unit_key text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid UUID := (select auth.uid());
  v_updated INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;

  IF NOT private.can_use_chat_unit(target_unit_key) THEN
    RETURN 0;
  END IF;

  UPDATE public.unit_chat_messages
  SET seen_by = array_append(seen_by, v_uid)
  WHERE unit_key = target_unit_key
    AND sender_id <> v_uid
    AND NOT (v_uid = ANY(seen_by));

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$function$;

-- From migration 20261222130000_code_of_conduct.sql
-- Code of Conduct: the CEO publishes a text; every member reads it, gives a legal name and an
-- identity document, and signs before the workspace opens (docs/decisions/0025). Nothing is asked
-- until a first version is published. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.conduct_versions (
  version INTEGER PRIMARY KEY,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 160),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 100 AND 60000),
  body_sha256 TEXT NOT NULL,
  published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.conduct_signatures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL REFERENCES public.conduct_versions(version),
  body_sha256 TEXT NOT NULL,
  legal_name TEXT NOT NULL CHECK (char_length(legal_name) BETWEEN 3 AND 120),
  signature_path TEXT NOT NULL,
  id_kind TEXT NOT NULL CHECK (id_kind IN ('national_id', 'passport', 'birth_certificate', 'student_id', 'other')),
  id_paths TEXT[] NOT NULL CHECK (cardinality(id_paths) BETWEEN 1 AND 3),
  signed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, version)
);
CREATE INDEX IF NOT EXISTS idx_conduct_signatures_version ON public.conduct_signatures (version);

-- Who opened whose identity document, and when.
CREATE TABLE IF NOT EXISTS public.identity_access_log (
  id BIGSERIAL PRIMARY KEY,
  viewer_id UUID NOT NULL,
  member_id UUID NOT NULL,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_identity_access_log_viewer ON public.identity_access_log (viewer_id, member_id, opened_at DESC);

-- Reached only through the functions below.
ALTER TABLE public.conduct_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conduct_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_access_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conduct_versions, public.conduct_signatures, public.identity_access_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.identity_access_log_id_seq FROM PUBLIC, anon, authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('member-identity', 'member-identity', false, 10485760, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO UPDATE
SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION private.may_add_identity_file(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND p_name ~ ('^' || (SELECT auth.uid())::TEXT || '/[0-9a-f-]{36}\.(png|jpg|pdf)$')
    AND (SELECT count(*) FROM storage.objects o
         WHERE o.bucket_id = 'member-identity' AND o.name LIKE (SELECT auth.uid())::TEXT || '/%') < 20;
$$;

-- A CEO may read a member's files for five minutes after opening the record, which is logged.
CREATE OR REPLACE FUNCTION private.may_read_identity_file(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT private.is_current_user_ceo())
    AND EXISTS (
      SELECT 1 FROM public.identity_access_log l
      WHERE l.viewer_id = (SELECT auth.uid())
        AND l.member_id::TEXT = split_part(p_name, '/', 1)
        AND l.opened_at > now() - interval '5 minutes'
    );
$$;
REVOKE ALL ON FUNCTION private.may_add_identity_file(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.may_read_identity_file(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.may_add_identity_file(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.may_read_identity_file(TEXT) TO authenticated, service_role;

DROP POLICY IF EXISTS "Members add own identity files" ON storage.objects;
CREATE POLICY "Members add own identity files" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'member-identity' AND private.may_add_identity_file(name));
DROP POLICY IF EXISTS "CEO reads identity files after a logged open" ON storage.objects;
CREATE POLICY "CEO reads identity files after a logged open" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'member-identity' AND private.may_read_identity_file(name));

-- True while no text is published, or once this member has signed the current one.
CREATE OR REPLACE FUNCTION private.conduct_signed(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.conduct_versions)
    OR EXISTS (
      SELECT 1 FROM public.conduct_signatures s
      WHERE s.user_id = p_user AND s.version = (SELECT max(v.version) FROM public.conduct_versions v)
    );
$$;
REVOKE ALL ON FUNCTION private.conduct_signed(UUID) FROM PUBLIC, anon, authenticated;

-- What the caller still has to do. The text comes along when it must be signed, or on request.
CREATE OR REPLACE FUNCTION public.my_conduct(p_with_text BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now public.conduct_versions;
  v_mine public.conduct_signatures;
  v_required BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_now FROM public.conduct_versions ORDER BY version DESC LIMIT 1;
  IF v_now.version IS NULL THEN
    RETURN jsonb_build_object('required', false, 'version', NULL);
  END IF;
  SELECT * INTO v_mine FROM public.conduct_signatures WHERE user_id = v_uid ORDER BY version DESC LIMIT 1;
  v_required := v_mine.version IS DISTINCT FROM v_now.version;
  RETURN jsonb_build_object(
    'required', v_required,
    'version', v_now.version,
    'title', v_now.title,
    'body', CASE WHEN v_required OR p_with_text THEN v_now.body END,
    'published_at', v_now.published_at,
    'needs_identity', v_mine.id IS NULL,
    'signed_version', v_mine.version,
    'signed_at', v_mine.signed_at,
    'legal_name', v_mine.legal_name
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_conduct(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_conduct(BOOLEAN) TO authenticated;

-- Signs the current text. A member who gave an identity document before does not give it again.
CREATE OR REPLACE FUNCTION public.sign_conduct(
  p_version INTEGER, p_legal_name TEXT, p_signature_path TEXT, p_id_kind TEXT DEFAULT NULL, p_id_paths TEXT[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now public.conduct_versions;
  v_before public.conduct_signatures;
  v_name TEXT := regexp_replace(trim(COALESCE(p_legal_name, '')), '\s+', ' ', 'g');
  v_kind TEXT := p_id_kind;
  v_paths TEXT[] := p_id_paths;
  v_check TEXT[];
BEGIN
  IF v_uid IS NULL OR COALESCE(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
    RAISE EXCEPTION 'Enter the code from your authenticator app first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_now FROM public.conduct_versions ORDER BY version DESC LIMIT 1;
  IF v_now.version IS NULL OR v_now.version IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'The Code of Conduct has changed. Reload the page and read the new text' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) NOT BETWEEN 3 AND 120 THEN
    RAISE EXCEPTION 'Write your full name as it is on your document' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_before FROM public.conduct_signatures WHERE user_id = v_uid ORDER BY version DESC LIMIT 1;
  IF v_before.version = v_now.version THEN
    RETURN jsonb_build_object('signed_version', v_before.version, 'signed_at', v_before.signed_at);
  END IF;
  v_check := ARRAY[p_signature_path];
  IF v_before.id IS NULL THEN
    IF v_kind IS NULL OR COALESCE(cardinality(v_paths), 0) NOT BETWEEN 1 AND 3 THEN
      RAISE EXCEPTION 'Add a photo or PDF of your identity document' USING ERRCODE = '22023';
    END IF;
    v_check := v_check || v_paths;
  ELSE
    v_kind := v_before.id_kind;
    v_paths := v_before.id_paths;
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_check) f
    WHERE f IS NULL OR split_part(f, '/', 1) <> v_uid::TEXT
       OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'member-identity' AND o.name = f)
  ) THEN
    RAISE EXCEPTION 'A file did not arrive. Please try again' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.conduct_signatures (user_id, version, body_sha256, legal_name, signature_path, id_kind, id_paths)
  VALUES (v_uid, v_now.version, v_now.body_sha256, v_name, p_signature_path, v_kind, v_paths)
  ON CONFLICT (user_id, version) DO NOTHING;
  RETURN jsonb_build_object('signed_version', v_now.version, 'signed_at', now());
END;
$$;
REVOKE ALL ON FUNCTION public.sign_conduct(INTEGER, TEXT, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sign_conduct(INTEGER, TEXT, TEXT, TEXT, TEXT[]) TO authenticated;

-- A new version is a new row; earlier texts and signatures stay as they were.
CREATE OR REPLACE FUNCTION public.publish_conduct(p_title TEXT, p_body TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_version INTEGER;
  v_body TEXT := trim(COALESCE(p_body, ''));
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can publish the Code of Conduct' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_body) NOT BETWEEN 100 AND 60000 OR char_length(trim(COALESCE(p_title, ''))) NOT BETWEEN 3 AND 160 THEN
    RAISE EXCEPTION 'The text needs a title and 100 to 60,000 characters' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('publish_conduct'));
  IF v_body = (SELECT v.body FROM public.conduct_versions v ORDER BY v.version DESC LIMIT 1) THEN
    RAISE EXCEPTION 'This text is already published' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(max(v.version), 0) + 1 INTO v_version FROM public.conduct_versions v;
  INSERT INTO public.conduct_versions (version, title, body, body_sha256, published_by)
  VALUES (v_version, trim(p_title), v_body, encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), auth.uid());
  RETURN v_version;
END;
$$;
REVOKE ALL ON FUNCTION public.publish_conduct(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_conduct(TEXT, TEXT) TO authenticated;

-- The CEO opens a member's signed record; the opening is written down first.
CREATE OR REPLACE FUNCTION public.open_member_identity(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.conduct_signatures;
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can open identity documents' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM public.conduct_signatures WHERE user_id = p_user_id ORDER BY version DESC LIMIT 1;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'This member has not signed yet' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.identity_access_log (viewer_id, member_id) VALUES (auth.uid(), p_user_id);
  RETURN jsonb_build_object('legal_name', v_row.legal_name, 'id_kind', v_row.id_kind, 'id_paths', v_row.id_paths,
    'signature_path', v_row.signature_path, 'version', v_row.version, 'signed_at', v_row.signed_at);
END;
$$;
REVOKE ALL ON FUNCTION public.open_member_identity(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_member_identity(UUID) TO authenticated;

-- From migration 20261222140000_company_structure.sql
-- Company structure (docs/decisions/0025): every member joins without a position; the Chairman and
-- the CEOs place people, move them and dismiss them; the chat units follow from the positions.
-- Men report to men and women to women: a CEO, the chiefs, heads and staff each have a male and a
-- female side. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.org_positions (
  key TEXT PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{3,80}$'),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 80),
  level TEXT NOT NULL CHECK (level IN ('chairman', 'vice_chairman', 'director', 'ceo', 'chief', 'head', 'staff')),
  department TEXT CHECK (department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')),
  team TEXT CHECK (char_length(team) <= 60),
  single_seat BOOLEAN NOT NULL DEFAULT false,
  sort INTEGER NOT NULL DEFAULT 1000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT org_positions_department_by_level CHECK ((department IS NOT NULL) = (level IN ('chief', 'head', 'staff'))),
  -- These titles carry powers elsewhere (private.is_current_user_ceo), so no other position may use them.
  CONSTRAINT org_positions_reserved_titles CHECK (
    level IN ('chairman', 'ceo') OR lower(trim(title)) NOT IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman'))
);

INSERT INTO public.org_positions (key, title, level, department, team, single_seat, sort) VALUES
  ('chairman', 'Chairman', 'chairman', NULL, NULL, true, 10),
  ('vice_chairman', 'Vice Chairman', 'vice_chairman', NULL, NULL, true, 20),
  ('board_director', 'Board Director', 'director', NULL, NULL, false, 30),
  ('ceo', 'CEO', 'ceo', NULL, NULL, true, 40),
  ('operations_chief', 'Chief Operating Officer', 'chief', 'operations', NULL, true, 50),
  ('operations_head', 'Head of Operations', 'head', 'operations', NULL, true, 60),
  ('operations_llm_application_engineer', 'LLM Application Engineer', 'staff', 'operations', 'AI Engineer', false, 70),
  ('operations_ai_agent_engineer', 'AI Agent Engineer', 'staff', 'operations', 'AI Engineer', false, 80),
  ('operations_inference_serving_engineer', 'Inference & Serving Engineer', 'staff', 'operations', 'AI Engineer', false, 90),
  ('operations_ai_evaluation_engineer', 'AI Evaluation Engineer', 'staff', 'operations', 'AI Engineer', false, 100),
  ('operations_pre_training_engineer', 'Pre-training Engineer', 'staff', 'operations', 'ML Engineer', false, 110),
  ('operations_supervised_fine_tuning_engineer', 'Supervised Fine-Tuning Engineer', 'staff', 'operations', 'ML Engineer', false, 120),
  ('operations_rl_engineer', 'RL Engineer', 'staff', 'operations', 'ML Engineer', false, 130),
  ('operations_rl_researcher', 'RL Researcher', 'staff', 'operations', 'ML Engineer', false, 140),
  ('operations_model_optimization_engineer', 'Model Optimization Engineer', 'staff', 'operations', 'ML Engineer', false, 150),
  ('operations_backend_engineer', 'Backend Engineer', 'staff', 'operations', 'Software Engineer', false, 160),
  ('operations_frontend_engineer', 'Frontend Engineer', 'staff', 'operations', 'Software Engineer', false, 170),
  ('operations_desktop_app_engineer', 'Desktop App Engineer', 'staff', 'operations', 'Software Engineer', false, 180),
  ('operations_distributed_systems_engineer', 'Distributed Systems Engineer', 'staff', 'operations', 'Software Engineer', false, 190),
  ('operations_devops_infrastructure_engineer', 'DevOps & Infrastructure Engineer', 'staff', 'operations', 'Software Engineer', false, 200),
  ('operations_security_engineer', 'Security Engineer', 'staff', 'operations', 'Software Engineer', false, 210),
  ('operations_data_engineer', 'Data Engineer', 'staff', 'operations', 'Data Scientist', false, 220),
  ('operations_data_analyst', 'Data Analyst', 'staff', 'operations', 'Data Scientist', false, 230),
  ('operations_bangla_language_data_specialist', 'Bangla Language Data Specialist', 'staff', 'operations', 'Data Scientist', false, 240),
  ('operations_research_scientist', 'Research Scientist', 'staff', 'operations', 'AI Researcher', false, 250),
  ('operations_algorithms_optimization_researcher', 'Algorithms & Optimization Researcher', 'staff', 'operations', 'AI Researcher', false, 260),
  ('operations_benchmark_evaluation_researcher', 'Benchmark & Evaluation Researcher', 'staff', 'operations', 'AI Researcher', false, 270),
  ('operations_distributed_computing_researcher', 'Distributed Computing Researcher', 'staff', 'operations', 'AI Researcher', false, 280),
  ('marketing_chief', 'Chief Marketing Officer', 'chief', 'marketing', NULL, true, 290),
  ('marketing_head', 'Head of Marketing', 'head', 'marketing', NULL, true, 300),
  ('marketing_marketing_strategist', 'Marketing Strategist', 'staff', 'marketing', NULL, false, 310),
  ('marketing_content_writer_copywriter', 'Content Writer & Copywriter', 'staff', 'marketing', NULL, false, 320),
  ('marketing_video_editor_motion_designer', 'Video Editor & Motion Designer', 'staff', 'marketing', NULL, false, 330),
  ('marketing_graphic_brand_designer', 'Graphic & Brand Designer', 'staff', 'marketing', NULL, false, 340),
  ('marketing_social_media_manager', 'Social Media Manager', 'staff', 'marketing', NULL, false, 350),
  ('marketing_community_manager', 'Community Manager', 'staff', 'marketing', NULL, false, 360),
  ('marketing_seo_web_content_specialist', 'SEO & Web Content Specialist', 'staff', 'marketing', NULL, false, 370),
  ('marketing_developer_relations', 'Developer Relations', 'staff', 'marketing', NULL, false, 380),
  ('human_resources_chief', 'Chief Human Resources Officer', 'chief', 'human_resources', NULL, true, 390),
  ('human_resources_head', 'Head of Human Resources', 'head', 'human_resources', NULL, true, 400),
  ('human_resources_talent_acquisition_specialist', 'Talent Acquisition Specialist', 'staff', 'human_resources', NULL, false, 410),
  ('human_resources_onboarding_coordinator', 'Onboarding Coordinator', 'staff', 'human_resources', NULL, false, 420),
  ('human_resources_people_operations_specialist', 'People Operations Specialist', 'staff', 'human_resources', NULL, false, 430),
  ('human_resources_learning_development_coordinator', 'Learning & Development Coordinator', 'staff', 'human_resources', NULL, false, 440),
  ('human_resources_team_engagement_coordinator', 'Team Engagement Coordinator', 'staff', 'human_resources', NULL, false, 450),
  ('human_resources_hr_policy_compliance', 'HR Policy & Compliance', 'staff', 'human_resources', NULL, false, 460),
  ('finance_chief', 'Chief Financial Officer', 'chief', 'finance', NULL, true, 470),
  ('finance_head', 'Head of Finance', 'head', 'finance', NULL, true, 480),
  ('finance_accountant', 'Accountant', 'staff', 'finance', NULL, false, 490),
  ('finance_financial_analyst', 'Financial Analyst', 'staff', 'finance', NULL, false, 500),
  ('finance_budget_planning_analyst', 'Budget & Planning Analyst', 'staff', 'finance', NULL, false, 510),
  ('finance_grants_funding_specialist', 'Grants & Funding Specialist', 'staff', 'finance', NULL, false, 520),
  ('finance_finance_compliance_audit', 'Finance Compliance & Audit', 'staff', 'finance', NULL, false, 530),
  ('public_relations_chief', 'Chief Public Relations Officer', 'chief', 'public_relations', NULL, true, 540),
  ('public_relations_head', 'Head of Public Relations', 'head', 'public_relations', NULL, true, 550),
  ('public_relations_media_relations_specialist', 'Media Relations Specialist', 'staff', 'public_relations', NULL, false, 560),
  ('public_relations_government_relations_partnerships', 'Government Relations & Partnerships', 'staff', 'public_relations', NULL, false, 570),
  ('public_relations_events_exhibitions_coordinator', 'Events & Exhibitions Coordinator', 'staff', 'public_relations', NULL, false, 580),
  ('public_relations_communications_writer', 'Communications Writer', 'staff', 'public_relations', NULL, false, 590),
  ('public_relations_international_relations_coordinator', 'International Relations Coordinator', 'staff', 'public_relations', NULL, false, 600),
  ('public_relations_public_affairs_policy', 'Public Affairs & Policy', 'staff', 'public_relations', NULL, false, 610)
ON CONFLICT (key) DO NOTHING;

-- One row per member who has, or had, a place. No row means: joined, no position yet.
CREATE TABLE IF NOT EXISTS public.org_members (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  position_key TEXT REFERENCES public.org_positions(key),
  branch TEXT CHECK (branch IN ('male', 'female')),
  interim BOOLEAN NOT NULL DEFAULT false,
  single_seat BOOLEAN NOT NULL DEFAULT false,
  -- Was here before positions existed: keeps the old shared room until placed.
  old_room BOOLEAN NOT NULL DEFAULT false,
  dismissed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT org_members_dismissed_has_no_position CHECK (dismissed_at IS NULL OR position_key IS NULL)
);
-- One Chairman, one CEO and one interim CEO per side, one chief and one head per department and side.
CREATE UNIQUE INDEX IF NOT EXISTS idx_org_members_single_seat
  ON public.org_members (position_key, COALESCE(branch, ''), interim) WHERE single_seat AND position_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_org_members_position ON public.org_members (position_key, branch);

CREATE TABLE IF NOT EXISTS public.org_events (
  id BIGSERIAL PRIMARY KEY,
  member_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_id UUID,
  action TEXT NOT NULL CHECK (action IN ('placed', 'removed', 'dismissed', 'reinstated')),
  detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_org_events_member ON public.org_events (member_id, created_at DESC);

ALTER TABLE public.org_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.org_positions, public.org_members, public.org_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.org_events_id_seq FROM PUBLIC, anon, authenticated;

-- Everyone who is here today keeps the old room; the Chairman and the interim CEO keep their seats.
INSERT INTO public.org_members (user_id, old_room)
SELECT p.id, true FROM public.profiles p
WHERE NOT EXISTS (SELECT 1 FROM public.org_members)
ON CONFLICT (user_id) DO NOTHING;
UPDATE public.org_members m
SET position_key = CASE WHEN p.position_title = 'Chairman' THEN 'chairman' ELSE 'ceo' END,
    branch = CASE WHEN p.position_title = 'Chairman' THEN NULL ELSE 'male' END,
    interim = p.position_title = 'Interim CEO', single_seat = true
FROM public.profiles p
WHERE p.id = m.user_id AND m.old_room AND m.position_key IS NULL AND p.is_ceo
  AND p.position_title IN ('Chairman', 'Interim CEO')
  AND NOT EXISTS (SELECT 1 FROM public.org_events);

-- "Contributor" is no longer a title: a member without a position is a Member.
ALTER TABLE public.profiles ALTER COLUMN position_title SET DEFAULT 'Member';
UPDATE public.profiles SET position_title = 'Member' WHERE position_title = 'Contributor';

CREATE OR REPLACE FUNCTION private.create_contributor_profile(p_id UUID, p_email TEXT, p_meta JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url, role, department, position_title, is_ceo)
  VALUES (
    p_id,
    p_email,
    COALESCE(NULLIF(trim(p_meta->>'full_name'), ''), split_part(p_email, '@', 1)),
    NULLIF(trim(p_meta->>'avatar_url'), ''),
    'contributor',
    'operations',
    'Member',
    false
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    avatar_url = COALESCE(NULLIF(trim(public.profiles.avatar_url), ''), NULLIF(trim(EXCLUDED.avatar_url), '')),
    updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION private.create_contributor_profile(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- Title, department and role change only through the functions below. An admin could write
-- "Interim CEO" into a profile through the API before, and so give CEO powers away.
CREATE OR REPLACE FUNCTION private.guard_profile_structure()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.role := 'contributor';
    NEW.department := 'operations';
    NEW.position_title := 'Member';
    NEW.is_ceo := false;
    NEW.reports_to := NULL;
  ELSIF (NEW.role, NEW.department, NEW.position_title, NEW.is_ceo, NEW.reports_to)
        IS DISTINCT FROM (OLD.role, OLD.department, OLD.position_title, OLD.is_ceo, OLD.reports_to) THEN
    RAISE EXCEPTION 'Positions are changed on the People page' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_profiles_guard_structure
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.guard_profile_structure();

-- The rooms of one member. board: Chairman, Vice Chairman, directors, CEOs. ceo: a side's CEOs and
-- chiefs. dept: a side's chief, head and staff.
CREATE OR REPLACE FUNCTION private.org_unit_keys(p_user UUID)
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.unit_key
  FROM public.org_members m
  LEFT JOIN public.org_positions p ON p.key = m.position_key
  JOIN public.profiles pr ON pr.id = m.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN p.level IN ('chairman', 'vice_chairman', 'director', 'ceo') THEN 'org:board' END),
    (CASE WHEN p.level IN ('ceo', 'chief') THEN 'org:ceo:' || m.branch END),
    (CASE WHEN p.level IN ('chief', 'head', 'staff') THEN 'org:dept:' || p.department || ':' || m.branch END),
    (CASE WHEN m.old_room AND (m.position_key IS NULL OR pr.is_ceo) THEN 'unit:executive_operations' END)
  ) AS u(unit_key)
  WHERE m.user_id = p_user AND m.dismissed_at IS NULL AND u.unit_key IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION private.org_unit_keys(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.can_use_chat_unit(p_unit_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_unit_key IN (SELECT private.org_unit_keys((SELECT auth.uid())))
    AND private.conduct_signed((SELECT auth.uid()));
$$;
REVOKE ALL ON FUNCTION private.can_use_chat_unit(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_use_chat_unit(TEXT) TO authenticated, service_role;

UPDATE public.unit_chat_messages SET unit_key = 'org:board' WHERE unit_key = 'unit:chairman_wasif';

-- The caller's rooms, top first, each with its people.
CREATE OR REPLACE FUNCTION public.my_chat_units()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH mine AS (
    SELECT k AS unit_key FROM private.org_unit_keys((SELECT auth.uid())) k
    WHERE private.conduct_signed((SELECT auth.uid()))
  ), people AS (
    SELECT u.k AS unit_key, m.user_id, pr.avatar_url,
           COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.position_title AS title, m.interim,
           CASE p.level WHEN 'chairman' THEN 1 WHEN 'vice_chairman' THEN 2 WHEN 'director' THEN 3 WHEN 'ceo' THEN 4
                        WHEN 'chief' THEN 5 WHEN 'head' THEN 6 WHEN 'staff' THEN 7 ELSE 8 END AS rank
    FROM public.org_members m
    JOIN public.profiles pr ON pr.id = m.user_id
    LEFT JOIN public.org_positions p ON p.key = m.position_key
    CROSS JOIN LATERAL private.org_unit_keys(m.user_id) u(k)
    WHERE u.k IN (SELECT unit_key FROM mine)
  ), units AS (
    SELECT unit_key,
           jsonb_agg(jsonb_build_object('id', user_id, 'name', name, 'title', title, 'avatar_url', avatar_url)
                     ORDER BY rank, interim, name) AS members
    FROM people GROUP BY unit_key
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('unit_key', unit_key, 'members', members)
    ORDER BY CASE WHEN unit_key = 'org:board' THEN 1 WHEN unit_key LIKE 'org:ceo:%' THEN 2 WHEN unit_key LIKE 'org:dept:%' THEN 3 ELSE 4 END), '[]'::JSONB)
  FROM units;
$$;
REVOKE ALL ON FUNCTION public.my_chat_units() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_chat_units() TO authenticated;

-- Every position, and who holds it: the structure page.
CREATE OR REPLACE FUNCTION public.org_chart()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = auth.uid())
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = auth.uid() AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'can_manage', (SELECT private.is_current_user_ceo()),
    'positions', (SELECT jsonb_agg(jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level,
        'department', p.department, 'team', p.team, 'single_seat', p.single_seat) ORDER BY p.sort, p.title)
      FROM public.org_positions p),
    'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', m.user_id, 'name', COALESCE(NULLIF(trim(pr.full_name), ''), 'Member'),
        'avatar_url', pr.avatar_url, 'position_key', m.position_key, 'branch', m.branch, 'interim', m.interim)
        ORDER BY m.interim, pr.full_name), '[]'::JSONB)
      FROM public.org_members m JOIN public.profiles pr ON pr.id = m.user_id WHERE m.position_key IS NOT NULL)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.org_chart() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_chart() TO authenticated;

-- The people database: everyone who joined, for the Chairman and the CEOs.
CREATE OR REPLACE FUNCTION public.org_people(p_search TEXT DEFAULT '', p_filter TEXT DEFAULT 'all', p_limit INTEGER DEFAULT 50, p_offset INTEGER DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can open the people database' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH everyone AS (
      SELECT pr.id, COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)) AS name, pr.email, pr.avatar_url,
             pr.position_title AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim, m.dismissed_at,
             CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
             s.version AS signed_version, s.signed_at, s.legal_name
      FROM public.profiles pr
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN LATERAL (SELECT c.version, c.signed_at, c.legal_name FROM public.conduct_signatures c
                         WHERE c.user_id = pr.id ORDER BY c.version DESC LIMIT 1) s ON true
    ), found AS (
      SELECT * FROM everyone e
      WHERE (COALESCE(p_filter, 'all') = 'all' AND e.status <> 'dismissed' OR e.status = p_filter)
        AND (e.name ILIKE v_like OR e.email ILIKE v_like OR e.title ILIKE v_like OR e.legal_name ILIKE v_like)
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM found),
      'counts', (SELECT jsonb_build_object('waiting', count(*) FILTER (WHERE status = 'waiting'), 'placed', count(*) FILTER (WHERE status = 'placed'),
                   'dismissed', count(*) FILTER (WHERE status = 'dismissed'), 'all', count(*) FILTER (WHERE status <> 'dismissed')) FROM everyone),
      'conduct', (SELECT jsonb_build_object('version', v.version, 'title', v.title, 'body', v.body, 'published_at', v.published_at,
                   'signed', (SELECT count(*) FROM everyone e WHERE e.status <> 'dismissed' AND e.signed_version = v.version))
                 FROM public.conduct_versions v ORDER BY v.version DESC LIMIT 1),
      'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.joined_at DESC, f.id), '[]'::JSONB)
               FROM (SELECT * FROM found ORDER BY joined_at DESC, id
                     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) f)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.org_people(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_people(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.org_member_history(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can read this' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT COALESCE(jsonb_agg(to_jsonb(h)), '[]'::JSONB) FROM (
    SELECT e.id, e.action, e.detail, e.created_at, a.full_name AS actor
    FROM public.org_events e LEFT JOIN public.profiles a ON a.id = e.actor_id
    WHERE e.member_id = p_user_id ORDER BY e.id DESC LIMIT 30) h);
END;
$$;
REVOKE ALL ON FUNCTION public.org_member_history(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_member_history(UUID) TO authenticated;

-- Shared rules: only the Chairman and the CEOs act, never on themselves, and nobody but the
-- Chairman's own office moves the Chairman. Locks the member's row.
CREATE OR REPLACE FUNCTION private.org_begin_change(p_user UUID)
RETURNS public.org_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can change positions' USING ERRCODE = '42501';
  END IF;
  IF p_user = auth.uid() THEN
    RAISE EXCEPTION 'You cannot change your own position' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = p_user) THEN
    RAISE EXCEPTION 'No such member' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.org_members (user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_row FROM public.org_members WHERE user_id = p_user FOR UPDATE;
  IF v_row.position_key = 'chairman' THEN
    RAISE EXCEPTION 'The Chairman''s position cannot be changed here' USING ERRCODE = '42501';
  END IF;
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION private.org_begin_change(UUID) FROM PUBLIC, anon, authenticated;

-- Places a member, or with p_position_key NULL takes the position away.
CREATE OR REPLACE FUNCTION public.set_member_position(p_user_id UUID, p_position_key TEXT, p_branch TEXT DEFAULT NULL, p_interim BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
  v_pos public.org_positions;
  v_title TEXT := 'Member';
  v_branch TEXT := p_branch;
  v_interim BOOLEAN := COALESCE(p_interim, false);
  v_leads BOOLEAN;
BEGIN
  v_row := private.org_begin_change(p_user_id);
  IF v_row.dismissed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This member was dismissed. Bring them back first' USING ERRCODE = '22023';
  END IF;
  IF p_position_key IS NULL THEN
    v_branch := NULL;
    v_interim := false;
  ELSE
    SELECT * INTO v_pos FROM public.org_positions WHERE key = p_position_key;
    IF v_pos.key IS NULL THEN
      RAISE EXCEPTION 'No such position' USING ERRCODE = 'P0002';
    END IF;
    IF NOT private.conduct_signed(p_user_id) THEN
      RAISE EXCEPTION 'This member has not signed the Code of Conduct yet' USING ERRCODE = '22023';
    END IF;
    IF v_pos.level IN ('chairman', 'vice_chairman', 'director') THEN
      v_branch := NULL;
    ELSIF v_branch IS NULL OR v_branch NOT IN ('male', 'female') THEN
      RAISE EXCEPTION 'Choose the male or the female side' USING ERRCODE = '22023';
    END IF;
    IF v_interim AND v_pos.level <> 'ceo' THEN
      RAISE EXCEPTION 'Only a CEO can be interim' USING ERRCODE = '22023';
    END IF;
    v_title := CASE WHEN v_interim THEN 'Interim ' ELSE '' END || v_pos.title;
  END IF;
  v_leads := COALESCE(v_pos.level IN ('chairman', 'ceo'), false);

  BEGIN
    UPDATE public.org_members
    SET position_key = p_position_key, branch = v_branch, interim = v_interim, single_seat = COALESCE(v_pos.single_seat, false), updated_at = now()
    WHERE user_id = p_user_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Someone already holds this position. Remove them from it first' USING ERRCODE = '23505';
  END;
  UPDATE public.profiles
  SET position_title = v_title,
      department = COALESCE(v_pos.department, department),
      -- The Chairman and the CEOs run the workspace; those powers end with the position.
      role = CASE WHEN v_leads THEN 'admin' WHEN is_ceo THEN 'contributor' ELSE role END,
      is_ceo = v_leads
  WHERE id = p_user_id;
  INSERT INTO public.org_events (member_id, actor_id, action, detail)
  VALUES (p_user_id, auth.uid(), CASE WHEN p_position_key IS NULL THEN 'removed' ELSE 'placed' END, v_title || COALESCE(' (' || v_branch || ')', ''));
  PERFORM public.record_user_notifications(ARRAY[p_user_id], 'position',
    CASE WHEN p_position_key IS NULL THEN 'Your position has changed' ELSE 'You are now ' || v_title END,
    CASE WHEN p_position_key IS NULL THEN 'You have no position at the moment.' ELSE 'Your unit is waiting for you in Chat.' END,
    '/#chat', NULL, 0);
  RETURN jsonb_build_object('user_id', p_user_id, 'title', v_title);
END;
$$;
REVOKE ALL ON FUNCTION public.set_member_position(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_position(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

-- Dismissal: no position, no powers, no session, no API key, no sign-in. Nothing they made is deleted.
CREATE OR REPLACE FUNCTION public.dismiss_member(p_user_id UUID, p_reason TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
BEGIN
  v_row := private.org_begin_change(p_user_id);
  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'Write the reason' USING ERRCODE = '22023';
  END IF;
  IF v_row.dismissed_at IS NOT NULL THEN
    RETURN;
  END IF;
  UPDATE public.org_members
  SET position_key = NULL, branch = NULL, interim = false, single_seat = false, dismissed_at = now(), updated_at = now()
  WHERE user_id = p_user_id;
  UPDATE public.profiles SET position_title = 'Member', role = 'contributor', is_ceo = false WHERE id = p_user_id;
  UPDATE public.cli_api_keys SET is_active = false WHERE created_by = p_user_id AND is_active;
  UPDATE auth.users SET banned_until = TIMESTAMPTZ '2999-01-01 00:00:00+00', updated_at = now() WHERE id = p_user_id;
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
  INSERT INTO public.org_events (member_id, actor_id, action, detail) VALUES (p_user_id, auth.uid(), 'dismissed', left(trim(p_reason), 500));
END;
$$;
REVOKE ALL ON FUNCTION public.dismiss_member(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_member(UUID, TEXT) TO authenticated;

-- Lets a dismissed member sign in again, without a position; API keys stay off.
CREATE OR REPLACE FUNCTION public.reinstate_member(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
BEGIN
  v_row := private.org_begin_change(p_user_id);
  IF v_row.dismissed_at IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.org_members SET dismissed_at = NULL, updated_at = now() WHERE user_id = p_user_id;
  UPDATE auth.users SET banned_until = NULL, updated_at = now() WHERE id = p_user_id;
  INSERT INTO public.org_events (member_id, actor_id, action) VALUES (p_user_id, auth.uid(), 'reinstated');
END;
$$;
REVOKE ALL ON FUNCTION public.reinstate_member(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reinstate_member(UUID) TO authenticated;

-- A new specific position in a department.
CREATE OR REPLACE FUNCTION public.add_org_position(p_department TEXT, p_title TEXT, p_team TEXT DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_title TEXT := regexp_replace(trim(COALESCE(p_title, '')), '\s+', ' ', 'g');
  v_key TEXT;
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can add positions' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_title) NOT BETWEEN 3 AND 80 THEN
    RAISE EXCEPTION 'A position title has 3 to 80 characters' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.org_positions p WHERE lower(p.title) = lower(v_title) AND (p.department = p_department OR p.level <> 'staff'))
     OR lower(v_title) IN ('chief executive officer', 'interim ceo') THEN
    RAISE EXCEPTION 'This position already exists' USING ERRCODE = '23505';
  END IF;
  v_key := 'custom_' || replace(gen_random_uuid()::TEXT, '-', '');
  INSERT INTO public.org_positions (key, title, level, department, team)
  VALUES (v_key, v_title, 'staff', p_department, NULLIF(trim(COALESCE(p_team, '')), ''));
  RETURN v_key;
END;
$$;
REVOKE ALL ON FUNCTION public.add_org_position(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_org_position(TEXT, TEXT, TEXT) TO authenticated;

-- A dismissed member leaves the department list.
CREATE OR REPLACE FUNCTION public.get_department_members(target_department TEXT DEFAULT NULL)
RETURNS TABLE(id UUID, full_name TEXT, email TEXT, avatar_url TEXT, role TEXT, department TEXT, position_title TEXT, is_ceo BOOLEAN, reports_to UUID, created_at TIMESTAMPTZ)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_is_ceo BOOLEAN := (SELECT private.is_current_user_ceo());
  v_is_admin BOOLEAN := (SELECT private.is_current_user_admin());
  v_assigned_dept TEXT := (SELECT private.current_user_department());
  v_effective_dept TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF v_is_ceo THEN
    v_effective_dept := COALESCE(NULLIF(lower(trim(target_department)), ''), v_assigned_dept);
  ELSE
    v_effective_dept := v_assigned_dept;
  END IF;

  RETURN QUERY
  SELECT p.id, p.full_name, CASE WHEN v_is_ceo OR v_is_admin OR p.id = v_uid THEN p.email ELSE NULL END,
         p.avatar_url, p.role, p.department, p.position_title, p.is_ceo, p.reports_to, p.created_at
  FROM public.profiles p
  WHERE p.department = v_effective_dept
    AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.id AND m.dismissed_at IS NOT NULL)
  ORDER BY p.is_ceo DESC, (p.role = 'admin') DESC, p.created_at ASC;
END;
$$;

-- From migration 20261222150000_chief_approvals.sql
-- A chief approves the work and the leave of their own unit: the head and staff of the same
-- department and side (docs/decisions/0025). A chief's own requests go to the CEO. The reviewer
-- changes the status only; names, departments and reviewers come from the database. Safe to run twice.
SET lock_timeout = '3s';

-- True when the caller is the chief of this member's unit. Uses today's positions, not the
-- department written on a request.
CREATE OR REPLACE FUNCTION private.leads_member(p_member TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND EXISTS (
      SELECT 1
      FROM public.org_members c
      JOIN public.org_positions cp ON cp.key = c.position_key AND cp.level = 'chief'
      JOIN public.org_members m ON m.branch = c.branch AND m.user_id::TEXT = lower(p_member)
      JOIN public.org_positions mp ON mp.key = m.position_key AND mp.department = cp.department AND mp.level IN ('head', 'staff')
      WHERE c.user_id = (SELECT auth.uid())
    )
    AND private.conduct_signed((SELECT auth.uid()));
$$;
REVOKE ALL ON FUNCTION private.leads_member(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.leads_member(TEXT) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users read own work tasks or CEO/dept admins read scoped" ON public.work_tasks;
DROP POLICY IF EXISTS "Members read own work tasks, chiefs their unit, CEO all" ON public.work_tasks;
CREATE POLICY "Members read own work tasks, chiefs their unit, CEO all" ON public.work_tasks FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = submitted_by OR (SELECT private.is_current_user_ceo()) OR private.leads_member(submitted_by::TEXT));
DROP POLICY IF EXISTS "CEO or dept admins review work tasks" ON public.work_tasks;
DROP POLICY IF EXISTS "Chiefs review their unit's work tasks, CEO all" ON public.work_tasks;
CREATE POLICY "Chiefs review their unit's work tasks, CEO all" ON public.work_tasks FOR UPDATE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR private.leads_member(submitted_by::TEXT))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR private.leads_member(submitted_by::TEXT));

DROP POLICY IF EXISTS "Users read own leave requests or CEO/dept admins read scoped" ON public.work_leave_requests;
DROP POLICY IF EXISTS "Members read own leave, chiefs their unit, CEO all" ON public.work_leave_requests;
CREATE POLICY "Members read own leave, chiefs their unit, CEO all" ON public.work_leave_requests FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = requester_id OR (SELECT private.is_current_user_ceo()) OR private.leads_member(requester_id::TEXT));
DROP POLICY IF EXISTS "CEO/dept admins review leave requests or requester cancels" ON public.work_leave_requests;
DROP POLICY IF EXISTS "Chiefs decide their unit's leave, CEO all, requester cancels" ON public.work_leave_requests;
CREATE POLICY "Chiefs decide their unit's leave, CEO all, requester cancels" ON public.work_leave_requests FOR UPDATE TO authenticated
  USING (
    (SELECT private.is_current_user_ceo())
    OR (status = 'pending' AND ((SELECT auth.uid()) = requester_id OR private.leads_member(requester_id::TEXT)))
  )
  WITH CHECK (
    (SELECT private.is_current_user_ceo())
    OR ((SELECT auth.uid()) = requester_id AND status = 'cancelled')
    OR (status IN ('approved', 'declined') AND private.leads_member(requester_id::TEXT))
  );

DROP POLICY IF EXISTS "Chiefs read their unit's work attachments" ON storage.objects;
CREATE POLICY "Chiefs read their unit's work attachments" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'work-attachments' AND private.leads_member((storage.foldername(name))[1]));

-- Name and department of a new request; and on a review, only the status is taken from the browser.
CREATE OR REPLACE FUNCTION private.stamp_work_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_status TEXT := NEW.status;
  v_name TEXT;
  v_department TEXT;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT COALESCE(NULLIF(trim(p.full_name), ''), 'Member'), p.department INTO v_name, v_department
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid());
    NEW.department_id := COALESCE(v_department, 'operations');
    IF TG_TABLE_NAME = 'work_tasks' THEN
      NEW.submitter_name := COALESCE(v_name, 'Member');
    ELSE
      NEW.requester_name := COALESCE(v_name, 'Member');
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  NEW := OLD;
  NEW.status := v_status;
  IF v_status <> 'cancelled' THEN
    NEW.reviewed_by := auth.uid();
    NEW.reviewed_at := now();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_work_tasks_stamp BEFORE INSERT OR UPDATE ON public.work_tasks
  FOR EACH ROW EXECUTE FUNCTION private.stamp_work_request();
CREATE OR REPLACE TRIGGER trg_work_leave_requests_stamp BEFORE INSERT OR UPDATE ON public.work_leave_requests
  FOR EACH ROW EXECUTE FUNCTION private.stamp_work_request();

-- Who decides for this member: the chief of the unit, or the side's CEO for a chief or an empty chief's seat.
CREATE OR REPLACE FUNCTION private.org_approver(p_user UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT a.user_id
  FROM public.org_members m
  JOIN public.org_positions mp ON mp.key = m.position_key AND mp.level IN ('chief', 'head', 'staff')
  JOIN public.org_members a ON a.branch = m.branch AND a.user_id <> m.user_id
  JOIN public.org_positions ap ON ap.key = a.position_key
    AND (ap.level = 'ceo' OR (ap.level = 'chief' AND mp.level <> 'chief' AND ap.department = mp.department))
  WHERE m.user_id = p_user
  ORDER BY (ap.level = 'chief') DESC, a.interim
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION private.org_approver(UUID) FROM PUBLIC, anon, authenticated;

-- Tells the approver about a new request, and the member about the decision.
CREATE OR REPLACE FUNCTION private.notify_work_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row JSONB := to_jsonb(NEW);
  v_task BOOLEAN := TG_TABLE_NAME = 'work_tasks';
  v_member UUID := COALESCE(v_row ->> 'submitted_by', v_row ->> 'requester_id')::UUID;
  v_name TEXT := COALESCE(v_row ->> 'submitter_name', v_row ->> 'requester_name');
  v_approver UUID;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_approver := private.org_approver(v_member);
    IF v_approver IS NOT NULL THEN
      PERFORM public.record_user_notifications(ARRAY[v_approver], 'work',
        v_name || CASE WHEN v_task THEN ' submitted work' ELSE ' asked for leave' END,
        CASE WHEN v_task THEN left(v_row ->> 'notes', 200) ELSE (v_row ->> 'start_date') || ' to ' || (v_row ->> 'end_date') END, '/#work', NULL, 0);
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'declined', 'accepted', 'needs_revision')
        AND NEW.reviewed_by IS DISTINCT FROM v_member THEN
    PERFORM public.record_user_notifications(ARRAY[v_member], 'work',
      CASE NEW.status WHEN 'approved' THEN 'Your leave is approved' WHEN 'declined' THEN 'Your leave is declined'
                      WHEN 'accepted' THEN 'Your work is accepted' ELSE 'Your work needs changes' END, '', '/#work', NULL, 0);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_work_request() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_work_tasks_notify AFTER INSERT OR UPDATE OF status ON public.work_tasks
  FOR EACH ROW EXECUTE FUNCTION private.notify_work_request();
CREATE OR REPLACE TRIGGER trg_work_leave_requests_notify AFTER INSERT OR UPDATE OF status ON public.work_leave_requests
  FOR EACH ROW EXECUTE FUNCTION private.notify_work_request();

-- From migration 20261222160000_plain_member.sql
-- A plain "Member" position (docs/decisions/0025): for someone whose place is not known yet. It has a
-- side but no department, so the side's CEO leads them. Each department also gets a member position
-- without a specific job; that department's chief leads those. Safe to run twice.
SET lock_timeout = '3s';

ALTER TABLE public.org_positions DROP CONSTRAINT IF EXISTS org_positions_level_check;
ALTER TABLE public.org_positions ADD CONSTRAINT org_positions_level_check
  CHECK (level IN ('chairman', 'vice_chairman', 'director', 'ceo', 'chief', 'head', 'staff', 'member'));

INSERT INTO public.org_positions (key, title, level, department, sort) VALUES
  ('member', 'Member', 'member', NULL, 45),
  ('operations_member', 'Operations Member', 'staff', 'operations', 65),
  ('marketing_member', 'Marketing Member', 'staff', 'marketing', 305),
  ('human_resources_member', 'Human Resources Member', 'staff', 'human_resources', 405),
  ('finance_member', 'Finance Member', 'staff', 'finance', 485),
  ('public_relations_member', 'Public Relations Member', 'staff', 'public_relations', 555)
ON CONFLICT (key) DO NOTHING;

-- New room org:members:<side>: the side's members without a department, with their CEO.
CREATE OR REPLACE FUNCTION private.org_unit_keys(p_user UUID)
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.unit_key
  FROM public.org_members m
  LEFT JOIN public.org_positions p ON p.key = m.position_key
  JOIN public.profiles pr ON pr.id = m.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN p.level IN ('chairman', 'vice_chairman', 'director', 'ceo') THEN 'org:board' END),
    (CASE WHEN p.level IN ('ceo', 'chief') THEN 'org:ceo:' || m.branch END),
    (CASE WHEN p.level IN ('chief', 'head', 'staff') THEN 'org:dept:' || p.department || ':' || m.branch END),
    (CASE WHEN p.level IN ('ceo', 'member') THEN 'org:members:' || m.branch END),
    (CASE WHEN m.old_room AND (m.position_key IS NULL OR pr.is_ceo) THEN 'unit:executive_operations' END)
  ) AS u(unit_key)
  WHERE m.user_id = p_user AND m.dismissed_at IS NULL AND u.unit_key IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.my_chat_units()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH mine AS (
    SELECT k AS unit_key FROM private.org_unit_keys((SELECT auth.uid())) k
    WHERE private.conduct_signed((SELECT auth.uid()))
  ), people AS (
    SELECT u.k AS unit_key, m.user_id, pr.avatar_url,
           COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.position_title AS title, m.interim,
           CASE p.level WHEN 'chairman' THEN 1 WHEN 'vice_chairman' THEN 2 WHEN 'director' THEN 3 WHEN 'ceo' THEN 4
                        WHEN 'chief' THEN 5 WHEN 'head' THEN 6 WHEN 'staff' THEN 7 ELSE 8 END AS rank
    FROM public.org_members m
    JOIN public.profiles pr ON pr.id = m.user_id
    LEFT JOIN public.org_positions p ON p.key = m.position_key
    CROSS JOIN LATERAL private.org_unit_keys(m.user_id) u(k)
    WHERE u.k IN (SELECT unit_key FROM mine)
  ), units AS (
    SELECT unit_key,
           jsonb_agg(jsonb_build_object('id', user_id, 'name', name, 'title', title, 'avatar_url', avatar_url)
                     ORDER BY rank, interim, name) AS members
    FROM people GROUP BY unit_key
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('unit_key', unit_key, 'members', members)
    ORDER BY CASE WHEN unit_key = 'org:board' THEN 1 WHEN unit_key LIKE 'org:ceo:%' THEN 2 WHEN unit_key LIKE 'org:dept:%' THEN 3 WHEN unit_key LIKE 'org:members:%' THEN 4 ELSE 5 END), '[]'::JSONB)
  FROM units;
$$;

-- A member without a department has a status of their own, so the CEO finds them again.
CREATE OR REPLACE FUNCTION public.org_people(p_search TEXT DEFAULT '', p_filter TEXT DEFAULT 'all', p_limit INTEGER DEFAULT 50, p_offset INTEGER DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can open the people database' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH everyone AS (
      SELECT pr.id, COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)) AS name, pr.email, pr.avatar_url,
             pr.position_title AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim, m.dismissed_at,
             CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
             s.version AS signed_version, s.signed_at, s.legal_name
      FROM public.profiles pr
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN LATERAL (SELECT c.version, c.signed_at, c.legal_name FROM public.conduct_signatures c
                         WHERE c.user_id = pr.id ORDER BY c.version DESC LIMIT 1) s ON true
    ), found AS (
      SELECT * FROM everyone e
      WHERE (COALESCE(p_filter, 'all') = 'all' AND e.status <> 'dismissed' OR e.status = p_filter)
        AND (e.name ILIKE v_like OR e.email ILIKE v_like OR e.title ILIKE v_like OR e.legal_name ILIKE v_like)
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM found),
      'counts', (SELECT jsonb_build_object('waiting', count(*) FILTER (WHERE status = 'waiting'), 'member', count(*) FILTER (WHERE status = 'member'), 'placed', count(*) FILTER (WHERE status = 'placed'),
                   'dismissed', count(*) FILTER (WHERE status = 'dismissed'), 'all', count(*) FILTER (WHERE status <> 'dismissed')) FROM everyone),
      'conduct', (SELECT jsonb_build_object('version', v.version, 'title', v.title, 'body', v.body, 'published_at', v.published_at,
                   'signed', (SELECT count(*) FROM everyone e WHERE e.status <> 'dismissed' AND e.signed_version = v.version))
                 FROM public.conduct_versions v ORDER BY v.version DESC LIMIT 1),
      'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.joined_at DESC, f.id), '[]'::JSONB)
               FROM (SELECT * FROM found ORDER BY joined_at DESC, id
                     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) f)
    )
  );
END;
$$;

-- Whoever is in no department goes back to the default one in the profile.
CREATE OR REPLACE FUNCTION public.set_member_position(p_user_id UUID, p_position_key TEXT, p_branch TEXT DEFAULT NULL, p_interim BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
  v_pos public.org_positions;
  v_title TEXT := 'Member';
  v_branch TEXT := p_branch;
  v_interim BOOLEAN := COALESCE(p_interim, false);
  v_leads BOOLEAN;
BEGIN
  v_row := private.org_begin_change(p_user_id);
  IF v_row.dismissed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This member was dismissed. Bring them back first' USING ERRCODE = '22023';
  END IF;
  IF p_position_key IS NULL THEN
    v_branch := NULL;
    v_interim := false;
  ELSE
    SELECT * INTO v_pos FROM public.org_positions WHERE key = p_position_key;
    IF v_pos.key IS NULL THEN
      RAISE EXCEPTION 'No such position' USING ERRCODE = 'P0002';
    END IF;
    IF NOT private.conduct_signed(p_user_id) THEN
      RAISE EXCEPTION 'This member has not signed the Code of Conduct yet' USING ERRCODE = '22023';
    END IF;
    IF v_pos.level IN ('chairman', 'vice_chairman', 'director') THEN
      v_branch := NULL;
    ELSIF v_branch IS NULL OR v_branch NOT IN ('male', 'female') THEN
      RAISE EXCEPTION 'Choose the male or the female side' USING ERRCODE = '22023';
    END IF;
    IF v_interim AND v_pos.level <> 'ceo' THEN
      RAISE EXCEPTION 'Only a CEO can be interim' USING ERRCODE = '22023';
    END IF;
    v_title := CASE WHEN v_interim THEN 'Interim ' ELSE '' END || v_pos.title;
  END IF;
  v_leads := COALESCE(v_pos.level IN ('chairman', 'ceo'), false);

  BEGIN
    UPDATE public.org_members
    SET position_key = p_position_key, branch = v_branch, interim = v_interim, single_seat = COALESCE(v_pos.single_seat, false), updated_at = now()
    WHERE user_id = p_user_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Someone already holds this position. Remove them from it first' USING ERRCODE = '23505';
  END;
  UPDATE public.profiles
  SET position_title = v_title,
      department = CASE WHEN v_pos.key IS NULL OR v_pos.level = 'member' THEN 'operations' ELSE COALESCE(v_pos.department, department) END,
      -- The Chairman and the CEOs run the workspace; those powers end with the position.
      role = CASE WHEN v_leads THEN 'admin' WHEN is_ceo THEN 'contributor' ELSE role END,
      is_ceo = v_leads
  WHERE id = p_user_id;
  INSERT INTO public.org_events (member_id, actor_id, action, detail)
  VALUES (p_user_id, auth.uid(), CASE WHEN p_position_key IS NULL THEN 'removed' ELSE 'placed' END, v_title || COALESCE(' (' || v_branch || ')', ''));
  PERFORM public.record_user_notifications(ARRAY[p_user_id], 'position',
    CASE WHEN p_position_key IS NULL THEN 'Your position has changed' WHEN v_pos.level = 'member' OR v_pos.key LIKE '%\_member' THEN 'You are now a ' || v_title ELSE 'You are now ' || v_title END,
    CASE WHEN p_position_key IS NULL THEN 'You have no position at the moment.' ELSE 'Your unit is waiting for you in Chat.' END,
    '/#chat', NULL, 0);
  RETURN jsonb_build_object('user_id', p_user_id, 'title', v_title);
END;
$$;

-- The side's CEO decides for a member without a department.
CREATE OR REPLACE FUNCTION private.org_approver(p_user UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT a.user_id
  FROM public.org_members m
  JOIN public.org_positions mp ON mp.key = m.position_key AND mp.level IN ('chief', 'head', 'staff', 'member')
  JOIN public.org_members a ON a.branch = m.branch AND a.user_id <> m.user_id
  JOIN public.org_positions ap ON ap.key = a.position_key
    AND (ap.level = 'ceo' OR (ap.level = 'chief' AND mp.level <> 'chief' AND ap.department = mp.department))
  WHERE m.user_id = p_user
  ORDER BY (ap.level = 'chief') DESC, a.interim
  LIMIT 1;
$$;

-- They are on no department's list either.
CREATE OR REPLACE FUNCTION public.get_department_members(target_department TEXT DEFAULT NULL)
RETURNS TABLE(id UUID, full_name TEXT, email TEXT, avatar_url TEXT, role TEXT, department TEXT, position_title TEXT, is_ceo BOOLEAN, reports_to UUID, created_at TIMESTAMPTZ)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_is_ceo BOOLEAN := (SELECT private.is_current_user_ceo());
  v_is_admin BOOLEAN := (SELECT private.is_current_user_admin());
  v_assigned_dept TEXT := (SELECT private.current_user_department());
  v_effective_dept TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF v_is_ceo THEN
    v_effective_dept := COALESCE(NULLIF(lower(trim(target_department)), ''), v_assigned_dept);
  ELSE
    v_effective_dept := v_assigned_dept;
  END IF;

  RETURN QUERY
  SELECT p.id, p.full_name, CASE WHEN v_is_ceo OR v_is_admin OR p.id = v_uid THEN p.email ELSE NULL END,
         p.avatar_url, p.role, p.department, p.position_title, p.is_ceo, p.reports_to, p.created_at
  FROM public.profiles p
  WHERE p.department = v_effective_dept
    AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.id AND (m.dismissed_at IS NOT NULL OR (m.position_key = 'member' AND p.id <> v_uid)))
  ORDER BY p.is_ceo DESC, (p.role = 'admin') DESC, p.created_at ASC;
END;
$$;

-- The caller's own position; NULL while they wait for one.
CREATE OR REPLACE FUNCTION public.my_position()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level, 'department', p.department, 'branch', m.branch)
  FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key
  WHERE m.user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_position() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_position() TO authenticated;

-- From migration 20261222170000_many_members.sql
-- Many members at once (docs/decisions/0026): the reads every open page makes cost the same with
-- 5,000 members as with 20. Measured with scripts/local-staging/workspace-load.sh. Safe to run twice.
SET lock_timeout = '3s';

-- 1. Work and leave. The rule asked "is the caller this member's chief?" once per stored row; with
-- 100,000 tasks one page took over 30 seconds. Now the chief's people are looked up once per query.
CREATE OR REPLACE FUNCTION private.led_member_ids()
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(m.user_id), '{}')
  FROM public.org_members c
  JOIN public.org_positions cp ON cp.key = c.position_key AND cp.level = 'chief'
  JOIN public.org_members m ON m.branch = c.branch
  JOIN public.org_positions mp ON mp.key = m.position_key AND mp.department = cp.department AND mp.level IN ('head', 'staff')
  WHERE c.user_id = (SELECT auth.uid())
    AND COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND (SELECT private.conduct_signed((SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.led_member_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.led_member_ids() TO authenticated, service_role;

ALTER POLICY "Members read own work tasks, chiefs their unit, CEO all" ON public.work_tasks
  USING ((SELECT auth.uid()) = submitted_by OR (SELECT private.is_current_user_ceo()) OR submitted_by = ANY ((SELECT private.led_member_ids())::UUID[]));
ALTER POLICY "Chiefs review their unit's work tasks, CEO all" ON public.work_tasks
  USING ((SELECT private.is_current_user_ceo()) OR submitted_by = ANY ((SELECT private.led_member_ids())::UUID[]))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR submitted_by = ANY ((SELECT private.led_member_ids())::UUID[]));
ALTER POLICY "Members read own leave, chiefs their unit, CEO all" ON public.work_leave_requests
  USING ((SELECT auth.uid()) = requester_id OR (SELECT private.is_current_user_ceo()) OR requester_id = ANY ((SELECT private.led_member_ids())::UUID[]));
ALTER POLICY "Chiefs decide their unit's leave, CEO all, requester cancels" ON public.work_leave_requests
  USING (
    (SELECT private.is_current_user_ceo())
    OR (status = 'pending' AND ((SELECT auth.uid()) = requester_id OR requester_id = ANY ((SELECT private.led_member_ids())::UUID[])))
  )
  WITH CHECK (
    (SELECT private.is_current_user_ceo())
    OR ((SELECT auth.uid()) = requester_id AND status = 'cancelled')
    OR (status IN ('approved', 'declined') AND requester_id = ANY ((SELECT private.led_member_ids())::UUID[]))
  );
CREATE INDEX IF NOT EXISTS idx_work_tasks_created ON public.work_tasks (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_work_tasks_open ON public.work_tasks (created_at DESC) WHERE status IN ('submitted', 'in_review');
CREATE INDEX IF NOT EXISTS idx_work_leave_requests_created ON public.work_leave_requests (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_work_leave_requests_pending ON public.work_leave_requests (created_at DESC) WHERE status = 'pending';

-- 2. Chat rooms: who is in which, in one place, read as a set instead of one call per member.
CREATE OR REPLACE VIEW private.org_unit_members AS
  SELECT m.user_id, u.unit_key, p.level, m.interim
  FROM public.org_members m
  LEFT JOIN public.org_positions p ON p.key = m.position_key
  JOIN public.profiles pr ON pr.id = m.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN p.level IN ('chairman', 'vice_chairman', 'director', 'ceo') THEN 'org:board' END),
    (CASE WHEN p.level IN ('ceo', 'chief') THEN 'org:ceo:' || m.branch END),
    (CASE WHEN p.level IN ('chief', 'head', 'staff') THEN 'org:dept:' || p.department || ':' || m.branch END),
    (CASE WHEN p.level IN ('ceo', 'member') THEN 'org:members:' || m.branch END),
    (CASE WHEN m.old_room AND (m.position_key IS NULL OR pr.is_ceo) THEN 'unit:executive_operations' END)
  ) AS u(unit_key)
  WHERE m.dismissed_at IS NULL AND u.unit_key IS NOT NULL;
REVOKE ALL ON private.org_unit_members FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.org_unit_keys(p_user UUID)
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT v.unit_key FROM private.org_unit_members v WHERE v.user_id = p_user;
$$;

CREATE OR REPLACE FUNCTION private.my_chat_unit_keys()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(k), '{}') FROM private.org_unit_keys((SELECT auth.uid())) k
  WHERE (SELECT private.conduct_signed((SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.my_chat_unit_keys() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.my_chat_unit_keys() TO authenticated, service_role;

ALTER POLICY "Authorized unit members read unit chat messages" ON public.unit_chat_messages
  USING (unit_key = ANY ((SELECT private.my_chat_unit_keys())::TEXT[]));

-- The caller's rooms. A large room lists its first 100 people; "count" is everyone.
CREATE OR REPLACE FUNCTION public.my_chat_units()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH ranked AS (
    SELECT v.unit_key, v.user_id, pr.avatar_url, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.position_title AS title,
           count(*) OVER (PARTITION BY v.unit_key) AS people,
           row_number() OVER (PARTITION BY v.unit_key ORDER BY
             CASE v.level WHEN 'chairman' THEN 1 WHEN 'vice_chairman' THEN 2 WHEN 'director' THEN 3 WHEN 'ceo' THEN 4
                          WHEN 'chief' THEN 5 WHEN 'head' THEN 6 WHEN 'staff' THEN 7 ELSE 8 END, v.interim, pr.full_name, v.user_id) AS place
    FROM private.org_unit_members v
    JOIN public.profiles pr ON pr.id = v.user_id
    WHERE v.unit_key = ANY ((SELECT private.my_chat_unit_keys())::TEXT[])
  ), units AS (
    SELECT unit_key, max(people) AS people,
           jsonb_agg(jsonb_build_object('id', user_id, 'name', name, 'title', title, 'avatar_url', avatar_url) ORDER BY place) AS members
    FROM ranked WHERE place <= 100 GROUP BY unit_key
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('unit_key', unit_key, 'count', people, 'members', members)
    ORDER BY CASE WHEN unit_key = 'org:board' THEN 1 WHEN unit_key LIKE 'org:ceo:%' THEN 2 WHEN unit_key LIKE 'org:dept:%' THEN 3 WHEN unit_key LIKE 'org:members:%' THEN 4 ELSE 5 END), '[]'::JSONB)
  FROM units;
$$;

-- 3. "Seen": one row per member and room. Before, each reader rewrote every message, and each rewrite
-- was sent to every open page: 50 readers made 2,500 deliveries out of one message.
CREATE TABLE IF NOT EXISTS public.unit_chat_reads (
  unit_key TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (unit_key, user_id)
);
CREATE INDEX IF NOT EXISTS idx_unit_chat_reads_seen ON public.unit_chat_reads (unit_key, seen_at);
CREATE INDEX IF NOT EXISTS idx_unit_chat_reads_user ON public.unit_chat_reads (user_id);
ALTER TABLE public.unit_chat_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.unit_chat_reads FROM PUBLIC, anon, authenticated;
INSERT INTO public.unit_chat_reads (unit_key, user_id, seen_at)
SELECT m.unit_key, s.id, max(m.created_at)
FROM public.unit_chat_messages m CROSS JOIN LATERAL unnest(m.seen_by) AS s(id)
JOIN public.profiles p ON p.id = s.id
WHERE NOT EXISTS (SELECT 1 FROM public.unit_chat_reads)
GROUP BY 1, 2;

CREATE OR REPLACE FUNCTION public.mark_unit_chat_seen(target_unit_key TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_use_chat_unit(target_unit_key) THEN
    RETURN 0;
  END IF;
  INSERT INTO public.unit_chat_reads (unit_key, user_id) VALUES (target_unit_key, auth.uid())
  ON CONFLICT (unit_key, user_id) DO UPDATE SET seen_at = now();
  RETURN 1;
END;
$$;

-- A small answer an open room asks for: did a message change, and who saw the caller's last ones.
-- It keeps a room current when the live connection is missing or dropped messages.
CREATE OR REPLACE FUNCTION public.unit_chat_state(p_unit_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.can_use_chat_unit(p_unit_key) THEN
    RAISE EXCEPTION 'Not your unit' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH latest AS (
      SELECT m.id, m.sender_id, m.created_at, m.updated_at FROM public.unit_chat_messages m
      WHERE m.unit_key = p_unit_key ORDER BY m.created_at DESC LIMIT 200
    ), own AS (
      SELECT l.id, l.created_at FROM latest l WHERE l.sender_id = auth.uid() ORDER BY l.created_at DESC LIMIT 20
    )
    SELECT jsonb_build_object(
      'marker', (SELECT count(*)::TEXT || ':' || COALESCE(max(l.updated_at)::TEXT, '') FROM latest l),
      'seen', (SELECT COALESCE(jsonb_object_agg(o.id, (SELECT count(*) FROM public.unit_chat_reads r
                 WHERE r.unit_key = p_unit_key AND r.seen_at >= o.created_at AND r.user_id <> auth.uid())), '{}'::JSONB) FROM own o))
  );
END;
$$;
REVOKE ALL ON FUNCTION public.unit_chat_state(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unit_chat_state(TEXT) TO authenticated;

-- 4. Every open page held a live connection for these tables (the plan allows 200), and every change
-- was checked against every open page. The pages now reload them when a notification arrives.
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['profiles', 'work_tasks', 'work_attendance', 'work_leave_requests'] LOOP
    IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', t);
    END IF;
  END LOOP;
END;
$$;

-- 5. The structure page lists at most 30 holders of one position and side; "more" has the rest as a number.
CREATE OR REPLACE FUNCTION public.org_chart()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = auth.uid())
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = auth.uid() AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN (WITH held AS (
    SELECT m.user_id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url, m.position_key, m.branch, m.interim,
           row_number() OVER (PARTITION BY m.position_key, m.branch ORDER BY m.interim, pr.full_name, m.user_id) AS place,
           count(*) OVER (PARTITION BY m.position_key, m.branch) AS total
    FROM public.org_members m JOIN public.profiles pr ON pr.id = m.user_id WHERE m.position_key IS NOT NULL
  ) SELECT jsonb_build_object(
    'can_manage', (SELECT private.is_current_user_ceo()),
    'positions', (SELECT jsonb_agg(jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level,
        'department', p.department, 'team', p.team, 'single_seat', p.single_seat) ORDER BY p.sort, p.title)
      FROM public.org_positions p),
    'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', h.user_id, 'name', h.name, 'avatar_url', h.avatar_url,
        'position_key', h.position_key, 'branch', h.branch, 'interim', h.interim) ORDER BY h.interim, h.name), '[]'::JSONB)
      FROM held h WHERE h.place <= 30),
    'more', (SELECT COALESCE(jsonb_agg(jsonb_build_object('position_key', h.position_key, 'branch', h.branch, 'count', h.total - 30)), '[]'::JSONB)
      FROM held h WHERE h.place = 31)
  ));
END;
$$;

-- 6. The sign-up list grew with every decision of the month; now all that wait (1,000 at a time) and the last 200 decided.
CREATE OR REPLACE FUNCTION public.list_signup_requests()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'user_id', r.user_id,
      'email', r.email,
      'full_name', r.full_name,
      'requested_at', r.requested_at,
      'status', r.status,
      'decided_at', r.decided_at,
      'email_verified', EXISTS (
        SELECT 1 FROM public.member_verified_emails v WHERE v.user_id = u.id AND v.email = lower(u.email)
      )
    ) ORDER BY (r.status = 'pending') DESC, r.requested_at DESC)
    FROM (
      (SELECT * FROM public.signup_requests w WHERE w.status = 'pending' ORDER BY w.requested_at LIMIT 1000)
      UNION ALL
      (SELECT * FROM public.signup_requests d WHERE d.status <> 'pending' AND d.decided_at > now() - interval '30 days' ORDER BY d.decided_at DESC LIMIT 200)
    ) r
    LEFT JOIN auth.users u ON u.id = r.user_id
  ), '[]'::JSONB);
END;
$$;

-- 7. Old notifications were searched for on every new one; once a day is enough.
CREATE OR REPLACE FUNCTION public.record_user_notifications(
  p_user_ids UUID[], p_kind TEXT, p_title TEXT, p_body TEXT, p_url TEXT, p_tag TEXT,
  p_dedupe_hours INTEGER DEFAULT 0
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  inserted INTEGER;
BEGIN
  INSERT INTO public.user_notifications (user_id, kind, title, body, url, tag)
  SELECT p.id, coalesce(nullif(p_kind, ''), 'general'), left(p_title, 200), left(coalesce(p_body, ''), 1000),
         CASE WHEN p_url LIKE '/%' THEN p_url ELSE '/' END, p_tag
  FROM public.profiles p
  WHERE (p_user_ids IS NULL OR p.id = ANY (p_user_ids))
    AND NOT (coalesce(p_dedupe_hours, 0) > 0 AND EXISTS (
      SELECT 1 FROM public.user_notifications n
      WHERE n.user_id = p.id AND n.tag IS NOT DISTINCT FROM p_tag
        AND n.title = left(p_title, 200) AND n.body = left(coalesce(p_body, ''), 1000)
        AND n.created_at > now() - make_interval(hours => p_dedupe_hours)
    ));
  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN inserted;
END;
$$;
SELECT cron.schedule('notification-cleanup', '41 2 * * *', $$DELETE FROM public.user_notifications WHERE created_at < now() - interval '90 days'$$);

-- From migration 20261222180000_new_people.sql
-- New sign-ups reach the Chairman and the CEOs at once (docs/decisions/0027).
--
-- Requests were recorded, but the notice came up to five minutes later and opened Home, and the
-- requests themselves were on a page of their own that nobody found. Now:
--   * an open page hears of a new request over the live connection. Only the id, the state and
--     the time are readable, and only by those who run the workspace; names and emails still come
--     from list_signup_requests.
--   * signup_waiting(): how many wait, and a marker that changes with every request and decision.
--   * the notice leaves with the request itself; the job, now every minute, sends what is left.
SET lock_timeout = '3s';

GRANT SELECT (user_id, status, requested_at) ON public.signup_requests TO authenticated;
DROP POLICY IF EXISTS "Workspace leads hear of sign-ups" ON public.signup_requests;
CREATE POLICY "Workspace leads hear of sign-ups" ON public.signup_requests
  FOR SELECT TO authenticated USING ((SELECT private.is_current_user_admin()));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'signup_requests') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.signup_requests;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.signup_waiting()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'count', count(*) FILTER (WHERE r.status = 'pending'),
      'marker', concat_ws('|', count(*), max(r.requested_at), max(r.decided_at))
    )
    FROM public.signup_requests r
  );
END;
$$;
REVOKE ALL ON FUNCTION public.signup_waiting() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.signup_waiting() TO authenticated;

SELECT cron.unschedule('signup-approval-notice') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'signup-approval-notice');
SELECT cron.schedule(
  'signup-approval-notice',
  '* * * * *',
  $job$SELECT net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/prompt-push?action=signup_notice',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
    ),
    body := '{"action":"signup_notice"}'::jsonb,
    timeout_milliseconds := 25000
  ) WHERE EXISTS (SELECT 1 FROM public.signup_requests r WHERE r.status = 'pending' AND r.notified_at IS NULL);$job$
);

-- Runs the job's own command, so its address and secret stay in one place. In a rush only the
-- first request does this; the job sends one notice for the rest.
CREATE OR REPLACE FUNCTION private.notify_new_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_command TEXT;
BEGIN
  IF NEW.status <> 'pending' OR EXISTS (
    SELECT 1 FROM public.signup_requests r
    WHERE r.user_id <> NEW.user_id AND r.requested_at > now() - interval '1 minute'
  ) THEN
    RETURN NULL;
  END IF;
  BEGIN
    SELECT j.command INTO v_command FROM cron.job j WHERE j.jobname = 'signup-approval-notice' AND j.active;
    IF v_command IS NOT NULL THEN
      EXECUTE v_command;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a notice never stops a sign-up; the job sends it
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_new_signup() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_signup_requests_notify ON public.signup_requests;
CREATE TRIGGER trg_signup_requests_notify
  AFTER INSERT ON public.signup_requests
  FOR EACH ROW EXECUTE FUNCTION private.notify_new_signup();

-- Notices already in the inbox open the requests too.
UPDATE public.user_notifications SET url = '/#people' WHERE kind = 'signup' AND url = '/';

-- From migration 20261222190000_special_units.sql
-- Special units (docs/decisions/0028): the Specialized Security Team inside Operations, and the
-- Specialized Intelligence Team, which belongs to no department and answers to the CEO.
SET lock_timeout = '3s';

ALTER TABLE public.org_positions ADD COLUMN IF NOT EXISTS unit TEXT CHECK (unit IN ('security', 'intelligence'));

-- Security is Operations staff: the COO of the side leads it and approves its work and leave.
-- Intelligence has the level of a plain Member: no department and no chief, so the CEO decides.
INSERT INTO public.org_positions (key, title, level, department, team, single_seat, sort, unit) VALUES
  ('operations_security_team_lead', 'Security Team Lead', 'staff', 'operations', 'Specialized Security Team', true, 66, 'security'),
  ('operations_security_team_member', 'Security Team Member', 'staff', 'operations', 'Specialized Security Team', false, 67, 'security'),
  ('intelligence_team_lead', 'Intelligence Team Lead', 'member', NULL, 'Specialized Intelligence Team', true, 47, 'intelligence'),
  ('intelligence_team_member', 'Intelligence Team Member', 'member', NULL, 'Specialized Intelligence Team', false, 48, 'intelligence')
ON CONFLICT (key) DO NOTHING;

-- Each unit has a room of its own per side: Security with the COO, Intelligence with the CEO.
CREATE OR REPLACE VIEW private.org_unit_members AS
  SELECT m.user_id, u.unit_key, p.level, m.interim
  FROM public.org_members m
  LEFT JOIN public.org_positions p ON p.key = m.position_key
  JOIN public.profiles pr ON pr.id = m.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN p.level IN ('chairman', 'vice_chairman', 'director', 'ceo') THEN 'org:board' END),
    (CASE WHEN p.level IN ('ceo', 'chief') THEN 'org:ceo:' || m.branch END),
    (CASE WHEN p.level IN ('chief', 'head', 'staff') THEN 'org:dept:' || p.department || ':' || m.branch END),
    (CASE WHEN p.level = 'ceo' OR (p.level = 'member' AND p.unit IS NULL) THEN 'org:members:' || m.branch END),
    (CASE WHEN p.unit = 'security' OR p.key = 'operations_chief' THEN 'org:unit:security:' || m.branch END),
    (CASE WHEN p.unit = 'intelligence' OR p.level = 'ceo' THEN 'org:unit:intelligence:' || m.branch END),
    (CASE WHEN m.old_room AND (m.position_key IS NULL OR pr.is_ceo) THEN 'unit:executive_operations' END)
  ) AS u(unit_key)
  WHERE m.dismissed_at IS NULL AND u.unit_key IS NOT NULL;
REVOKE ALL ON private.org_unit_members FROM PUBLIC, anon, authenticated;

-- As before, plus the unit of a position.
CREATE OR REPLACE FUNCTION public.org_chart()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = auth.uid())
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = auth.uid() AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN (WITH held AS (
    SELECT m.user_id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url, m.position_key, m.branch, m.interim,
           row_number() OVER (PARTITION BY m.position_key, m.branch ORDER BY m.interim, pr.full_name, m.user_id) AS place,
           count(*) OVER (PARTITION BY m.position_key, m.branch) AS total
    FROM public.org_members m JOIN public.profiles pr ON pr.id = m.user_id WHERE m.position_key IS NOT NULL
  ) SELECT jsonb_build_object(
    'can_manage', (SELECT private.is_current_user_ceo()),
    'positions', (SELECT jsonb_agg(jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level,
        'department', p.department, 'team', p.team, 'unit', p.unit, 'single_seat', p.single_seat) ORDER BY p.sort, p.title)
      FROM public.org_positions p),
    'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', h.user_id, 'name', h.name, 'avatar_url', h.avatar_url,
        'position_key', h.position_key, 'branch', h.branch, 'interim', h.interim) ORDER BY h.interim, h.name), '[]'::JSONB)
      FROM held h WHERE h.place <= 30),
    'more', (SELECT COALESCE(jsonb_agg(jsonb_build_object('position_key', h.position_key, 'branch', h.branch, 'count', h.total - 30)), '[]'::JSONB)
      FROM held h WHERE h.place = 31)
  ));
END;
$function$;

-- From migration 20261222200000_one_signup_per_email.sql
-- One account per mailbox (docs/decisions/0022). Supabase refuses the same address twice, but Gmail
-- delivers r.ahim@gmail.com, rahim+2@gmail.com and rahim@googlemail.com to one mailbox.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.email_key(p_email TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN split_part(e, '@', 2) IN ('gmail.com', 'googlemail.com')
    THEN replace(split_part(split_part(e, '@', 1), '+', 1), '.', '') || '@gmail.com' ELSE e END
  FROM (SELECT lower(trim(COALESCE(p_email, ''))) AS e) x;
$$;
REVOKE ALL ON FUNCTION private.email_key(TEXT) FROM PUBLIC, anon, authenticated;

-- account-signup asks first, so it can answer in words.
CREATE OR REPLACE FUNCTION public.signup_email_taken(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM auth.users u WHERE private.email_key(u.email) = private.email_key(p_email));
$$;
REVOKE ALL ON FUNCTION public.signup_email_taken(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signup_email_taken(TEXT) TO service_role;

-- And the database refuses, whatever way a self-service account is made, also two at the same moment.
CREATE OR REPLACE FUNCTION public.hold_new_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NULL
     AND NOT COALESCE(NEW.is_anonymous, false)
     AND NOT COALESCE(NEW.is_sso_user, false) THEN
    IF NEW.email IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('signup:' || private.email_key(NEW.email), 0));
      IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id <> NEW.id AND private.email_key(u.email) = private.email_key(NEW.email)) THEN
        RAISE EXCEPTION 'This mailbox already has an account' USING ERRCODE = '23505';
      END IF;
    END IF;
    NEW.banned_until := TIMESTAMPTZ '2999-01-01 00:00:00+00';
  END IF;
  RETURN NEW;
END;
$$;

-- From migration 20261222210000_security_team_positions.sql
-- The working roles of the Specialized Security Team (docs/decisions/0028). Same unit, room and chief
-- as its lead and members; the page keeps a team together, so these sort after the first two.
SET lock_timeout = '3s';

INSERT INTO public.org_positions (key, title, level, department, team, single_seat, sort, unit)
SELECT 'operations_security_' || v.key, v.title, 'staff', 'operations', 'Specialized Security Team', false, v.sort, 'security'
FROM (VALUES
  ('offensive_expert', 'Offensive Security Expert', 1010),
  ('penetration_tester', 'Penetration Tester', 1020),
  ('ai_red_team_engineer', 'AI Red Team Engineer', 1030),
  ('defensive_expert', 'Defensive Security Expert', 1040),
  ('operations_analyst', 'Security Operations Analyst', 1050),
  ('incident_response_engineer', 'Incident Response & Forensics Engineer', 1060),
  ('malware_expert', 'Malware Expert', 1070),
  ('threat_intelligence_analyst', 'Threat Intelligence Analyst', 1080),
  ('ai_model_engineer', 'AI Model Security Engineer', 1090),
  ('application_engineer', 'Application Security Engineer', 1100),
  ('cloud_engineer', 'Cloud & Infrastructure Security Engineer', 1110),
  ('privacy_compliance_specialist', 'Data Privacy & Compliance Specialist', 1120)
) AS v(key, title, sort)
ON CONFLICT (key) DO NOTHING;

-- From migration 20261222220000_one_push_per_device.sql
-- One push registration per browser. A device had several: one for the old site address, and pairs
-- made in the same second when two parts of the page registered at once. Each one rang.
SET lock_timeout = '3s';

ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS device_id UUID;

DROP FUNCTION IF EXISTS public.upsert_push_subscription(TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.upsert_push_subscription(
  p_endpoint TEXT, p_p256dh TEXT, p_auth TEXT, p_user_agent TEXT DEFAULT NULL, p_device_id UUID DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_endpoint IS NULL OR p_endpoint !~ '^https://' OR length(p_endpoint) > 2048 THEN
    RAISE EXCEPTION 'invalid_push_endpoint' USING ERRCODE = '22023';
  END IF;
  IF p_p256dh IS NULL OR p_p256dh !~ '^[A-Za-z0-9_-]{80,100}=*$'
     OR p_auth IS NULL OR p_auth !~ '^[A-Za-z0-9_-]{16,32}=*$' THEN
    RAISE EXCEPTION 'invalid_push_keys' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, device_id)
  VALUES (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300), p_device_id)
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = v_uid,
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth,
        user_agent = EXCLUDED.user_agent,
        device_id = COALESCE(EXCLUDED.device_id, public.push_subscriptions.device_id),
        failure_count = 0,
        last_error = NULL,
        updated_at = now()
  RETURNING id INTO v_id;

  -- This browser's earlier registrations, and those of the same kind of browser from before devices
  -- had an id. Another computer caught by the second rule registers again on its next visit.
  IF p_device_id IS NOT NULL THEN
    DELETE FROM public.push_subscriptions s
    WHERE s.user_id = v_uid AND s.id <> v_id
      AND (s.device_id = p_device_id OR (s.device_id IS NULL AND s.user_agent = left(p_user_agent, 300)));
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.upsert_push_subscription(TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_push_subscription(TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated, service_role;

-- From migration 20261222230000_conduct_signatures_list.sql
-- Who has signed the Code of Conduct, who came in without signing, and who has not come in yet.
-- For the Chairman and the CEOs. Documents are not part of the list: they still open one by one
-- through open_member_identity, which writes each opening down.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.conduct_people(
  p_search TEXT DEFAULT '', p_filter TEXT DEFAULT 'signed', p_limit INTEGER DEFAULT 50, p_offset INTEGER DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_now INTEGER := (SELECT max(v.version) FROM public.conduct_versions v);
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can see who has signed' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH seen AS (
      SELECT s.user_id, max(COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.created_at)) AS at FROM auth.sessions s GROUP BY s.user_id
    ), opened AS (
      SELECT l.member_id, max(l.opened_at) AS at FROM public.identity_access_log l GROUP BY l.member_id
    ), everyone AS (
      SELECT pr.id, COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)) AS name, pr.email, pr.avatar_url,
             pr.position_title AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim,
             CASE WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
             c.version AS signed_version, c.signed_at, c.legal_name, c.id_kind,
             GREATEST(u.last_sign_in_at, seen.at) AS last_seen_at, opened.at AS opened_at,
             CASE WHEN c.version = v_now THEN 'signed' WHEN u.last_sign_in_at IS NOT NULL THEN 'unsigned' ELSE 'never' END AS signing
      FROM public.profiles pr
      JOIN auth.users u ON u.id = pr.id
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN seen ON seen.user_id = pr.id
      LEFT JOIN opened ON opened.member_id = pr.id
      LEFT JOIN LATERAL (SELECT x.version, x.signed_at, x.legal_name, x.id_kind FROM public.conduct_signatures x
                         WHERE x.user_id = pr.id ORDER BY x.version DESC LIMIT 1) c ON true
      -- Applicants still held at the door are on the New tab.
      WHERE m.dismissed_at IS NULL AND (u.banned_until IS NULL OR u.banned_until < now())
    ), found AS (
      SELECT * FROM everyone e
      WHERE e.signing = p_filter AND (e.name ILIKE v_like OR e.email ILIKE v_like OR e.title ILIKE v_like OR e.legal_name ILIKE v_like)
    )
    SELECT jsonb_build_object(
      'version', v_now,
      'total', (SELECT count(*) FROM found),
      'counts', (SELECT jsonb_build_object('signed', count(*) FILTER (WHERE signing = 'signed'), 'unsigned', count(*) FILTER (WHERE signing = 'unsigned'),
                   'never', count(*) FILTER (WHERE signing = 'never')) FROM everyone),
      'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.signed_at DESC NULLS LAST, f.last_seen_at DESC NULLS LAST, f.id), '[]'::JSONB)
               FROM (SELECT * FROM found ORDER BY signed_at DESC NULLS LAST, last_seen_at DESC NULLS LAST, id
                     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) f)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.conduct_people(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.conduct_people(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;

-- From migration 20261222240000_sign_once.sql
-- One signature is enough: a new version of the Code of Conduct no longer asks a member who has
-- signed an earlier one to sign again. The record keeps the version each member signed.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.conduct_signed(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.conduct_versions)
    OR EXISTS (SELECT 1 FROM public.conduct_signatures s WHERE s.user_id = p_user);
$$;

CREATE OR REPLACE FUNCTION public.my_conduct(p_with_text BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now public.conduct_versions;
  v_mine public.conduct_signatures;
  v_required BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_now FROM public.conduct_versions ORDER BY version DESC LIMIT 1;
  IF v_now.version IS NULL THEN
    RETURN jsonb_build_object('required', false, 'version', NULL);
  END IF;
  SELECT * INTO v_mine FROM public.conduct_signatures WHERE user_id = v_uid ORDER BY version DESC LIMIT 1;
  v_required := v_mine.id IS NULL;
  RETURN jsonb_build_object(
    'required', v_required,
    'version', v_now.version,
    'title', v_now.title,
    'body', CASE WHEN v_required OR p_with_text THEN v_now.body END,
    'published_at', v_now.published_at,
    'needs_identity', v_mine.id IS NULL,
    'signed_version', v_mine.version,
    'signed_at', v_mine.signed_at,
    'legal_name', v_mine.legal_name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.conduct_people(
  p_search TEXT DEFAULT '', p_filter TEXT DEFAULT 'signed', p_limit INTEGER DEFAULT 50, p_offset INTEGER DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_now INTEGER := (SELECT max(v.version) FROM public.conduct_versions v);
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can see who has signed' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH seen AS (
      SELECT s.user_id, max(COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.created_at)) AS at FROM auth.sessions s GROUP BY s.user_id
    ), opened AS (
      SELECT l.member_id, max(l.opened_at) AS at FROM public.identity_access_log l GROUP BY l.member_id
    ), everyone AS (
      SELECT pr.id, COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)) AS name, pr.email, pr.avatar_url,
             pr.position_title AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim,
             CASE WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
             c.version AS signed_version, c.signed_at, c.legal_name, c.id_kind,
             GREATEST(u.last_sign_in_at, seen.at) AS last_seen_at, opened.at AS opened_at,
             CASE WHEN c.version IS NOT NULL THEN 'signed' WHEN u.last_sign_in_at IS NOT NULL THEN 'unsigned' ELSE 'never' END AS signing
      FROM public.profiles pr
      JOIN auth.users u ON u.id = pr.id
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN seen ON seen.user_id = pr.id
      LEFT JOIN opened ON opened.member_id = pr.id
      LEFT JOIN LATERAL (SELECT x.version, x.signed_at, x.legal_name, x.id_kind FROM public.conduct_signatures x
                         WHERE x.user_id = pr.id ORDER BY x.version DESC LIMIT 1) c ON true
      -- Applicants still held at the door are on the New tab.
      WHERE m.dismissed_at IS NULL AND (u.banned_until IS NULL OR u.banned_until < now())
    ), found AS (
      SELECT * FROM everyone e
      WHERE e.signing = p_filter AND (e.name ILIKE v_like OR e.email ILIKE v_like OR e.title ILIKE v_like OR e.legal_name ILIKE v_like)
    )
    SELECT jsonb_build_object(
      'version', v_now,
      'total', (SELECT count(*) FROM found),
      'counts', (SELECT jsonb_build_object('signed', count(*) FILTER (WHERE signing = 'signed'), 'unsigned', count(*) FILTER (WHERE signing = 'unsigned'),
                   'never', count(*) FILTER (WHERE signing = 'never')) FROM everyone),
      'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.signed_at DESC NULLS LAST, f.last_seen_at DESC NULLS LAST, f.id), '[]'::JSONB)
               FROM (SELECT * FROM found ORDER BY signed_at DESC NULLS LAST, last_seen_at DESC NULLS LAST, id
                     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) f)
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.org_people(p_search TEXT DEFAULT '', p_filter TEXT DEFAULT 'all', p_limit INTEGER DEFAULT 50, p_offset INTEGER DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can open the people database' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH everyone AS (
      SELECT pr.id, COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)) AS name, pr.email, pr.avatar_url,
             pr.position_title AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim, m.dismissed_at,
             CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
             s.version AS signed_version, s.signed_at, s.legal_name
      FROM public.profiles pr
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN LATERAL (SELECT c.version, c.signed_at, c.legal_name FROM public.conduct_signatures c
                         WHERE c.user_id = pr.id ORDER BY c.version DESC LIMIT 1) s ON true
    ), found AS (
      SELECT * FROM everyone e
      WHERE (COALESCE(p_filter, 'all') = 'all' AND e.status <> 'dismissed' OR e.status = p_filter)
        AND (e.name ILIKE v_like OR e.email ILIKE v_like OR e.title ILIKE v_like OR e.legal_name ILIKE v_like)
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM found),
      'counts', (SELECT jsonb_build_object('waiting', count(*) FILTER (WHERE status = 'waiting'), 'member', count(*) FILTER (WHERE status = 'member'), 'placed', count(*) FILTER (WHERE status = 'placed'),
                   'dismissed', count(*) FILTER (WHERE status = 'dismissed'), 'all', count(*) FILTER (WHERE status <> 'dismissed')) FROM everyone),
      'conduct', (SELECT jsonb_build_object('version', v.version, 'title', v.title, 'body', v.body, 'published_at', v.published_at,
                   'signed', (SELECT count(*) FROM everyone e WHERE e.status <> 'dismissed' AND e.signed_version IS NOT NULL))
                 FROM public.conduct_versions v ORDER BY v.version DESC LIMIT 1),
      'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.joined_at DESC, f.id), '[]'::JSONB)
               FROM (SELECT * FROM found ORDER BY joined_at DESC, id
                     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) f)
    )
  );
END;
$$;

-- From migration 20261222250000_name_and_signature.sql
-- The Code of Conduct is signed with a name and a drawn signature. No identity document is asked
-- for or accepted any more. The document columns stay, no longer filled.
SET lock_timeout = '3s';

ALTER TABLE public.conduct_signatures ALTER COLUMN id_kind DROP NOT NULL, ALTER COLUMN id_paths DROP NOT NULL;

UPDATE storage.buckets SET allowed_mime_types = ARRAY['image/png'], file_size_limit = 2097152 WHERE id = 'member-identity';

CREATE OR REPLACE FUNCTION private.may_add_identity_file(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND p_name ~ ('^' || (SELECT auth.uid())::TEXT || '/[0-9a-f-]{36}\.png$')
    AND (SELECT count(*) FROM storage.objects o
         WHERE o.bucket_id = 'member-identity' AND o.name LIKE (SELECT auth.uid())::TEXT || '/%') < 20;
$$;

DROP FUNCTION IF EXISTS public.sign_conduct(INTEGER, TEXT, TEXT, TEXT, TEXT[]);
CREATE OR REPLACE FUNCTION public.sign_conduct(p_version INTEGER, p_legal_name TEXT, p_signature_path TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now public.conduct_versions;
  v_before public.conduct_signatures;
  v_name TEXT := regexp_replace(trim(COALESCE(p_legal_name, '')), '\s+', ' ', 'g');
BEGIN
  IF v_uid IS NULL OR COALESCE(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
    RAISE EXCEPTION 'Enter the code from your authenticator app first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_before FROM public.conduct_signatures WHERE user_id = v_uid ORDER BY version DESC LIMIT 1;
  IF v_before.id IS NOT NULL THEN
    RETURN jsonb_build_object('signed_version', v_before.version, 'signed_at', v_before.signed_at);
  END IF;
  SELECT * INTO v_now FROM public.conduct_versions ORDER BY version DESC LIMIT 1;
  IF v_now.version IS NULL OR v_now.version IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'The Code of Conduct has changed. Reload the page and read the new text' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) NOT BETWEEN 3 AND 120 THEN
    RAISE EXCEPTION 'Write your full name' USING ERRCODE = '22023';
  END IF;
  IF p_signature_path IS NULL OR split_part(p_signature_path, '/', 1) <> v_uid::TEXT
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'member-identity' AND o.name = p_signature_path) THEN
    RAISE EXCEPTION 'Your signature did not arrive. Please try again' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.conduct_signatures (user_id, version, body_sha256, legal_name, signature_path)
  VALUES (v_uid, v_now.version, v_now.body_sha256, v_name, p_signature_path)
  ON CONFLICT (user_id, version) DO NOTHING;
  RETURN jsonb_build_object('signed_version', v_now.version, 'signed_at', now());
END;
$$;
REVOKE ALL ON FUNCTION public.sign_conduct(INTEGER, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sign_conduct(INTEGER, TEXT, TEXT) TO authenticated;

-- A CEO opens a member's signature; the opening is written down first.
CREATE OR REPLACE FUNCTION public.open_member_identity(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.conduct_signatures;
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can open signatures' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM public.conduct_signatures WHERE user_id = p_user_id ORDER BY version DESC LIMIT 1;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'This member has not signed yet' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.identity_access_log (viewer_id, member_id) VALUES (auth.uid(), p_user_id);
  RETURN jsonb_build_object('legal_name', v_row.legal_name, 'signature_path', v_row.signature_path,
    'version', v_row.version, 'signed_at', v_row.signed_at);
END;
$$;

-- From migration 20261222260000_work_section.sql
-- The Work section (docs/decisions/0029): a request reaches somebody who can decide it, a reviewer
-- can say what to change, attendance is stamped by the database, and a member's days are counted
-- from all of their own uploads. Safe to run twice.
SET lock_timeout = '3s';

-- 1. What the reviewer wants changed.
ALTER TABLE public.work_tasks ADD COLUMN IF NOT EXISTS review_note TEXT NOT NULL DEFAULT '';
ALTER TABLE public.work_tasks DROP CONSTRAINT IF EXISTS work_tasks_review_note_length;
ALTER TABLE public.work_tasks ADD CONSTRAINT work_tasks_review_note_length CHECK (char_length(review_note) <= 1000);

CREATE OR REPLACE FUNCTION private.stamp_work_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_status TEXT := NEW.status;
  v_note TEXT := to_jsonb(NEW) ->> 'review_note';
  v_name TEXT;
  v_department TEXT;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT COALESCE(NULLIF(trim(p.full_name), ''), 'Member'), p.department INTO v_name, v_department
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid());
    NEW.department_id := COALESCE(v_department, 'operations');
    IF TG_TABLE_NAME = 'work_tasks' THEN
      NEW.submitter_name := COALESCE(v_name, 'Member');
      NEW.review_note := '';
    ELSE
      NEW.requester_name := COALESCE(v_name, 'Member');
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  NEW := OLD;
  NEW.status := v_status;
  IF TG_TABLE_NAME = 'work_tasks' THEN
    NEW.review_note := trim(COALESCE(v_note, ''));
  END IF;
  IF v_status <> 'cancelled' THEN
    NEW.reviewed_by := auth.uid();
    NEW.reviewed_at := now();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 2. Who is told about a request: the chief of the unit, or else the CEOs and the chairman. Only
-- people with a working authenticator, because nobody else can decide anything yet.
CREATE OR REPLACE FUNCTION private.org_approvers(p_user UUID)
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH able AS (
    SELECT DISTINCT f.user_id FROM auth.mfa_factors f WHERE f.status::TEXT = 'verified' AND f.user_id <> p_user
  ), chief AS (
    SELECT c.user_id
    FROM public.org_members m
    JOIN public.org_positions mp ON mp.key = m.position_key AND mp.level IN ('head', 'staff')
    JOIN public.org_members c ON c.branch = m.branch
    JOIN public.org_positions cp ON cp.key = c.position_key AND cp.level = 'chief' AND cp.department = mp.department
    JOIN able a ON a.user_id = c.user_id
    WHERE m.user_id = p_user
  )
  SELECT COALESCE(
    (SELECT array_agg(user_id) FROM chief),
    (SELECT array_agg(p.id) FROM public.profiles p JOIN able a ON a.user_id = p.id WHERE p.is_ceo),
    '{}'::UUID[]);
$$;
REVOKE ALL ON FUNCTION private.org_approvers(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.notify_work_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row JSONB := to_jsonb(NEW);
  v_task BOOLEAN := TG_TABLE_NAME = 'work_tasks';
  v_member UUID := COALESCE(v_row ->> 'submitted_by', v_row ->> 'requester_id')::UUID;
  v_name TEXT := COALESCE(v_row ->> 'submitter_name', v_row ->> 'requester_name');
  v_approvers UUID[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_approvers := private.org_approvers(v_member);
    -- An empty list must not reach record_user_notifications as NULL: that means everybody.
    IF cardinality(v_approvers) > 0 THEN
      PERFORM public.record_user_notifications(v_approvers, 'work',
        v_name || CASE WHEN v_task THEN ' submitted work' ELSE ' asked for leave' END,
        CASE WHEN v_task THEN left(v_row ->> 'notes', 200) ELSE (v_row ->> 'start_date') || ' to ' || (v_row ->> 'end_date') END, '/#work', NULL, 0);
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'declined', 'accepted', 'needs_revision')
        AND NEW.reviewed_by IS DISTINCT FROM v_member THEN
    PERFORM public.record_user_notifications(ARRAY[v_member], 'work',
      CASE NEW.status WHEN 'approved' THEN 'Your leave is approved' WHEN 'declined' THEN 'Your leave is declined'
                      WHEN 'accepted' THEN 'Your work is accepted' ELSE 'Your work needs changes' END,
      left(COALESCE(v_row ->> 'review_note', ''), 200), '/#work', NULL, 0);
  END IF;
  RETURN NULL;
END;
$$;

-- 3. Attendance: the name, the department and the time come from the database, and a day can only be
-- marked while it is today somewhere on earth. The CEO may still correct an older day's status.
CREATE OR REPLACE FUNCTION private.stamp_work_attendance()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_status TEXT := NEW.status;
  v_note TEXT := NEW.note;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW := OLD;
    NEW.status := v_status;
    NEW.note := trim(v_note);
    IF NEW.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
      RETURN NEW;
    END IF;
  ELSE
    SELECT COALESCE(NULLIF(trim(p.full_name), ''), 'Member'), COALESCE(p.department, 'operations')
    INTO NEW.user_name, NEW.department_id
    FROM public.profiles p
    WHERE p.id = NEW.user_id;
    NEW.note := trim(v_note);
    NEW.marked_at := now();
  END IF;
  IF NEW.attendance_date NOT BETWEEN ((now() - interval '12 hours') AT TIME ZONE 'UTC')::DATE
                                 AND ((now() + interval '14 hours') AT TIME ZONE 'UTC')::DATE THEN
    RAISE EXCEPTION 'Attendance can only be marked for today.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_work_attendance_stamp BEFORE INSERT OR UPDATE ON public.work_attendance
  FOR EACH ROW EXECUTE FUNCTION private.stamp_work_attendance();

-- 4. The caller's own upload days, in their own time zone. The page only holds the newest 150
-- uploads, and for a CEO those are everybody's.
CREATE OR REPLACE FUNCTION public.my_upload_days(p_tz TEXT)
RETURNS TABLE (day DATE, uploads INTEGER, finished INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT (u.created_at AT TIME ZONE p_tz)::DATE,
         count(*)::INTEGER,
         (count(*) FILTER (WHERE u.status = 'completed' OR u.training_status = 'completed' OR u.quality_status = 'quality_passed'))::INTEGER
  FROM public.corpus_uploads u
  WHERE u.uploaded_by = (SELECT auth.uid()) AND u.is_trashed = false AND u.status <> 'failed'
  GROUP BY 1
  ORDER BY 1 DESC
  LIMIT 400;
$$;
REVOKE ALL ON FUNCTION public.my_upload_days(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_upload_days(TEXT) TO authenticated, service_role;
