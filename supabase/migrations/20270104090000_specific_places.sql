-- Every position now says what each of its people does (docs/decisions/0088). A position such as AI Engineer has
-- areas of work under it, and a member holds one of them. The list is the one for a company of 100: 42 positions
-- with 100 places. Positions outside it are closed, never deleted, and whoever held one moves to the position that
-- took over its work, as an intern or permanent as before. Training models, testing them and building software move
-- from Operations to Engineering & Research. The Specialized Security Team and the unit outside the departments stay as they are. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.org_areas (
  key TEXT PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{3,120}$'),
  position_key TEXT NOT NULL REFERENCES public.org_positions(key),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 80),
  sort INTEGER NOT NULL DEFAULT 1000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_org_areas_title ON public.org_areas (position_key, lower(title));
ALTER TABLE public.org_areas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.org_areas FROM PUBLIC, anon, authenticated;

-- A closed position is not offered and cannot be given; what was written about it stays.
ALTER TABLE public.org_positions ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;
ALTER TABLE public.org_members
  ADD COLUMN IF NOT EXISTS area_key TEXT REFERENCES public.org_areas(key),
  ADD COLUMN IF NOT EXISTS side_area_key TEXT REFERENCES public.org_areas(key);

-- Whoever writes a place: an area goes when its position goes, and nobody gets a closed position.
CREATE OR REPLACE FUNCTION private.check_org_place()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_areas a WHERE a.key = NEW.area_key AND a.position_key = NEW.position_key) THEN
    NEW.area_key := NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.org_areas a WHERE a.key = NEW.side_area_key AND a.position_key = NEW.side_position_key) THEN
    NEW.side_area_key := NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.org_positions p WHERE p.closed_at IS NOT NULL
      AND ((p.key = NEW.position_key AND (TG_OP = 'INSERT' OR NEW.position_key IS DISTINCT FROM OLD.position_key))
        OR (p.key = NEW.side_position_key AND (TG_OP = 'INSERT' OR NEW.side_position_key IS DISTINCT FROM OLD.side_position_key)))) THEN
    RAISE EXCEPTION 'This position is closed. Choose another one' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.check_org_place() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_org_members_place ON public.org_members;
CREATE TRIGGER trg_org_members_place BEFORE INSERT OR UPDATE ON public.org_members
  FOR EACH ROW EXECUTE FUNCTION private.check_org_place();

-- The open working positions and their order on the page.
INSERT INTO public.org_positions (key, title, level, department, team, sort) VALUES
  ('engineering_research_applied_ai_researcher', 'Applied AI Researcher', 'staff', 'engineering_research', 'Models', 640),
  ('engineering_research_machine_learning_engineer', 'Machine Learning Engineer', 'staff', 'engineering_research', 'Models', 642),
  ('engineering_research_ai_evaluation_engineer', 'AI Evaluation Engineer', 'staff', 'engineering_research', 'Models', 644),
  ('engineering_research_ai_engineer', 'AI Engineer', 'staff', 'engineering_research', 'Models', 646),
  ('engineering_research_full_stack_engineer', 'Full-Stack Engineer', 'staff', 'engineering_research', 'Software and machines', 650),
  ('engineering_research_desktop_mobile_app_engineer', 'Desktop & Mobile App Engineer', 'staff', 'engineering_research', 'Software and machines', 652),
  ('engineering_research_platform_engineer', 'Platform Engineer', 'staff', 'engineering_research', 'Software and machines', 654),
  ('engineering_research_peer_to_peer_network_engineer', 'Peer-to-Peer Network Engineer', 'staff', 'engineering_research', 'Software and machines', 656),
  ('engineering_research_quality_release_engineer', 'Quality & Release Engineer', 'staff', 'engineering_research', 'Product and quality', 660),
  ('engineering_research_product_designer', 'Product Designer', 'staff', 'engineering_research', 'Product and quality', 662),
  ('engineering_research_product_manager', 'Product Manager', 'staff', 'engineering_research', 'Product and quality', 664),
  ('operations_bangla_language_data_specialist', 'Bangla Language Data Specialist', 'staff', 'operations', 'Data', 70),
  ('operations_data_quality_reviewer', 'Data Quality Reviewer', 'staff', 'operations', 'Data', 72),
  ('operations_data_engineer', 'Data Engineer', 'staff', 'operations', 'Data', 74),
  ('operations_data_analyst', 'Data Analyst', 'staff', 'operations', 'Data', 76),
  ('operations_operations_coordinator', 'Operations Coordinator', 'staff', 'operations', 'Data', 78),
  ('marketing_growth_distribution_specialist', 'Growth & Distribution Specialist', 'staff', 'marketing', NULL, 310),
  ('marketing_content_writer', 'Content Writer', 'staff', 'marketing', NULL, 320),
  ('marketing_video_editor_motion_designer', 'Video Editor & Motion Designer', 'staff', 'marketing', NULL, 330),
  ('marketing_graphic_brand_designer', 'Graphic & Brand Designer', 'staff', 'marketing', NULL, 340),
  ('marketing_social_media_manager', 'Social Media Manager', 'staff', 'marketing', NULL, 350),
  ('marketing_community_manager', 'Community Manager', 'staff', 'marketing', NULL, 360),
  ('human_resources_talent_acquisition_specialist', 'Talent Acquisition Specialist', 'staff', 'human_resources', NULL, 410),
  ('human_resources_learning_development_specialist', 'Learning & Development Specialist', 'staff', 'human_resources', NULL, 420),
  ('human_resources_people_operations_specialist', 'People Operations Specialist', 'staff', 'human_resources', NULL, 430),
  ('human_resources_culture_engagement_specialist', 'Culture & Engagement Specialist', 'staff', 'human_resources', NULL, 440),
  ('public_relations_media_relations_specialist', 'Media Relations Specialist', 'staff', 'public_relations', NULL, 560),
  ('public_relations_government_relations_partnerships', 'Government Relations & Partnerships', 'staff', 'public_relations', NULL, 570),
  ('public_relations_events_exhibitions_coordinator', 'Events & Exhibitions Coordinator', 'staff', 'public_relations', NULL, 580),
  ('finance_accountant', 'Accountant', 'staff', 'finance', NULL, 490),
  ('finance_financial_analyst', 'Financial Analyst', 'staff', 'finance', NULL, 500)
ON CONFLICT (key) DO UPDATE SET title = EXCLUDED.title, team = EXCLUDED.team, sort = EXCLUDED.sort;

-- What each place does. The 18 places without a line here are positions of their own: chiefs, heads and single positions.
INSERT INTO public.org_areas (key, position_key, title, sort) VALUES
  ('engineering_research_applied_ai_researcher__bangla_language', 'engineering_research_applied_ai_researcher', 'Bangla language', 10), ('engineering_research_applied_ai_researcher__reasoning', 'engineering_research_applied_ai_researcher', 'Reasoning and calculation', 20), ('engineering_research_applied_ai_researcher__truthfulness', 'engineering_research_applied_ai_researcher', 'Truthfulness', 30), ('engineering_research_applied_ai_researcher__long_text', 'engineering_research_applied_ai_researcher', 'Long text and memory', 40), ('engineering_research_applied_ai_researcher__small_machines', 'engineering_research_applied_ai_researcher', 'Training on small machines', 50),
  ('engineering_research_machine_learning_engineer__main_model', 'engineering_research_machine_learning_engineer', 'Main model training', 10), ('engineering_research_machine_learning_engineer__fine_tuning', 'engineering_research_machine_learning_engineer', 'Fine-tuning', 20), ('engineering_research_machine_learning_engineer__rewards', 'engineering_research_machine_learning_engineer', 'Learning from rewards (RL)', 30), ('engineering_research_machine_learning_engineer__small_fast', 'engineering_research_machine_learning_engineer', 'Small and fast models', 40), ('engineering_research_machine_learning_engineer__serving', 'engineering_research_machine_learning_engineer', 'Serving the model', 50),
  ('engineering_research_ai_evaluation_engineer__bangla', 'engineering_research_ai_evaluation_engineer', 'Bangla tests', 10), ('engineering_research_ai_evaluation_engineer__reasoning', 'engineering_research_ai_evaluation_engineer', 'Reasoning, maths and code tests', 20), ('engineering_research_ai_evaluation_engineer__tools', 'engineering_research_ai_evaluation_engineer', 'Tool and source tests', 30), ('engineering_research_ai_evaluation_engineer__release', 'engineering_research_ai_evaluation_engineer', 'Last test before a release', 40),
  ('engineering_research_ai_engineer__assistant', 'engineering_research_ai_engineer', 'Craftly Alphabet assistant', 10), ('engineering_research_ai_engineer__connections', 'engineering_research_ai_engineer', 'Connections with outside AI', 20), ('engineering_research_ai_engineer__data_making', 'engineering_research_ai_engineer', 'AI that makes data', 30), ('engineering_research_ai_engineer__office_agents', 'engineering_research_ai_engineer', 'Office agents and their limits', 40),
  ('engineering_research_full_stack_engineer__accounts', 'engineering_research_full_stack_engineer', 'Sign-in and accounts', 10), ('engineering_research_full_stack_engineer__chat', 'engineering_research_full_stack_engineer', 'Chat, calls and meetings', 20), ('engineering_research_full_stack_engineer__uploads', 'engineering_research_full_stack_engineer', 'Uploads, CLI and API', 30), ('engineering_research_full_stack_engineer__review', 'engineering_research_full_stack_engineer', 'Review and training pages', 40), ('engineering_research_full_stack_engineer__people', 'engineering_research_full_stack_engineer', 'People and work pages', 50), ('engineering_research_full_stack_engineer__phone', 'engineering_research_full_stack_engineer', 'Phone, speed and notifications', 60),
  ('engineering_research_desktop_mobile_app_engineer__computer', 'engineering_research_desktop_mobile_app_engineer', 'Computer app', 10), ('engineering_research_desktop_mobile_app_engineer__phone', 'engineering_research_desktop_mobile_app_engineer', 'Phone app', 20),
  ('engineering_research_platform_engineer__database', 'engineering_research_platform_engineer', 'Database', 10), ('engineering_research_platform_engineer__machines', 'engineering_research_platform_engineer', 'Machines and network', 20), ('engineering_research_platform_engineer__backups', 'engineering_research_platform_engineer', 'Files and backups', 30), ('engineering_research_platform_engineer__releases', 'engineering_research_platform_engineer', 'Releases and monitoring', 40),
  ('engineering_research_peer_to_peer_network_engineer__splitting', 'engineering_research_peer_to_peer_network_engineer', 'Splitting the work', 10), ('engineering_research_peer_to_peer_network_engineer__connections', 'engineering_research_peer_to_peer_network_engineer', 'Connections between computers', 20), ('engineering_research_peer_to_peer_network_engineer__wrong_results', 'engineering_research_peer_to_peer_network_engineer', 'Catching wrong results', 30), ('engineering_research_peer_to_peer_network_engineer__test_network', 'engineering_research_peer_to_peer_network_engineer', 'Test network', 40),
  ('engineering_research_quality_release_engineer__website', 'engineering_research_quality_release_engineer', 'Website and phone', 10), ('engineering_research_quality_release_engineer__permissions', 'engineering_research_quality_release_engineer', 'Server and permissions', 20), ('engineering_research_quality_release_engineer__releases', 'engineering_research_quality_release_engineer', 'Model, CLI and app releases', 30),
  ('engineering_research_product_designer__new_pages', 'engineering_research_product_designer', 'New pages', 10), ('engineering_research_product_designer__one_look', 'engineering_research_product_designer', 'One look everywhere', 20),
  ('operations_bangla_language_data_specialist__law', 'operations_bangla_language_data_specialist', 'Law, tax and government services', 10), ('operations_bangla_language_data_specialist__health', 'operations_bangla_language_data_specialist', 'Health, farming and disasters', 20), ('operations_bangla_language_data_specialist__money', 'operations_bangla_language_data_specialist', 'Money, work and transport', 30), ('operations_bangla_language_data_specialist__science', 'operations_bangla_language_data_specialist', 'Education, science and technology', 40), ('operations_bangla_language_data_specialist__language', 'operations_bangla_language_data_specialist', 'Language, history and writing rules', 50),
  ('operations_data_quality_reviewer__quotes_law', 'operations_data_quality_reviewer', 'Quotes: law, tax and government', 10), ('operations_data_quality_reviewer__quotes_life', 'operations_data_quality_reviewer', 'Quotes: health, farming, money and daily life', 20), ('operations_data_quality_reviewer__quotes_science', 'operations_data_quality_reviewer', 'Quotes: science, education and history', 30), ('operations_data_quality_reviewer__pages_english', 'operations_data_quality_reviewer', 'Changed pages: English', 40), ('operations_data_quality_reviewer__pages_bangla', 'operations_data_quality_reviewer', 'Changed pages: Bangla and mixed', 50), ('operations_data_quality_reviewer__script_marks', 'operations_data_quality_reviewer', 'Script marks', 60), ('operations_data_quality_reviewer__repeats', 'operations_data_quality_reviewer', 'Repeated cases and small faults', 70), ('operations_data_quality_reviewer__new_reading', 'operations_data_quality_reviewer', 'New uploads: search and reading', 80), ('operations_data_quality_reviewer__new_tools', 'operations_data_quality_reviewer', 'New uploads: calculation and tools', 90), ('operations_data_quality_reviewer__coding_tasks', 'operations_data_quality_reviewer', 'Coding tasks', 100),
  ('operations_data_engineer__storage', 'operations_data_engineer', 'Upload to storage', 10), ('operations_data_engineer__training_sets', 'operations_data_engineer', 'Training sets', 20), ('operations_data_engineer__sources', 'operations_data_engineer', 'Sources and licences', 30),
  ('operations_data_analyst__gaps', 'operations_data_analyst', 'Data gaps', 10), ('operations_data_analyst__numbers', 'operations_data_analyst', 'Company numbers', 20),
  ('operations_operations_coordinator__schedule', 'operations_operations_coordinator', 'Data team schedule', 10), ('operations_operations_coordinator__between', 'operations_operations_coordinator', 'Between departments', 20),
  ('marketing_growth_distribution_specialist__ads', 'marketing_growth_distribution_specialist', 'Ads and campaigns', 10), ('marketing_growth_distribution_specialist__search', 'marketing_growth_distribution_specialist', 'Search and website', 20),
  ('marketing_content_writer__bangla', 'marketing_content_writer', 'Bangla writing', 10), ('marketing_content_writer__english', 'marketing_content_writer', 'English and product writing', 20),
  ('marketing_video_editor_motion_designer__product', 'marketing_video_editor_motion_designer', 'Product videos', 10), ('marketing_video_editor_motion_designer__short', 'marketing_video_editor_motion_designer', 'Short videos', 20), ('marketing_video_editor_motion_designer__stories', 'marketing_video_editor_motion_designer', 'Stories and animation', 30),
  ('marketing_graphic_brand_designer__brand', 'marketing_graphic_brand_designer', 'Brand and campaigns', 10), ('marketing_graphic_brand_designer__daily', 'marketing_graphic_brand_designer', 'Daily design', 20),
  ('marketing_social_media_manager__facebook', 'marketing_social_media_manager', 'Facebook, Instagram and TikTok', 10), ('marketing_social_media_manager__linkedin', 'marketing_social_media_manager', 'LinkedIn, X and YouTube', 20),
  ('human_resources_talent_acquisition_specialist__engineers', 'human_resources_talent_acquisition_specialist', 'Engineers and researchers', 10), ('human_resources_talent_acquisition_specialist__others', 'human_resources_talent_acquisition_specialist', 'All other positions', 20),
  ('human_resources_learning_development_specialist__new_members', 'human_resources_learning_development_specialist', 'New members and interns', 10), ('human_resources_learning_development_specialist__classes', 'human_resources_learning_development_specialist', 'Skill classes', 20),
  ('human_resources_people_operations_specialist__papers', 'human_resources_people_operations_specialist', 'Attendance, leave and papers', 10), ('human_resources_people_operations_specialist__changes', 'human_resources_people_operations_specialist', 'Work talks and position changes', 20),
  ('public_relations_government_relations_partnerships__government', 'public_relations_government_relations_partnerships', 'Government and policy', 10), ('public_relations_government_relations_partnerships__partners', 'public_relations_government_relations_partnerships', 'Partners, universities and grants', 20),
  ('finance_accountant__writing', 'finance_accountant', 'Writing the books', 10), ('finance_accountant__checking', 'finance_accountant', 'Checking the books', 20)
ON CONFLICT (key) DO UPDATE SET title = EXCLUDED.title, sort = EXCLUDED.sort;

UPDATE public.departments SET description = 'Trains, tests and runs the models, and builds the workspace, our own machines and the peer-to-peer network.' WHERE id = 'engineering_research';
UPDATE public.departments SET description = 'Makes, checks and keeps the data the models learn from. The Security Team is here.' WHERE id = 'operations';

CREATE OR REPLACE VIEW private.org_seats AS
  SELECT s.user_id, s.position_key, s.branch, s.interim, s.intern, s.side, p.level, p.unit AS special,
         CASE WHEN p.unit = 'intelligence' THEN 'intelligence' ELSE p.department END AS unit, s.area_key
  FROM (
    SELECT m.user_id, m.position_key, m.branch, m.interim, m.intern, false AS side, m.area_key
    FROM public.org_members m WHERE m.dismissed_at IS NULL AND m.position_key IS NOT NULL
    UNION ALL
    SELECT m.user_id, m.side_position_key, m.branch, false, true, true, m.side_area_key
    FROM public.org_members m WHERE m.dismissed_at IS NULL AND m.side_position_key IS NOT NULL
  ) s JOIN public.org_positions p ON p.key = s.position_key;
REVOKE ALL ON private.org_seats FROM PUBLIC, anon, authenticated;

-- The title everybody sees says the work too: "AI Engineer · Craftly Alphabet assistant".
CREATE OR REPLACE FUNCTION private.write_position_title(p_user uuid)
 RETURNS text
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
  UPDATE public.profiles pr SET position_title = COALESCE(
    (SELECT string_agg(CASE WHEN s.interim THEN 'Interim ' WHEN s.intern THEN 'Intern ' ELSE '' END || CASE WHEN s.special = 'intelligence' THEN 'Member' ELSE p.title || COALESCE(' · ' || a.title, '') END, ' + ' ORDER BY s.side)
     FROM private.org_seats s JOIN public.org_positions p ON p.key = s.position_key LEFT JOIN public.org_areas a ON a.key = s.area_key WHERE s.user_id = p_user), 'Member')
  WHERE pr.id = p_user
  RETURNING pr.position_title;
$$;

CREATE OR REPLACE FUNCTION private.area_title(p_area_key TEXT, p_position_key TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_title TEXT;
BEGIN
  SELECT a.title INTO v_title FROM public.org_areas a WHERE a.key = p_area_key AND a.position_key = p_position_key;
  IF v_title IS NULL THEN
    RAISE EXCEPTION 'Choose an area of work of this position' USING ERRCODE = '22023';
  END IF;
  RETURN v_title;
END;
$$;
REVOKE ALL ON FUNCTION private.area_title(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Placing somebody names the area as well. The functions take one more value, so their older forms go.
DROP FUNCTION IF EXISTS public.set_member_position(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN);
DROP FUNCTION IF EXISTS public.set_member_internship(UUID, TEXT);
DROP FUNCTION IF EXISTS public.place_applicant(UUID, TEXT, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.change_staff_position(UUID, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS private.place_member(public.org_members, TEXT, TEXT, BOOLEAN, BOOLEAN);
DROP FUNCTION IF EXISTS private.place_intern(public.org_members, TEXT);

CREATE OR REPLACE FUNCTION private.place_member(p_row org_members, p_position_key text, p_branch text, p_interim boolean, p_intern boolean, p_area_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_pos public.org_positions;
  v_title TEXT := 'Member';
  v_branch TEXT := p_branch;
  v_interim BOOLEAN := COALESCE(p_interim, false);
  v_intern BOOLEAN := COALESCE(p_intern, false);
  v_leads BOOLEAN;
  v_area TEXT;
BEGIN
  IF p_row.dismissed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This member was dismissed. Bring them back first' USING ERRCODE = '22023';
  END IF;
  IF p_position_key IS NULL THEN
    v_branch := NULL;
    v_interim := false;
    v_intern := false;
  ELSE
    SELECT * INTO v_pos FROM public.org_positions WHERE key = p_position_key;
    IF v_pos.key IS NULL THEN
      RAISE EXCEPTION 'No such position' USING ERRCODE = 'P0002';
    END IF;
    IF NOT private.conduct_signed(p_row.user_id) THEN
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
    IF v_intern AND (v_pos.level <> 'staff' OR v_pos.single_seat) THEN
      RAISE EXCEPTION 'This position cannot be held as an intern' USING ERRCODE = '22023';
    END IF;
    v_title := CASE WHEN v_interim THEN 'Interim ' WHEN v_intern THEN 'Intern ' ELSE '' END || v_pos.title;
    IF p_area_key IS NOT NULL THEN
      v_area := private.area_title(p_area_key, p_position_key);
      v_title := v_title || ' · ' || v_area;
    END IF;
  END IF;
  v_leads := COALESCE(v_pos.level IN ('chairman', 'ceo'), false);

  -- An internship runs next to a permanent position; it ends when that is gone or becomes the same one.
  IF p_row.side_position_key IS NOT NULL AND (v_intern OR v_pos.key IS NULL OR v_pos.level NOT IN ('chief', 'head', 'staff')
     OR v_pos.key = p_row.side_position_key
     OR (v_pos.level = 'chief' AND v_pos.department = (SELECT p.department FROM public.org_positions p WHERE p.key = p_row.side_position_key))) THEN
    PERFORM private.end_internship(p_row.user_id);
  END IF;

  BEGIN
    UPDATE public.org_members
    SET position_key = p_position_key, area_key = CASE WHEN p_position_key IS NOT NULL THEN p_area_key END, branch = v_branch, interim = v_interim, intern = v_intern, single_seat = COALESCE(v_pos.single_seat, false), updated_at = now()
    WHERE user_id = p_row.user_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Someone already holds this position. Remove them from it first' USING ERRCODE = '23505';
  END;
  UPDATE public.profiles
  SET department = CASE WHEN v_pos.key IS NULL OR v_pos.level = 'member' THEN 'operations' ELSE COALESCE(v_pos.department, department) END,
      -- The Chairman and the CEOs run the workspace; those powers end with the position.
      role = CASE WHEN v_leads THEN 'admin' WHEN is_ceo THEN 'contributor' ELSE role END,
      is_ceo = v_leads
  WHERE id = p_row.user_id;
  PERFORM private.write_position_title(p_row.user_id);
  INSERT INTO public.org_events (member_id, actor_id, action, detail)
  VALUES (p_row.user_id, auth.uid(), CASE WHEN p_position_key IS NULL THEN 'removed' ELSE 'placed' END, v_title || COALESCE(' (' || v_branch || ')', ''));
  PERFORM public.record_user_notifications(ARRAY[p_row.user_id], 'position',
    CASE WHEN p_position_key IS NULL OR v_pos.unit = 'intelligence' THEN 'Your position has changed' WHEN p_row.intern AND NOT v_intern AND p_row.position_key = p_position_key THEN 'You are no longer an intern. You are now ' || v_title
         WHEN v_intern THEN 'You are now an ' || v_title WHEN v_pos.level = 'member' OR v_pos.key LIKE '%\_member' THEN 'You are now a ' || v_title ELSE 'You are now ' || v_title END,
    CASE WHEN p_position_key IS NULL THEN 'You have no position at the moment.' WHEN v_pos.unit = 'intelligence' THEN 'Open Department to see it.' ELSE 'Your unit is waiting for you in Chat.' END,
    CASE WHEN v_pos.unit = 'intelligence' THEN '/#department' ELSE '/#chat' END, NULL, 0);
  RETURN jsonb_build_object('user_id', p_row.user_id, 'title', v_title);
END;
$$;
REVOKE ALL ON FUNCTION private.place_member(public.org_members, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.place_intern(p_row public.org_members, p_position_key TEXT, p_area_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_own public.org_positions;
  v_pos public.org_positions;
  v_title TEXT;
BEGIN
  IF p_row.side_position_key IS NOT DISTINCT FROM p_position_key AND p_row.side_area_key IS NOT DISTINCT FROM p_area_key THEN
    RETURN;
  END IF;
  IF p_position_key IS NULL THEN
    PERFORM private.end_internship(p_row.user_id);
    PERFORM private.write_position_title(p_row.user_id);
    PERFORM public.record_user_notifications(ARRAY[p_row.user_id], 'position', 'Your internship has ended', 'Your own position stays as it is.', '/#department', NULL, 0);
    RETURN;
  END IF;
  SELECT * INTO v_own FROM public.org_positions WHERE key = p_row.position_key;
  SELECT * INTO v_pos FROM public.org_positions WHERE key = p_position_key;
  IF p_row.dismissed_at IS NOT NULL OR p_row.intern OR v_own.key IS NULL OR v_own.level NOT IN ('chief', 'head', 'staff') THEN
    RAISE EXCEPTION 'Only somebody with a permanent position in a department can be an intern next to it' USING ERRCODE = '22023';
  END IF;
  IF v_pos.key IS NULL THEN
    RAISE EXCEPTION 'No such position' USING ERRCODE = 'P0002';
  END IF;
  IF v_pos.level <> 'staff' OR v_pos.single_seat THEN
    RAISE EXCEPTION 'This position cannot be held as an intern' USING ERRCODE = '22023';
  END IF;
  IF v_pos.key = v_own.key THEN
    RAISE EXCEPTION 'They already hold this position' USING ERRCODE = '22023';
  END IF;
  v_title := 'Intern ' || v_pos.title || COALESCE(' · ' || CASE WHEN p_area_key IS NOT NULL THEN private.area_title(p_area_key, p_position_key) END, '');
  IF v_own.level = 'chief' AND v_own.department = v_pos.department THEN
    RAISE EXCEPTION 'A chief cannot be an intern in the department they lead' USING ERRCODE = '22023';
  END IF;
  -- Other work in the same internship is no new internship.
  IF p_row.side_position_key IS DISTINCT FROM p_position_key THEN
    PERFORM private.end_internship(p_row.user_id);
  END IF;
  UPDATE public.org_members SET side_position_key = p_position_key, side_area_key = p_area_key, updated_at = now() WHERE user_id = p_row.user_id;
  PERFORM private.write_position_title(p_row.user_id);
  INSERT INTO public.org_events (member_id, actor_id, action, detail) VALUES (p_row.user_id, auth.uid(), 'intern_started', v_title);
  PERFORM public.record_user_notifications(ARRAY[p_row.user_id], 'position', 'You are now also an ' || v_title,
    'You keep your own position. The department is open for you in Chat.', '/#chat', NULL, 0);
END;
$$;
REVOKE ALL ON FUNCTION private.place_intern(public.org_members, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_member_position(p_user_id UUID, p_position_key TEXT, p_branch TEXT DEFAULT NULL, p_interim BOOLEAN DEFAULT false, p_intern BOOLEAN DEFAULT false, p_area_key TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN private.place_member(private.org_begin_change(p_user_id), p_position_key, p_branch, p_interim, p_intern, p_area_key);
END;
$$;
REVOKE ALL ON FUNCTION public.set_member_position(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_position(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_member_internship(p_user_id UUID, p_position_key TEXT, p_area_key TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.place_intern(private.org_begin_change(p_user_id), p_position_key, p_area_key);
END;
$$;
REVOKE ALL ON FUNCTION public.set_member_internship(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_internship(UUID, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.place_applicant(p_request UUID, p_position_key TEXT, p_branch TEXT DEFAULT NULL, p_intern BOOLEAN DEFAULT false, p_area_key TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unit TEXT := (SELECT private.my_led_unit());
  v_key TEXT := private.led_position(p_position_key, v_unit);
  v_ask public.department_shift_requests;
  v_row public.org_members;
  v_from TEXT;
  v_old UUID[];
BEGIN
  SELECT * INTO v_ask FROM public.department_shift_requests r WHERE r.id = p_request AND r.to_department = v_unit;
  IF v_ask.id IS NULL THEN
    RAISE EXCEPTION 'This request is not for your department' USING ERRCODE = '42501';
  END IF;
  -- The member first and then the request, as when a CEO places somebody, so two answers never wait for each other.
  INSERT INTO public.org_members (user_id) VALUES (v_ask.requester_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_row FROM public.org_members WHERE user_id = v_ask.requester_id FOR UPDATE;
  SELECT * INTO v_ask FROM public.department_shift_requests r WHERE r.id = p_request FOR UPDATE;
  IF v_ask.status <> 'pending' THEN
    RAISE EXCEPTION 'This request was already decided' USING ERRCODE = '22023';
  ELSIF NOT (SELECT auth.uid()) = ANY (private.join_request_leads(v_ask.requester_id, v_ask.to_department, v_ask.branch, v_ask.as_intern)) THEN
    RAISE EXCEPTION 'A CEO decides on this request' USING ERRCODE = '42501';
  END IF;
  IF v_ask.as_intern THEN
    PERFORM private.place_intern(v_row, v_key, p_area_key);
    RETURN;
  END IF;
  SELECT p.department INTO v_from FROM public.org_positions p WHERE p.key = v_row.position_key;
  PERFORM private.place_member(v_row, v_key, COALESCE(v_row.branch, v_ask.branch, p_branch), false, p_intern, p_area_key);
  -- The department they leave hears of it.
  IF v_from <> v_unit THEN
    v_old := private.join_request_leads(v_ask.requester_id, v_from, v_row.branch, true);
    IF cardinality(v_old) > 0 THEN
      PERFORM public.record_user_notifications(v_old, 'position', v_ask.requester_name || ' moved to ' || (SELECT d.name FROM public.departments d WHERE d.id = v_unit),
        'They asked to move, and got a position there.', '/#department', NULL, 0);
    END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.place_applicant(UUID, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_applicant(UUID, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.change_staff_position(p_user_id UUID, p_position_key TEXT, p_intern BOOLEAN DEFAULT false, p_area_key TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unit TEXT := (SELECT private.my_led_unit());
  v_key TEXT := private.led_position(p_position_key, v_unit);
  v_row public.org_members;
BEGIN
  SELECT * INTO v_row FROM public.org_members WHERE user_id = p_user_id FOR UPDATE;
  IF NOT p_user_id = ANY (private.led_member_ids()) OR NOT EXISTS (
    SELECT 1 FROM public.org_positions p WHERE p.key = v_row.position_key AND p.level = 'staff' AND p.department = v_unit) THEN
    RAISE EXCEPTION 'You change the positions of your own staff only' USING ERRCODE = '42501';
  END IF;
  IF v_row.position_key = v_key AND v_row.intern = COALESCE(p_intern, false) AND v_row.area_key IS NOT DISTINCT FROM p_area_key THEN
    RETURN;
  END IF;
  PERFORM private.place_member(v_row, v_key, v_row.branch, false, p_intern, p_area_key);
END;
$$;
REVOKE ALL ON FUNCTION public.change_staff_position(UUID, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_staff_position(UUID, TEXT, BOOLEAN, TEXT) TO authenticated, service_role;

-- The company grows by adding: a position, or an area of work in one.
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
  -- A closed position comes back as it was, with its areas and its handbook.
  UPDATE public.org_positions p SET closed_at = NULL WHERE p.closed_at IS NOT NULL AND lower(p.title) = lower(v_title) AND p.department = p_department RETURNING p.key INTO v_key;
  IF v_key IS NOT NULL THEN
    RETURN v_key;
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

CREATE OR REPLACE FUNCTION public.add_org_area(p_position_key TEXT, p_title TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_title TEXT := regexp_replace(trim(COALESCE(p_title, '')), '\s+', ' ', 'g');
  v_key TEXT := 'custom_' || replace(gen_random_uuid()::TEXT, '-', '');
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can add areas of work' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_title) NOT BETWEEN 3 AND 80 THEN
    RAISE EXCEPTION 'The name of an area has 3 to 80 characters' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.org_positions p WHERE p.key = p_position_key AND p.level = 'staff' AND NOT p.single_seat AND p.closed_at IS NULL) THEN
    RAISE EXCEPTION 'Only a working position has areas' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.org_areas (key, position_key, title) VALUES (v_key, p_position_key, v_title);
  RETURN v_key;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'This position already has this area' USING ERRCODE = '23505';
END;
$$;
REVOKE ALL ON FUNCTION public.add_org_area(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_org_area(TEXT, TEXT) TO authenticated, service_role;

-- What the pages read.
CREATE OR REPLACE FUNCTION public.org_chart()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_sees BOOLEAN := (SELECT private.sees_special_unit());
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = auth.uid())
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = auth.uid() AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN (WITH seats AS (
    SELECT s.user_id, CASE WHEN s.special = 'intelligence' AND NOT v_sees THEN 'member' ELSE s.position_key END AS position_key, CASE WHEN v_sees OR s.special IS DISTINCT FROM 'intelligence' THEN s.area_key END AS area_key, s.branch, s.interim, s.intern
    FROM private.org_seats s
  ), held AS (
    SELECT m.user_id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url, m.position_key, m.area_key, m.branch, m.interim, m.intern,
           row_number() OVER (PARTITION BY m.position_key, m.branch ORDER BY m.interim, m.intern, pr.full_name, m.user_id) AS place,
           count(*) OVER (PARTITION BY m.position_key, m.branch) AS total
    FROM seats m JOIN public.profiles pr ON pr.id = m.user_id
  ) SELECT jsonb_build_object(
    'can_manage', (SELECT private.is_current_user_ceo()),
    'positions', (SELECT jsonb_agg(jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level,
        'department', p.department, 'team', p.team, 'unit', p.unit, 'single_seat', p.single_seat) ORDER BY p.sort, p.title)
      FROM public.org_positions p WHERE p.closed_at IS NULL AND (v_sees OR p.unit IS DISTINCT FROM 'intelligence')),
    'areas', (SELECT COALESCE(jsonb_agg(jsonb_build_object('key', a.key, 'position_key', a.position_key, 'title', a.title) ORDER BY a.sort, a.title), '[]'::JSONB)
      FROM public.org_areas a JOIN public.org_positions p ON p.key = a.position_key WHERE p.closed_at IS NULL AND (v_sees OR p.unit IS DISTINCT FROM 'intelligence')),
    'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', h.user_id, 'name', h.name, 'avatar_url', h.avatar_url,
        'position_key', h.position_key, 'area_key', h.area_key, 'branch', h.branch, 'interim', h.interim, 'intern', h.intern) ORDER BY h.interim, h.intern, h.name), '[]'::JSONB)
      FROM held h WHERE h.place <= 30),
    'more', (SELECT COALESCE(jsonb_agg(jsonb_build_object('position_key', h.position_key, 'branch', h.branch, 'count', h.total - 30)), '[]'::JSONB)
      FROM held h WHERE h.place = 31)
  ));
END;
$$;

CREATE OR REPLACE FUNCTION public.org_people(p_search text DEFAULT ''::text, p_filter text DEFAULT 'all'::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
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
             COALESCE((SELECT p.title FROM public.org_positions p WHERE p.key = m.position_key AND p.unit = 'intelligence'), pr.position_title) AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim, COALESCE(m.intern, false) AS intern, m.side_position_key, m.area_key, m.side_area_key, m.dismissed_at,
             CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
             s.version AS signed_version, s.signed_at, s.legal_name
      FROM public.profiles pr
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN LATERAL (SELECT c.version, c.signed_at, c.legal_name FROM public.conduct_signatures c
                         WHERE c.user_id = pr.id ORDER BY c.version DESC LIMIT 1) s ON true
    ), found AS (
      SELECT * FROM everyone e
      WHERE (COALESCE(p_filter, 'all') = 'all' AND e.status <> 'dismissed' OR e.status = p_filter
             OR p_filter = 'intern' AND (e.intern OR e.side_position_key IS NOT NULL))
        AND (e.name ILIKE v_like OR e.email ILIKE v_like OR e.title ILIKE v_like OR e.legal_name ILIKE v_like)
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM found),
      'counts', (SELECT jsonb_build_object('waiting', count(*) FILTER (WHERE status = 'waiting'), 'member', count(*) FILTER (WHERE status = 'member'), 'placed', count(*) FILTER (WHERE status = 'placed'),
                   'intern', count(*) FILTER (WHERE intern OR side_position_key IS NOT NULL),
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

CREATE OR REPLACE FUNCTION public.org_person(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can open the people database' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT jsonb_build_object('id', pr.id, 'name', COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)), 'email', pr.email,
      'avatar_url', pr.avatar_url, 'title', COALESCE((SELECT p.title FROM public.org_positions p WHERE p.key = m.position_key AND p.unit = 'intelligence'), pr.position_title), 'joined_at', pr.created_at, 'position_key', m.position_key, 'branch', m.branch,
      'interim', COALESCE(m.interim, false), 'intern', COALESCE(m.intern, false), 'side_position_key', m.side_position_key, 'area_key', m.area_key, 'side_area_key', m.side_area_key,
      'status', CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END,
      'may_reapply', COALESCE(m.may_reapply, false), 'signed_version', s.version, 'signed_at', s.signed_at, 'legal_name', s.legal_name)
    FROM public.profiles pr
    LEFT JOIN public.org_members m ON m.user_id = pr.id
    LEFT JOIN LATERAL (SELECT c.version, c.signed_at, c.legal_name FROM public.conduct_signatures c WHERE c.user_id = pr.id ORDER BY c.version DESC LIMIT 1) s ON true
    WHERE pr.id = p_user_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.conduct_people(p_search text DEFAULT ''::text, p_filter text DEFAULT 'signed'::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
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
             COALESCE((SELECT p.title FROM public.org_positions p WHERE p.key = m.position_key AND p.unit = 'intelligence'), pr.position_title) AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim, COALESCE(m.intern, false) AS intern, m.side_position_key, m.area_key, m.side_area_key,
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

CREATE OR REPLACE FUNCTION public.department_people(p_unit TEXT, p_search TEXT, p_tz TEXT, p_offset INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_ceo BOOLEAN := (SELECT private.is_current_user_ceo());
  v_led_ids UUID[] := (SELECT private.led_people_ids());
  v_staff_ids UUID[] := (SELECT private.led_member_ids());
  v_today DATE := (now() AT TIME ZONE p_tz)::DATE;
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  IF NOT v_ceo AND NOT COALESCE(p_unit = ANY ((SELECT private.my_units())::TEXT[]), false) THEN
    RAISE EXCEPTION 'This is not your department' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH seats AS (
      -- One row per person, also with two positions in the same department.
      SELECT s.user_id AS id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url,
             string_agg(CASE WHEN s.intern THEN 'Intern ' ELSE '' END || p.title || COALESCE(' · ' || a.title, ''), ' + ' ORDER BY s.side) AS title,
             (array_agg(s.level ORDER BY s.side))[1] AS level, (array_agg(s.special ORDER BY s.side))[1] AS unit, max(s.branch) AS branch,
             bool_and(s.intern) AS intern, (array_agg(p.sort ORDER BY s.side))[1] AS sort
      FROM private.org_seats s JOIN public.org_positions p ON p.key = s.position_key LEFT JOIN public.org_areas a ON a.key = s.area_key JOIN public.profiles pr ON pr.id = s.user_id
      WHERE s.unit = p_unit
      GROUP BY s.user_id, pr.full_name, pr.avatar_url
    ), found AS (
      SELECT e.*, (v_ceo OR e.id = v_uid OR e.id = ANY (v_led_ids)) AS seen,
             row_number() OVER (ORDER BY array_position(ARRAY['chief', 'head', 'staff', 'member'], e.level), e.intern, e.sort, e.name, e.id) AS place
      FROM seats e
      WHERE e.name ILIKE v_like OR e.title ILIKE v_like
    ), page AS (
      SELECT * FROM found ORDER BY place LIMIT 50 OFFSET GREATEST(COALESCE(p_offset, 0), 0)
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM found),
      'rows', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'avatar_url', g.avatar_url, 'title', g.title, 'level', g.level,
          'unit', g.unit, 'branch', g.branch,
          -- What a chief or head can change: the working position of their own staff.
          'place', CASE WHEN g.id = ANY (v_staff_ids) THEN (SELECT jsonb_build_object('key', s.position_key, 'area_key', s.area_key, 'intern', s.intern) FROM private.org_seats s WHERE s.user_id = g.id AND NOT s.side AND s.level = 'staff' AND s.unit = p_unit) END,
          'activity', CASE WHEN g.seen THEN (
            WITH ups AS (
              SELECT (u.created_at AT TIME ZONE p_tz)::DATE AS day, count(*) AS n FROM public.corpus_uploads u
              WHERE u.uploaded_by = g.id AND u.is_trashed = false AND u.status <> 'failed' AND u.created_at > now() - interval '31 days' GROUP BY 1
            ), att AS (
              SELECT a.attendance_date AS day, a.status FROM public.work_attendance a WHERE a.user_id = g.id AND a.attendance_date > v_today - 30
            )
            SELECT jsonb_build_object(
              'today', (SELECT a.status FROM att a WHERE a.day = v_today),
              'active_days', (SELECT count(*) FROM (SELECT day FROM ups WHERE day > v_today - 30 UNION SELECT day FROM att) d),
              'uploads', (SELECT COALESCE(sum(n), 0) FROM ups WHERE day > v_today - 30),
              'accepted', (SELECT count(*) FROM public.work_tasks t WHERE t.submitted_by = g.id AND t.status = 'accepted' AND t.created_at > now() - interval '30 days'),
              'waiting', (SELECT count(*) FROM public.work_tasks t WHERE t.submitted_by = g.id AND t.status IN ('submitted', 'in_review')))
          ) END) ORDER BY g.place), '[]'::JSONB) FROM page g)
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.my_position()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level, 'department', p.department, 'branch', m.branch,
                            'intern', COALESCE(m.intern, false), 'side_key', m.side_position_key,
                            'area', (SELECT a.title FROM public.org_areas a WHERE a.key = m.area_key), 'side_area', (SELECT a.title FROM public.org_areas a WHERE a.key = m.side_area_key),
                            'has_areas', EXISTS (SELECT 1 FROM public.org_areas a WHERE a.position_key = m.position_key),
                            'side_has_areas', EXISTS (SELECT 1 FROM public.org_areas a WHERE a.position_key = m.side_position_key))
  FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key
  WHERE m.user_id = (SELECT auth.uid());
$$;

-- Everybody who held a closed position: the position that took over the work, the same side, intern or permanent as
-- before, and the area where the old position was exactly that work. Nobody's request to move is answered by this.
DO $$
DECLARE
  v_row RECORD;
  v_title TEXT;
  v_old TEXT[] := '{}';
BEGIN
  ALTER TABLE public.org_members DISABLE TRIGGER trg_org_members_settle;
  FOR v_row IN
    WITH moves (old_key, new_key, area_key) AS (VALUES
    ('operations_llm_application_engineer', 'engineering_research_ai_engineer', NULL),
    ('operations_ai_agent_engineer', 'engineering_research_ai_engineer', 'engineering_research_ai_engineer__office_agents'),
    ('operations_inference_serving_engineer', 'engineering_research_machine_learning_engineer', 'engineering_research_machine_learning_engineer__serving'),
    ('operations_ai_evaluation_engineer', 'engineering_research_ai_evaluation_engineer', NULL),
    ('operations_pre_training_engineer', 'engineering_research_machine_learning_engineer', 'engineering_research_machine_learning_engineer__main_model'),
    ('operations_supervised_fine_tuning_engineer', 'engineering_research_machine_learning_engineer', 'engineering_research_machine_learning_engineer__fine_tuning'),
    ('operations_rl_engineer', 'engineering_research_machine_learning_engineer', 'engineering_research_machine_learning_engineer__rewards'),
    ('operations_rl_researcher', 'engineering_research_applied_ai_researcher', NULL),
    ('operations_model_optimization_engineer', 'engineering_research_machine_learning_engineer', 'engineering_research_machine_learning_engineer__small_fast'),
    ('operations_backend_engineer', 'engineering_research_full_stack_engineer', NULL),
    ('operations_frontend_engineer', 'engineering_research_full_stack_engineer', NULL),
    ('operations_desktop_app_engineer', 'engineering_research_desktop_mobile_app_engineer', 'engineering_research_desktop_mobile_app_engineer__computer'),
    ('operations_distributed_systems_engineer', 'engineering_research_peer_to_peer_network_engineer', NULL),
    ('operations_devops_infrastructure_engineer', 'engineering_research_platform_engineer', NULL),
    ('operations_security_engineer', 'engineering_research_quality_release_engineer', 'engineering_research_quality_release_engineer__permissions'),
    ('operations_research_scientist', 'engineering_research_applied_ai_researcher', NULL),
    ('operations_algorithms_optimization_researcher', 'engineering_research_applied_ai_researcher', NULL),
    ('operations_benchmark_evaluation_researcher', 'engineering_research_ai_evaluation_engineer', NULL),
    ('operations_distributed_computing_researcher', 'engineering_research_peer_to_peer_network_engineer', NULL),
    ('marketing_marketing_strategist', 'marketing_growth_distribution_specialist', NULL),
    ('marketing_seo_web_content_specialist', 'marketing_growth_distribution_specialist', 'marketing_growth_distribution_specialist__search'),
    ('marketing_content_writer_copywriter', 'marketing_content_writer', NULL),
    ('marketing_developer_relations', 'marketing_community_manager', NULL),
    ('human_resources_onboarding_coordinator', 'human_resources_learning_development_specialist', 'human_resources_learning_development_specialist__new_members'),
    ('human_resources_learning_development_coordinator', 'human_resources_learning_development_specialist', NULL),
    ('human_resources_team_engagement_coordinator', 'human_resources_culture_engagement_specialist', NULL),
    ('human_resources_hr_policy_compliance', 'human_resources_people_operations_specialist', 'human_resources_people_operations_specialist__papers'),
    ('finance_head', 'finance_financial_analyst', NULL),
    ('finance_budget_planning_analyst', 'finance_financial_analyst', NULL),
    ('finance_grants_funding_specialist', 'public_relations_government_relations_partnerships', 'public_relations_government_relations_partnerships__partners'),
    ('finance_finance_compliance_audit', 'finance_accountant', 'finance_accountant__checking'),
    ('public_relations_communications_writer', 'public_relations_media_relations_specialist', NULL),
    ('public_relations_international_relations_coordinator', 'public_relations_government_relations_partnerships', 'public_relations_government_relations_partnerships__partners'),
    ('public_relations_public_affairs_policy', 'public_relations_government_relations_partnerships', 'public_relations_government_relations_partnerships__government')
    )
    SELECT mv.old_key AS closing, m.user_id, m.branch, mv.old_key = m.position_key AS own, mv.new_key, mv.area_key, p.department, p.title
    FROM moves mv JOIN public.org_positions p ON p.key = mv.new_key
    LEFT JOIN public.org_members m ON mv.old_key IN (m.position_key, m.side_position_key)
    ORDER BY m.user_id, mv.old_key = m.position_key DESC
  LOOP
    v_old := v_old || v_row.closing;
    CONTINUE WHEN v_row.user_id IS NULL;
    IF v_row.own THEN
      UPDATE public.org_members SET position_key = v_row.new_key, area_key = v_row.area_key, single_seat = false,
             side_position_key = NULLIF(side_position_key, v_row.new_key), updated_at = now() WHERE user_id = v_row.user_id;
      UPDATE public.department_shift_requests SET from_department = v_row.department WHERE requester_id = v_row.user_id AND status = 'pending' AND to_department <> v_row.department;
      UPDATE public.profiles SET department = v_row.department WHERE id = v_row.user_id;
    ELSE
      UPDATE public.org_members SET side_position_key = NULLIF(v_row.new_key, position_key), side_area_key = v_row.area_key, updated_at = now() WHERE user_id = v_row.user_id;
    END IF;
    v_title := private.write_position_title(v_row.user_id);
    INSERT INTO public.org_events (member_id, actor_id, action, detail) VALUES (v_row.user_id, NULL, 'placed', v_title || COALESCE(' (' || v_row.branch || ')', ''));
    PERFORM public.record_user_notifications(ARRAY[v_row.user_id], 'position', 'Your position is now ' || v_title,
      'The company has a new list of positions. Your work and your handbook are on the Department page.', '/#department', NULL, 0);
  END LOOP;
  ALTER TABLE public.org_members ENABLE TRIGGER trg_org_members_settle;
  UPDATE public.org_positions SET closed_at = now() WHERE key = ANY (v_old) AND closed_at IS NULL;
END $$;
