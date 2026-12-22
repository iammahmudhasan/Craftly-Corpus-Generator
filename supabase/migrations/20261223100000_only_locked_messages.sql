-- From here on the database takes no readable chat message (docs/decisions/0036). Apply after the website
-- that locks them is live. Lines such as "added Rafi" are written by the database and stay readable.
-- Safe to run twice.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.refuse_open_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Reload the page: chats are encrypted now' USING ERRCODE = '22023';
END;
$$;
REVOKE ALL ON FUNCTION private.refuse_open_message() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_only_locked
  BEFORE INSERT ON public.unit_chat_messages FOR EACH ROW
  WHEN (NOT NEW.is_event AND NEW.body NOT LIKE 'e1.%') EXECUTE FUNCTION private.refuse_open_message();
