-- Every chief and head of department reads the handbooks of all departments, as the CEOs do
-- (docs/decisions/0065). Only reading: who writes a book or replaces a department PDF stays the same, and
-- the books of the board, the CEO and a plain Member, which belong to no department, stay with the CEOs.
SET lock_timeout = '3s';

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
    OR ((SELECT private.my_led_unit()) IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.org_positions p WHERE p.key = p_key AND p.department IS NOT NULL));
$$;
REVOKE ALL ON FUNCTION private.reads_handbook(TEXT) FROM PUBLIC, anon, authenticated;

-- The one PDF of a department, its row and its file.
ALTER POLICY "Department reads its handbook, CEO all" ON public.department_playbooks
  USING ((SELECT private.is_current_user_ceo()) OR (SELECT private.my_led_unit()) IS NOT NULL
    OR department_id = ANY ((SELECT private.my_units())::TEXT[]));
ALTER POLICY "Department reads its handbook PDF, CEO all" ON storage.objects
  USING (bucket_id = 'department-playbooks' AND ((SELECT private.is_current_user_ceo()) OR (SELECT private.my_led_unit()) IS NOT NULL
    OR (storage.foldername(name))[1] = ANY ((SELECT private.my_units())::TEXT[])));
