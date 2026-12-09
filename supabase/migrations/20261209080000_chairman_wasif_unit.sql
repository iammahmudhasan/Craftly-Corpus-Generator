-- ============================================================================
-- 18. Promote Wasif Abdullah Musa to Chairman & Scope Chairman Unit Chat
-- ============================================================================

UPDATE public.profiles
SET
  role = 'admin',
  department = 'operations',
  position_title = 'Chairman',
  is_ceo = true,
  updated_at = now()
WHERE lower(trim(email)) = 'wasifmusa2004@gmail.com'
   OR id = '21630793-8a1a-4323-aa2c-a9a4ebde5c13'::uuid;

CREATE OR REPLACE FUNCTION private.is_current_user_ceo()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (select auth.uid())
      AND (
        is_ceo = true
        OR lower(trim(position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman')
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.is_current_user_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (select auth.uid())
      AND (
        lower(trim(role)) = 'admin'
        OR is_ceo = true
        OR lower(trim(position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman')
      )
  );
$$;

REVOKE ALL ON FUNCTION private.is_current_user_ceo() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_current_user_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_current_user_ceo() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_current_user_admin() TO authenticated, service_role;

UPDATE public.unit_chat_messages
SET
  unit_key = 'unit:chairman_wasif',
  unit_title = 'Wasif Abdullah Musa''s Unit'
WHERE unit_key = 'unit:chairman_asif';

DROP POLICY IF EXISTS "Authorized unit members read unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Authorized unit members read unit chat messages"
  ON public.unit_chat_messages
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) IS NOT NULL
    AND (
      unit_key NOT IN ('unit:chairman_wasif', 'unit:chairman_asif')
      OR (select private.is_current_user_ceo())
      OR (select private.is_current_user_admin())
    )
  );

DROP POLICY IF EXISTS "Authorized unit members send unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Authorized unit members send unit chat messages"
  ON public.unit_chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = sender_id
    AND (
      unit_key NOT IN ('unit:chairman_wasif', 'unit:chairman_asif')
      OR (select private.is_current_user_ceo())
      OR (select private.is_current_user_admin())
    )
  );

CREATE OR REPLACE FUNCTION public.bump_unit_chat_message(target_message_id UUID)
RETURNS public.unit_chat_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (select auth.uid());
  v_row public.unit_chat_messages;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT *
  INTO v_row
  FROM public.unit_chat_messages
  WHERE id = target_message_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  IF v_row.unit_key IN ('unit:chairman_wasif', 'unit:chairman_asif')
     AND NOT (select private.is_current_user_ceo())
     AND NOT (select private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Not authorized for executive unit';
  END IF;

  UPDATE public.unit_chat_messages
  SET
    bump_count = bump_count + 1,
    bumped_by = CASE
      WHEN v_uid = ANY(bumped_by) THEN bumped_by
      ELSE array_append(bumped_by, v_uid)
    END,
    bumped_at = now()
  WHERE id = target_message_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_unit_chat_seen(target_unit_key TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (select auth.uid());
  v_updated INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;

  IF target_unit_key IN ('unit:chairman_wasif', 'unit:chairman_asif')
     AND NOT (select private.is_current_user_ceo())
     AND NOT (select private.is_current_user_admin()) THEN
    RETURN 0;
  END IF;

  UPDATE public.unit_chat_messages
  SET seen_by = array_append(seen_by, v_uid)
  WHERE unit_key = target_unit_key
    AND sender_id <> v_uid
    AND NOT (v_uid = ANY(seen_by));

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.bump_unit_chat_message(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_unit_chat_seen(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bump_unit_chat_message(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_unit_chat_seen(TEXT) TO authenticated, service_role;
