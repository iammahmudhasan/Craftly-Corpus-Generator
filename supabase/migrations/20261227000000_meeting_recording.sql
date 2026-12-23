-- A meeting can be recorded by a host, on their own device (docs/decisions/0045). The server gets no film; it only tells
-- everybody who is in that this person records. Safe to run twice.
SET lock_timeout = '3s';

-- The page that records. It counts only while that page is in: whoever leaves or comes back anew records no longer.
ALTER TABLE private.meeting_people ADD COLUMN IF NOT EXISTS recording_device UUID;

CREATE OR REPLACE FUNCTION private.meeting_person(p private.meeting_people)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('user_id', p.user_id, 'name', COALESCE(NULLIF(trim(f.full_name), ''), 'Member'), 'title', COALESCE(NULLIF(trim(f.position_title), ''), 'Member'),
    'avatar_url', f.avatar_url, 'host', p.host, 'state', p.state, 'device', p.device, 'joined_at', p.joined_at, 'mic', p.mic, 'hand_at', p.hand_at,
    'mic_v', p.mic_v, 'cam_v', p.cam_v, 'screen_v', p.screen_v, 'screen_sound', p.screen_sound,
    'recording', COALESCE(p.state = 'in' AND p.host AND p.recording_device = p.device, false),
    'identity', (SELECT i.id FROM public.chat_identities i WHERE i.user_id = p.user_id AND i.retired_at IS NULL))
  FROM public.profiles f WHERE f.id = p.user_id;
$$;
REVOKE ALL ON FUNCTION private.meeting_person(private.meeting_people) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_meeting(p_meeting UUID, p_device UUID, p_on BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.check_in_meeting(p_meeting, p_device);
  IF p_on AND NOT EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.user_id = auth.uid() AND p.host) THEN
    RAISE EXCEPTION 'Only a host records the meeting.' USING ERRCODE = '42501';
  END IF;
  IF p_on AND EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.user_id <> auth.uid() AND p.state = 'in' AND p.host AND p.recording_device = p.device) THEN
    RAISE EXCEPTION 'Somebody else records this meeting already.' USING ERRCODE = '55000';
  END IF;
  UPDATE private.meeting_people p SET recording_device = CASE WHEN p_on THEN p_device END WHERE p.meeting_id = p_meeting AND p.user_id = auth.uid();
  PERFORM private.tell_about(p_meeting, auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION public.record_meeting(UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_meeting(UUID, UUID, BOOLEAN) TO authenticated;
