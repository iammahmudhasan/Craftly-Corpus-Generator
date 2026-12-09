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

  DELETE FROM public.corpus_leaderboard_stats s
  USING public.profiles p
  WHERE s.user_id = p.id
    AND s.user_id = ANY(target_user_ids)
    AND lower(trim(COALESCE(p.role, 'contributor'))) = 'admin';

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
      COALESCE(NULLIF(trim(p.position_title), ''), 'Contributor'),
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
      AND lower(trim(COALESCE(p.role, 'contributor'))) <> 'admin'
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
  IF lower(trim(COALESCE(NEW.role, 'contributor'))) = 'admin' THEN
    DELETE FROM public.corpus_leaderboard_stats WHERE user_id = NEW.id;
  ELSIF lower(trim(COALESCE(OLD.role, 'contributor'))) = 'admin' THEN
    PERFORM public.recompute_corpus_leaderboard_for_users(ARRAY[NEW.id]);
  ELSE
    UPDATE public.corpus_leaderboard_stats
    SET
      display_name = COALESCE(NULLIF(trim(NEW.full_name), ''), split_part(COALESCE(NEW.email, ''), '@', 1), 'Contributor'),
      avatar_url = NEW.avatar_url,
      position_title = COALESCE(NULLIF(trim(NEW.position_title), ''), 'Contributor'),
      updated_at = now()
    WHERE user_id = NEW.id;
  END IF;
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
  JOIN public.profiles p ON p.id = l.user_id
  WHERE (select auth.uid()) IS NOT NULL
    AND l.active_count > 0
    AND lower(trim(COALESCE(p.role, 'contributor'))) <> 'admin'
  ORDER BY l.active_count DESC, l.completed_count DESC, l.total_size_bytes DESC, l.display_name ASC;
$$;

REVOKE ALL ON FUNCTION public.get_corpus_leaderboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_corpus_leaderboard() TO authenticated, service_role;

-- Backfill existing contributor statistics cleanly
SELECT public.recompute_corpus_leaderboard_for_users(
  ARRAY(SELECT id FROM public.profiles)
);

ALTER TABLE public.corpus_leaderboard_stats REPLICA IDENTITY FULL;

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
