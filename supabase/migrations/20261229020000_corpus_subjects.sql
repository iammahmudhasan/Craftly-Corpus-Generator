-- Who writes about what: every member takes one subject for their batches (docs/decisions/0052). Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.corpus_subjects (
  key TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z_]{2,39}$'),
  name TEXT NOT NULL,
  name_bn TEXT NOT NULL,
  covers TEXT NOT NULL,
  position SMALLINT NOT NULL
);
INSERT INTO public.corpus_subjects (key, name, name_bn, covers, position) VALUES
  ('law', 'Law and rights', 'আইন ও অধিকার', 'Acts, rules, labour, tenancy, consumer rights, court steps', 1),
  ('health', 'Health and medicine', 'স্বাস্থ্য ও চিকিৎসা', 'Guidelines, medicine leaflets, public health, hospital work', 2),
  ('farming', 'Farming, fish and food', 'কৃষি, মাছ ও খাদ্য', 'Crops, pests, soil, livestock, fisheries, food safety', 3),
  ('banking', 'Banking and money', 'ব্যাংকিং ও টাকা', 'Loans, mobile banking, savings, insurance, circulars', 4),
  ('tax_business', 'Tax and business', 'কর ও ব্যবসা', 'VAT, income tax, trade licence, imports, accounts', 5),
  ('government', 'Government services', 'সরকারি সেবা', 'NID, passport, land records, tenders, local government', 6),
  ('disaster_climate', 'Weather and disasters', 'আবহাওয়া ও দুর্যোগ', 'Floods, cyclones, warnings, climate, relief', 7),
  ('education', 'Education', 'শিক্ষা', 'School subjects, teaching, exams, admission, scholarships', 8),
  ('engineering', 'Engineering and energy', 'প্রকৌশল ও জ্বালানি', 'Electricity, buildings, bridges, machines, standards', 9),
  ('science_maths', 'Science and mathematics', 'বিজ্ঞান ও গণিত', 'Physics, chemistry, biology, proofs, statistics', 10),
  ('software', 'Software and computers', 'সফটওয়্যার ও কম্পিউটার', 'Code, documentation, networks, security, data', 11),
  ('transport_travel', 'Transport and travel', 'যাতায়াত ও ভ্রমণ', 'Roads, rail, ports, aviation, logistics, traffic rules', 12),
  ('history_culture', 'History, language and culture', 'ইতিহাস, ভাষা ও সংস্কৃতি', 'Bangla literature, history, places, religion, art', 13),
  ('work_life', 'Work and daily life', 'কাজ ও দৈনন্দিন জীবন', 'Jobs, letters, customer service, family, sport', 14)
ON CONFLICT (key) DO NOTHING;
ALTER TABLE public.corpus_subjects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_subjects FROM PUBLIC, anon, authenticated;

-- One open row per member; an earlier choice keeps its row with an end.
CREATE TABLE IF NOT EXISTS public.corpus_subject_choices (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject TEXT NOT NULL REFERENCES public.corpus_subjects(key),
  chosen_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  zips_at_start BIGINT NOT NULL DEFAULT 0,
  zips_at_end BIGINT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_corpus_subject_choices_open ON public.corpus_subject_choices (user_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_corpus_subject_choices_user ON public.corpus_subject_choices (user_id, started_at);
CREATE INDEX IF NOT EXISTS idx_corpus_subject_choices_subject ON public.corpus_subject_choices (subject);
CREATE INDEX IF NOT EXISTS idx_corpus_subject_choices_chosen_by ON public.corpus_subject_choices (chosen_by);
ALTER TABLE public.corpus_subject_choices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_subject_choices FROM PUBLIC, anon, authenticated;

-- The subjects, who has them, and the archives uploaded while the uploader had that subject. The counts come from the
-- leaderboard, which already keeps them: counting corpus_uploads took most of a second for every opening of the page.
-- `waiting` (people who uploaded in 14 days and have no subject) is for those who run the workspace.
CREATE OR REPLACE FUNCTION public.corpus_subject_board()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin BOOLEAN := (SELECT private.is_current_user_admin());
BEGIN
  IF NOT (SELECT private.in_company()) AND NOT v_admin THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'mine', (SELECT c.subject FROM public.corpus_subject_choices c WHERE c.user_id = (SELECT auth.uid()) AND c.ended_at IS NULL),
    'can_assign', v_admin,
    'subjects', (
      SELECT jsonb_agg(jsonb_build_object('key', s.key, 'name', s.name, 'name_bn', s.name_bn, 'covers', s.covers,
        'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) ORDER BY c.started_at), '[]'::jsonb)
                   FROM public.corpus_subject_choices c JOIN public.profiles p ON p.id = c.user_id
                   WHERE c.subject = s.key AND c.ended_at IS NULL
                     AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = c.user_id AND m.dismissed_at IS NOT NULL)),
        'archives', (SELECT COALESCE(sum(GREATEST(COALESCE(c.zips_at_end, l.active_count, 0) - c.zips_at_start, 0)), 0)
                     FROM public.corpus_subject_choices c LEFT JOIN public.corpus_leaderboard_stats l ON l.user_id = c.user_id
                     WHERE c.subject = s.key)) ORDER BY s.position)
      FROM public.corpus_subjects s),
    'waiting', CASE WHEN v_admin THEN (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) ORDER BY p.full_name), '[]'::jsonb)
      FROM public.profiles p
      WHERE EXISTS (SELECT 1 FROM public.corpus_leaderboard_stats l WHERE l.user_id = p.id AND l.last_upload_at > now() - INTERVAL '14 days')
        AND NOT EXISTS (SELECT 1 FROM public.corpus_subject_choices c WHERE c.user_id = p.id AND c.ended_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.id AND m.dismissed_at IS NOT NULL)) END);
END;
$$;

-- A member for themselves; those who run the workspace for anybody.
CREATE OR REPLACE FUNCTION public.choose_corpus_subject(p_subject TEXT, p_user UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (SELECT auth.uid());
  v_user UUID := COALESCE(p_user, v_me);
  v_admin BOOLEAN := (SELECT private.is_current_user_admin());
  v_zips BIGINT;
BEGIN
  IF v_me IS NULL OR NOT ((SELECT private.in_company()) OR v_admin) OR (v_user <> v_me AND NOT v_admin) THEN
    RAISE EXCEPTION 'You can choose a subject only for yourself' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.corpus_subjects s WHERE s.key = p_subject) THEN
    RAISE EXCEPTION 'There is no such subject' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('corpus_subject:' || v_user));
  IF EXISTS (SELECT 1 FROM public.corpus_subject_choices c WHERE c.user_id = v_user AND c.ended_at IS NULL AND c.subject = p_subject) THEN
    RETURN;
  END IF;
  v_zips := COALESCE((SELECT l.active_count FROM public.corpus_leaderboard_stats l WHERE l.user_id = v_user), 0);
  UPDATE public.corpus_subject_choices SET ended_at = now(), zips_at_end = v_zips WHERE user_id = v_user AND ended_at IS NULL;
  INSERT INTO public.corpus_subject_choices (user_id, subject, chosen_by, zips_at_start) VALUES (v_user, p_subject, v_me, v_zips);
END;
$$;

REVOKE ALL ON FUNCTION public.corpus_subject_board() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.choose_corpus_subject(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.corpus_subject_board() TO authenticated;
GRANT EXECUTE ON FUNCTION public.choose_corpus_subject(TEXT, UUID) TO authenticated;
