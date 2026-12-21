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
