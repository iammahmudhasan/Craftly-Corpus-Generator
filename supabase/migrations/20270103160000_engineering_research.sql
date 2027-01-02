-- A sixth department: Engineering & Research (docs/decisions/0087). It owns the workspace itself, our own
-- machines, the peer-to-peer network and applied research; training the models and preparing the data stay with
-- Operations. Nobody is placed or moved here: the CEO gives the positions on the People page. The lists of
-- allowed departments are checked again without blocking reads or writes. Safe to run twice.
SET lock_timeout = '3s';

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_department_check,
  ADD CONSTRAINT profiles_department_check
  CHECK (department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research')) NOT VALID;
ALTER TABLE public.profiles VALIDATE CONSTRAINT profiles_department_check;

ALTER TABLE public.departments
  DROP CONSTRAINT IF EXISTS departments_id_check,
  ADD CONSTRAINT departments_id_check
  CHECK (id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research')) NOT VALID;
ALTER TABLE public.departments VALIDATE CONSTRAINT departments_id_check;

ALTER TABLE public.workspace_feedback
  DROP CONSTRAINT IF EXISTS workspace_feedback_department_id_check,
  ADD CONSTRAINT workspace_feedback_department_id_check
  CHECK (department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research')) NOT VALID;
ALTER TABLE public.workspace_feedback VALIDATE CONSTRAINT workspace_feedback_department_id_check;

ALTER TABLE public.department_shift_requests
  DROP CONSTRAINT IF EXISTS department_shift_requests_from_department_check,
  ADD CONSTRAINT department_shift_requests_from_department_check
  CHECK (from_department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research')) NOT VALID;
ALTER TABLE public.department_shift_requests VALIDATE CONSTRAINT department_shift_requests_from_department_check;

ALTER TABLE public.department_shift_requests
  DROP CONSTRAINT IF EXISTS department_shift_requests_check,
  ADD CONSTRAINT department_shift_requests_check
  CHECK (to_department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research')
    AND (to_department <> from_department OR as_intern OR team IS NOT NULL)) NOT VALID;
ALTER TABLE public.department_shift_requests VALIDATE CONSTRAINT department_shift_requests_check;

ALTER TABLE public.work_tasks
  DROP CONSTRAINT IF EXISTS work_tasks_department_id_check,
  ADD CONSTRAINT work_tasks_department_id_check
  CHECK (department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research')) NOT VALID;
ALTER TABLE public.work_tasks VALIDATE CONSTRAINT work_tasks_department_id_check;

ALTER TABLE public.work_attendance
  DROP CONSTRAINT IF EXISTS work_attendance_department_id_check,
  ADD CONSTRAINT work_attendance_department_id_check
  CHECK (department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research')) NOT VALID;
ALTER TABLE public.work_attendance VALIDATE CONSTRAINT work_attendance_department_id_check;

ALTER TABLE public.work_leave_requests
  DROP CONSTRAINT IF EXISTS work_leave_requests_department_id_check,
  ADD CONSTRAINT work_leave_requests_department_id_check
  CHECK (department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research')) NOT VALID;
ALTER TABLE public.work_leave_requests VALIDATE CONSTRAINT work_leave_requests_department_id_check;

ALTER TABLE public.org_positions
  DROP CONSTRAINT IF EXISTS org_positions_department_check,
  ADD CONSTRAINT org_positions_department_check
  CHECK (department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research')) NOT VALID;
ALTER TABLE public.org_positions VALIDATE CONSTRAINT org_positions_department_check;

INSERT INTO public.departments (id, name, description, lead_title, sort_order)
VALUES ('engineering_research', 'Engineering & Research', 'The workspace, our own machines, the peer-to-peer network and applied research.', 'Chief Technology Officer', 6)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.org_positions (key, title, level, department, team, single_seat, sort)
VALUES
  ('engineering_research_chief', 'Chief Technology Officer', 'chief', 'engineering_research', NULL, true, 620),
  ('engineering_research_head', 'Head of Engineering & Research', 'head', 'engineering_research', NULL, true, 630),
  ('engineering_research_member', 'Engineering & Research Member', 'staff', 'engineering_research', NULL, false, 635),
  ('engineering_research_platform_engineer', 'Platform Engineer', 'staff', 'engineering_research', NULL, false, 640),
  ('engineering_research_peer_to_peer_network_engineer', 'Peer-to-Peer Network Engineer', 'staff', 'engineering_research', NULL, false, 650),
  ('engineering_research_applied_ai_researcher', 'Applied AI Researcher', 'staff', 'engineering_research', NULL, false, 660),
  ('engineering_research_full_stack_engineer', 'Full-Stack Engineer', 'staff', 'engineering_research', NULL, false, 670)
ON CONFLICT (key) DO NOTHING;
