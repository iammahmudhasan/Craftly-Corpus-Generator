-- ============================================================================
-- 17. Hierarchical Unit Chat (Realtime Threads, Replies, Bumps & Seen State)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.unit_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_key TEXT NOT NULL CHECK (char_length(trim(unit_key)) BETWEEN 3 AND 160),
  unit_title TEXT NOT NULL DEFAULT '',
  sender_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL DEFAULT 'Member',
  sender_avatar_url TEXT,
  sender_role_title TEXT NOT NULL DEFAULT 'Contributor',
  body TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 4000),
  reply_to_id UUID REFERENCES public.unit_chat_messages(id) ON DELETE SET NULL,
  reply_preview TEXT,
  bump_count INTEGER NOT NULL DEFAULT 0 CHECK (bump_count >= 0),
  bumped_by UUID[] NOT NULL DEFAULT '{}'::uuid[],
  seen_by UUID[] NOT NULL DEFAULT '{}'::uuid[],
  bumped_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_unit_chat_messages_unit_created
  ON public.unit_chat_messages (unit_key, created_at ASC);

CREATE OR REPLACE FUNCTION public.touch_unit_chat_messages_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_unit_chat_messages_updated_at
  BEFORE UPDATE ON public.unit_chat_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_unit_chat_messages_updated_at();

ALTER TABLE public.unit_chat_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.unit_chat_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.unit_chat_messages TO authenticated;
GRANT ALL ON TABLE public.unit_chat_messages TO service_role;

DROP POLICY IF EXISTS "Authorized unit members read unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Authorized unit members read unit chat messages"
  ON public.unit_chat_messages
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) IS NOT NULL
    AND (
      unit_key <> 'unit:chairman_asif'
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
      unit_key <> 'unit:chairman_asif'
      OR (select private.is_current_user_ceo())
      OR (select private.is_current_user_admin())
    )
  );

DROP POLICY IF EXISTS "Senders or CEO delete unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Senders or CEO delete unit chat messages"
  ON public.unit_chat_messages
  FOR DELETE
  TO authenticated
  USING (
    (select auth.uid()) = sender_id
    OR (select private.is_current_user_ceo())
  );

-- Safe SECURITY DEFINER RPCs so unit members can bump & mark messages seen without bypassing body immutability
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

  IF v_row.unit_key = 'unit:chairman_asif'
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

  IF target_unit_key = 'unit:chairman_asif'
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

ALTER TABLE public.unit_chat_messages REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'unit_chat_messages'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.unit_chat_messages;
  END IF;
END $$;
