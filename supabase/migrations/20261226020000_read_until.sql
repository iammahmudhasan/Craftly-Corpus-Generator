-- "Read" says up to which message (docs/decisions/0043).
--
-- A page that could not reach the server says it later. By then somebody may have written again, and that
-- message has not been read. The person's other devices hear of it, so the number goes away there too.
-- Safe to run twice.
DROP FUNCTION IF EXISTS public.mark_unit_chat_seen(TEXT);

CREATE OR REPLACE FUNCTION public.mark_unit_chat_seen(target_unit_key TEXT, p_until TIMESTAMPTZ DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_before TIMESTAMPTZ;
  v_seen TIMESTAMPTZ := now();
  v_writers UUID[];
  v_marked BOOLEAN;
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_use_chat_unit(target_unit_key) THEN
    RETURN 0;
  END IF;
  SELECT r.seen_at INTO v_before FROM public.unit_chat_reads r WHERE r.unit_key = target_unit_key AND r.user_id = auth.uid();
  IF EXISTS (SELECT 1 FROM public.unit_chat_messages m WHERE m.unit_key = target_unit_key AND m.created_at > p_until AND m.sender_id <> auth.uid()) THEN
    v_seen := LEAST(p_until, now());
  END IF;
  INSERT INTO public.unit_chat_reads AS r (unit_key, user_id, seen_at) VALUES (target_unit_key, auth.uid(), v_seen)
  ON CONFLICT (unit_key, user_id) DO UPDATE SET seen_at = GREATEST(r.seen_at, EXCLUDED.seen_at);
  UPDATE public.chat_prefs p SET unread = false WHERE p.user_id = auth.uid() AND p.unit_key = target_unit_key AND p.unread;
  v_marked := FOUND;
  v_writers := ARRAY(
    SELECT DISTINCT m.sender_id FROM public.unit_chat_messages m
    WHERE m.unit_key = target_unit_key AND m.created_at > GREATEST(v_before, now() - interval '7 days') AND m.created_at <= v_seen
      AND m.sender_id <> auth.uid() AND NOT m.is_event LIMIT 10);
  PERFORM private.tell_people(v_writers, 'seen', jsonb_build_object('key', target_unit_key));
  IF v_marked OR v_before IS NULL OR cardinality(v_writers) > 0 THEN
    PERFORM private.tell_people(ARRAY[auth.uid()], 'chat', '{}'::JSONB);
  END IF;
  RETURN 1;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_unit_chat_seen(TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_unit_chat_seen(TEXT, TIMESTAMPTZ) TO authenticated;
