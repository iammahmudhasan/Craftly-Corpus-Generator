-- A text the Chairman and the CEOs are still writing: a handbook or the Code of Conduct (docs/decisions/0051).
-- One draft per text, shared by them and seen by nobody else. Publishing it empties the draft. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.text_drafts (
  doc TEXT PRIMARY KEY CHECK (doc ~ '^(conduct|handbook:[a-z][a-z_]{2,79}:(bn|en))$'),
  rev INTEGER NOT NULL DEFAULT 1,
  title TEXT CHECK (char_length(title) <= 160),
  body TEXT CHECK (char_length(body) <= 120000),
  saved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_text_drafts_saved_by ON public.text_drafts (saved_by);
ALTER TABLE public.text_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.text_drafts FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.text_draft_json(p_doc TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT jsonb_build_object('rev', d.rev, 'title', d.title, 'body', d.body, 'saved_at', d.saved_at, 'saved_by', p.full_name)
     FROM public.text_drafts d LEFT JOIN public.profiles p ON p.id = d.saved_by WHERE d.doc = p_doc),
    jsonb_build_object('rev', 0, 'title', NULL, 'body', NULL, 'saved_at', NULL, 'saved_by', NULL));
$$;
REVOKE ALL ON FUNCTION private.text_draft_json(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.text_draft(p_doc TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the Chairman and the CEOs can open a draft' USING ERRCODE = '42501';
  END IF;
  RETURN private.text_draft_json(p_doc);
END;
$$;

-- Which texts have a draft waiting. Empty for everybody else.
CREATE OR REPLACE FUNCTION public.text_draft_docs()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(d.doc ORDER BY d.doc), '{}')
  FROM public.text_drafts d WHERE d.body IS NOT NULL AND (SELECT private.is_current_user_ceo());
$$;

-- p_seen is the revision the writer started from (0: none). p_body NULL throws the draft away.
CREATE OR REPLACE FUNCTION public.save_text_draft(p_doc TEXT, p_title TEXT, p_body TEXT, p_seen INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the Chairman and the CEOs can write a draft' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('text_draft:' || p_doc));
  IF COALESCE((SELECT d.rev FROM public.text_drafts d WHERE d.doc = p_doc), 0) <> COALESCE(p_seen, 0) THEN
    RAISE EXCEPTION 'This draft was changed or published somewhere else while you were writing. Copy your text, open it again and put it in.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.text_drafts AS d (doc, title, body, saved_by) VALUES (p_doc, p_title, p_body, (SELECT auth.uid()))
  ON CONFLICT (doc) DO UPDATE SET rev = d.rev + 1, title = EXCLUDED.title, body = EXCLUDED.body, saved_by = EXCLUDED.saved_by, saved_at = now();
  RETURN private.text_draft_json(p_doc);
END;
$$;

-- Published: the draft is done, in the same transaction.
CREATE OR REPLACE FUNCTION private.empty_text_draft()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.text_drafts SET rev = rev + 1, title = NULL, body = NULL, saved_at = now()
  WHERE body IS NOT NULL
    AND doc = CASE TG_TABLE_NAME WHEN 'conduct_versions' THEN 'conduct' ELSE 'handbook:' || (to_jsonb(NEW) ->> 'key') || ':' || (to_jsonb(NEW) ->> 'lang') END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.empty_text_draft() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_handbook_versions_draft ON public.handbook_versions;
CREATE TRIGGER trg_handbook_versions_draft AFTER INSERT ON public.handbook_versions FOR EACH ROW EXECUTE FUNCTION private.empty_text_draft();
DROP TRIGGER IF EXISTS trg_conduct_versions_draft ON public.conduct_versions;
CREATE TRIGGER trg_conduct_versions_draft AFTER INSERT ON public.conduct_versions FOR EACH ROW EXECUTE FUNCTION private.empty_text_draft();

REVOKE ALL ON FUNCTION public.text_draft(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.text_draft_docs() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_text_draft(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.text_draft(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.text_draft_docs() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_text_draft(TEXT, TEXT, TEXT, INTEGER) TO authenticated;
