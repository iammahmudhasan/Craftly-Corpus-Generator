-- Notification inbox: every push the server sends is also kept here, one row per account,
-- so the website can show a red unread count on the bell even when the phone or laptop
-- notification was ignored. Opening the Notifications page marks them read.
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'general',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '/',
  tag TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created
  ON public.user_notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_notifications_unread
  ON public.user_notifications (user_id) WHERE read_at IS NULL;
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_notifications_select_own ON public.user_notifications;
CREATE POLICY user_notifications_select_own ON public.user_notifications
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
REVOKE ALL ON public.user_notifications FROM anon, authenticated;
GRANT SELECT ON public.user_notifications TO authenticated;

-- Server side (prompt-push): store one notification for each account. NULL ids = every account.
-- Rows older than 90 days are trimmed on the way. With p_dedupe_hours > 0 an account that
-- already got the same tag, title and body in that window is skipped (hourly alert retries).
CREATE OR REPLACE FUNCTION public.record_user_notifications(
  p_user_ids UUID[], p_kind TEXT, p_title TEXT, p_body TEXT, p_url TEXT, p_tag TEXT,
  p_dedupe_hours INTEGER DEFAULT 0
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  inserted INTEGER;
BEGIN
  DELETE FROM public.user_notifications WHERE created_at < now() - interval '90 days';
  INSERT INTO public.user_notifications (user_id, kind, title, body, url, tag)
  SELECT p.id, coalesce(nullif(p_kind, ''), 'general'), left(p_title, 200), left(coalesce(p_body, ''), 1000),
         CASE WHEN p_url LIKE '/%' THEN p_url ELSE '/' END, p_tag
  FROM public.profiles p
  WHERE (p_user_ids IS NULL OR p.id = ANY (p_user_ids))
    AND NOT (coalesce(p_dedupe_hours, 0) > 0 AND EXISTS (
      SELECT 1 FROM public.user_notifications n
      WHERE n.user_id = p.id AND n.tag IS NOT DISTINCT FROM p_tag
        AND n.title = left(p_title, 200) AND n.body = left(coalesce(p_body, ''), 1000)
        AND n.created_at > now() - make_interval(hours => p_dedupe_hours)
    ));
  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN inserted;
END;
$$;
REVOKE ALL ON FUNCTION public.record_user_notifications(UUID[], TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_user_notifications(UUID[], TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER) TO service_role;

-- The bell: how many notifications this account has not seen yet.
CREATE OR REPLACE FUNCTION public.my_unread_notification_count()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT count(*)::INTEGER FROM public.user_notifications
  WHERE user_id = (SELECT auth.uid()) AND read_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.my_unread_notification_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_unread_notification_count() TO authenticated;

-- Opening the Notifications page: everything seen so far is read.
CREATE OR REPLACE FUNCTION public.mark_my_notifications_read()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  changed INTEGER;
BEGIN
  UPDATE public.user_notifications SET read_at = now()
  WHERE user_id = (SELECT auth.uid()) AND read_at IS NULL;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_my_notifications_read() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_my_notifications_read() TO authenticated;
