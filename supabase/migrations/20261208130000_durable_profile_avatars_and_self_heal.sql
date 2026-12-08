-- ============================================================================
-- Durable Profile Avatar Preservation & Realtime Broadcast
-- ============================================================================

-- 1. Preserve existing profiles.avatar_url on any auth user sync/upsert and
--    seed avatar_url from auth metadata only when missing (never resets avatars,
--    and strictly never touches user roles).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1)),
    NULLIF(trim(NEW.raw_user_meta_data->>'avatar_url'), ''),
    'contributor'
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    avatar_url = COALESCE(NULLIF(trim(public.profiles.avatar_url), ''), NULLIF(trim(EXCLUDED.avatar_url), '')),
    role = public.profiles.role,
    updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 2. Non-destructive backfill if any profile lost avatar_url while auth metadata still has it
UPDATE public.profiles AS p
SET
  avatar_url = NULLIF(trim(u.raw_user_meta_data->>'avatar_url'), ''),
  updated_at = now()
FROM auth.users AS u
WHERE p.id = u.id
  AND NULLIF(trim(p.avatar_url), '') IS NULL
  AND NULLIF(trim(u.raw_user_meta_data->>'avatar_url'), '') IS NOT NULL;

-- 3. Enable Realtime updates on public.profiles so admins/clients see profile picture changes live
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;
END $$;
