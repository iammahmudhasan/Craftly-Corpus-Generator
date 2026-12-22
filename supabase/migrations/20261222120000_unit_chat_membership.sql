-- Unit chat: only the people of a unit read and write it, and a message carries its sender's real
-- name (docs/decisions/0024). Before, any signed-in member could read every unit except the
-- chairmen's through the API, and send under any name. Safe to run twice.
SET lock_timeout = '3s';

-- CEO rights need the second sign-in step, like admin rights.
CREATE OR REPLACE FUNCTION private.is_current_user_ceo()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND (
          is_ceo = true
          OR lower(trim(position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman')
        )
    );
$$;

-- The same units as resolveUserChatUnits() in src/lib/workspaceChat.ts.
CREATE OR REPLACE FUNCTION private.can_use_chat_unit(p_unit_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT private.is_current_user_admin())
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p_unit_key IN (
          CASE WHEN COALESCE(NULLIF(lower(trim(p.department)), ''), 'operations') = 'operations'
               THEN 'unit:executive_operations'
               ELSE 'unit:dept_' || lower(trim(p.department)) END,
          'unit:owner:' || p.id::TEXT,
          'unit:owner:' || p.reports_to::TEXT
        )
    );
$$;
REVOKE ALL ON FUNCTION private.can_use_chat_unit(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_use_chat_unit(TEXT) TO authenticated, service_role;

DROP POLICY IF EXISTS "Authorized unit members read unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Authorized unit members read unit chat messages"
  ON public.unit_chat_messages FOR SELECT TO authenticated
  USING (private.can_use_chat_unit(unit_key));

DROP POLICY IF EXISTS "Authorized unit members send unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Authorized unit members send unit chat messages"
  ON public.unit_chat_messages FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = sender_id AND private.can_use_chat_unit(unit_key));

-- Who sent it, when, and what it answers come from the database, not from the browser.
CREATE OR REPLACE FUNCTION private.stamp_unit_chat_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reply TEXT;
BEGIN
  SELECT COALESCE(NULLIF(trim(p.full_name), ''), split_part(COALESCE(p.email, ''), '@', 1), 'Member'),
         p.avatar_url, COALESCE(NULLIF(trim(p.position_title), ''), 'Contributor')
  INTO NEW.sender_name, NEW.sender_avatar_url, NEW.sender_role_title
  FROM public.profiles p
  WHERE p.id = NEW.sender_id;
  IF NEW.reply_to_id IS NOT NULL THEN
    SELECT left(m.body, 140) INTO v_reply FROM public.unit_chat_messages m
    WHERE m.id = NEW.reply_to_id AND m.unit_key = NEW.unit_key;
    IF v_reply IS NULL THEN NEW.reply_to_id := NULL; END IF;
  END IF;
  NEW.reply_preview := v_reply;
  NEW.bump_count := 0;
  NEW.bumped_by := '{}';
  NEW.bumped_at := NULL;
  NEW.seen_by := ARRAY[NEW.sender_id];
  NEW.created_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.stamp_unit_chat_message() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_stamp
  BEFORE INSERT ON public.unit_chat_messages
  FOR EACH ROW EXECUTE FUNCTION private.stamp_unit_chat_message();

CREATE OR REPLACE FUNCTION public.bump_unit_chat_message(target_message_id uuid)
 RETURNS unit_chat_messages
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  IF NOT private.can_use_chat_unit(v_row.unit_key) THEN
    RAISE EXCEPTION 'Message not found';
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
$function$;

CREATE OR REPLACE FUNCTION public.mark_unit_chat_seen(target_unit_key text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid UUID := (select auth.uid());
  v_updated INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;

  IF NOT private.can_use_chat_unit(target_unit_key) THEN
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
$function$;
