-- The Chairman and the CEOs change a handbook on the website (docs/decisions/0050). The files of the
-- website stay the first version; what is written here goes on top, and nothing is ever overwritten:
-- every save is a new row, and a row without a text means "back to the file". Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.handbook_versions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key TEXT NOT NULL CHECK (key ~ '^[a-z][a-z_]{2,79}$'),
  lang TEXT NOT NULL CHECK (lang IN ('bn', 'en')),
  body TEXT CHECK (char_length(body) BETWEEN 50 AND 120000),
  saved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_handbook_versions_newest ON public.handbook_versions (key, lang, id DESC);
CREATE INDEX IF NOT EXISTS idx_handbook_versions_saved_by ON public.handbook_versions (saved_by);
ALTER TABLE public.handbook_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.handbook_versions FROM PUBLIC, anon, authenticated;

-- Whose book somebody may read: their own position's and internship's, a chief's or head's department, a CEO all.
CREATE OR REPLACE FUNCTION private.reads_handbook(p_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT private.is_current_user_ceo())
    OR EXISTS (SELECT 1 FROM public.org_members m
               WHERE m.user_id = (SELECT auth.uid()) AND m.dismissed_at IS NULL AND p_key IN (m.position_key, m.side_position_key))
    OR EXISTS (SELECT 1 FROM public.org_positions p
               WHERE p.key = p_key AND p.department = (SELECT private.my_led_unit()));
$$;
REVOKE ALL ON FUNCTION private.reads_handbook(TEXT) FROM PUBLIC, anon, authenticated;

-- The newest change of a book; NULL when nobody changed it.
CREATE OR REPLACE FUNCTION public.handbook_change(p_key TEXT, p_lang TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('id', v.id, 'body', v.body, 'saved_at', v.saved_at)
  FROM public.handbook_versions v
  WHERE v.key = p_key AND v.lang = p_lang AND (SELECT private.reads_handbook(p_key))
  ORDER BY v.id DESC LIMIT 1;
$$;

-- Every version, for the one who edits.
CREATE OR REPLACE FUNCTION public.handbook_history(p_key TEXT, p_lang TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', h.id, 'body', h.body, 'saved_at', h.saved_at, 'saved_by', h.full_name) ORDER BY h.id DESC), '[]'::jsonb)
  FROM (SELECT v.id, v.body, v.saved_at, p.full_name
        FROM public.handbook_versions v LEFT JOIN public.profiles p ON p.id = v.saved_by
        WHERE v.key = p_key AND v.lang = p_lang AND (SELECT private.is_current_user_ceo())
        ORDER BY v.id DESC LIMIT 20) h;
$$;

-- p_seen is the version the editor started from (0: the file), so two people never undo each other unnoticed.
CREATE OR REPLACE FUNCTION public.save_handbook(p_key TEXT, p_lang TEXT, p_body TEXT, p_seen BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.handbook_versions;
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the Chairman and the CEOs can change a handbook' USING ERRCODE = '42501';
  END IF;
  IF p_key IS NULL OR p_key !~ '^[a-z][a-z_]{2,79}$' OR p_lang IS NULL OR p_lang NOT IN ('bn', 'en')
     OR (p_body IS NOT NULL AND char_length(p_body) NOT BETWEEN 50 AND 120000) THEN
    RAISE EXCEPTION 'The text is too short or too long' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('handbook:' || p_key || ':' || p_lang));
  IF COALESCE((SELECT max(v.id) FROM public.handbook_versions v WHERE v.key = p_key AND v.lang = p_lang), 0) <> COALESCE(p_seen, 0) THEN
    RAISE EXCEPTION 'Somebody else changed this book while you were writing. Copy your text, open the book again and put it in.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.handbook_versions (key, lang, body, saved_by) VALUES (p_key, p_lang, p_body, (SELECT auth.uid())) RETURNING * INTO v_row;
  RETURN jsonb_build_object('id', v_row.id, 'body', v_row.body, 'saved_at', v_row.saved_at);
END;
$$;

REVOKE ALL ON FUNCTION public.handbook_change(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.handbook_history(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_handbook(TEXT, TEXT, TEXT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handbook_change(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.handbook_history(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_handbook(TEXT, TEXT, TEXT, BIGINT) TO authenticated;
