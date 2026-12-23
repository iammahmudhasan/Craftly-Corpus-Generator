-- The catalog of the company, for the message field of the chat (docs/decisions/0040): what Craftly offers, with a link.
-- Everybody in the company sends from it; those who may start chats keep it. It holds nothing private and is not locked;
-- which item somebody sends to whom is inside the locked message.
CREATE TABLE IF NOT EXISTS private.chat_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  about TEXT NOT NULL DEFAULT '' CHECK (char_length(about) <= 500),
  price TEXT NOT NULL DEFAULT '' CHECK (char_length(price) <= 60),
  link TEXT NOT NULL DEFAULT '' CHECK (link = '' OR (link ~ '^https://[^[:space:]<>"]+$' AND char_length(link) <= 500)),
  changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at TIMESTAMPTZ
);
REVOKE ALL ON private.chat_catalog FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.chat_catalog()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.in_company() THEN
    RAISE EXCEPTION 'Only members of the company open the catalog' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('can_edit', private.can_start_chat(), 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'about', c.about, 'price', c.price, 'link', c.link) ORDER BY lower(c.name))
    FROM private.chat_catalog c WHERE c.removed_at IS NULL), '[]'::JSONB));
END;
$$;
REVOKE ALL ON FUNCTION public.chat_catalog() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_catalog() TO authenticated;

-- Adds an item (without p_id), changes it, or takes it out of the list.
CREATE OR REPLACE FUNCTION public.save_catalog_item(p_id UUID, p_name TEXT, p_about TEXT, p_price TEXT, p_link TEXT, p_remove BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.in_company() OR NOT private.can_start_chat() THEN
    RAISE EXCEPTION 'Only department heads, chiefs, the CEOs and the board keep the catalog' USING ERRCODE = '42501';
  END IF;
  IF p_remove THEN
    UPDATE private.chat_catalog c SET removed_at = now(), changed_by = auth.uid() WHERE c.id = p_id AND c.removed_at IS NULL;
    RETURN public.chat_catalog();
  END IF;
  IF trim(COALESCE(p_name, '')) = '' THEN
    RAISE EXCEPTION 'Give it a name' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(trim(p_link), '') <> '' AND trim(p_link) !~ '^https://[^[:space:]<>"]+$' THEN
    RAISE EXCEPTION 'The link has to begin with https://' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    IF (SELECT count(*) FROM private.chat_catalog c WHERE c.removed_at IS NULL) >= 200 THEN
      RAISE EXCEPTION 'The catalog holds 200 items' USING ERRCODE = '54000';
    END IF;
    INSERT INTO private.chat_catalog (name, about, price, link, changed_by)
    VALUES (left(trim(p_name), 120), left(trim(COALESCE(p_about, '')), 500), left(trim(COALESCE(p_price, '')), 60), trim(COALESCE(p_link, '')), auth.uid());
  ELSE
    UPDATE private.chat_catalog c SET name = left(trim(p_name), 120), about = left(trim(COALESCE(p_about, '')), 500), price = left(trim(COALESCE(p_price, '')), 60),
      link = trim(COALESCE(p_link, '')), changed_by = auth.uid()
    WHERE c.id = p_id AND c.removed_at IS NULL;
  END IF;
  RETURN public.chat_catalog();
END;
$$;
REVOKE ALL ON FUNCTION public.save_catalog_item(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_catalog_item(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

-- Everybody may send the contact of a colleague, so everybody finds them. All names are in the group for everybody
-- already; who may write first is still private.can_start_chat (start_direct_chat, create_chat_group).
CREATE OR REPLACE FUNCTION public.chat_find_people(p_search TEXT DEFAULT '')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  IF NOT private.in_company() THEN
    RAISE EXCEPTION 'Only members of the company find people here' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'title', f.title, 'avatar_url', f.avatar_url) ORDER BY lower(f.name), f.id), '[]'::JSONB)
    FROM (
      SELECT p.id, COALESCE(NULLIF(trim(p.full_name), ''), 'Member') AS name, COALESCE(NULLIF(trim(p.position_title), ''), 'Member') AS title, p.avatar_url
      FROM public.profiles p
      WHERE p.id <> auth.uid() AND (p.full_name ILIKE v_like OR p.position_title ILIKE v_like)
        AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.id AND m.dismissed_at IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id AND u.banned_until > now())
      ORDER BY lower(p.full_name), p.id LIMIT 100
    ) f
  );
END;
$$;
