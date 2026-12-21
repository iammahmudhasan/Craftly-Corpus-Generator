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
