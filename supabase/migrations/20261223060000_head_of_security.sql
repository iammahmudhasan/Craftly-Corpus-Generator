-- The Security Team is led by the "Head of Security Team"; the general "Security Team Member" position is
-- gone, everybody in the team has a position of their own. The key of the lead stays. Safe to run twice.
SET lock_timeout = '3s';

UPDATE public.org_positions SET title = 'Head of Security Team' WHERE key = 'operations_security_team_lead';
SELECT private.write_position_title(s.user_id) FROM private.org_seats s WHERE s.position_key = 'operations_security_team_lead';

-- Refuses to run while somebody still holds it (foreign key), instead of taking their position away.
DELETE FROM public.org_positions WHERE key = 'operations_security_team_member';
