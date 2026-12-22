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
