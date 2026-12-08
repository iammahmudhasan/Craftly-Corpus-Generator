-- ============================================================================
-- Profile Display Name & Avatar Storage Support
-- ============================================================================

-- 1. Ensure public.profiles has avatar_url column and updated_at touch trigger
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

CREATE OR REPLACE FUNCTION public.touch_profiles_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_profiles_updated_at();

-- 2. Create public CDN bucket for user profile avatars (2 MiB max, safe raster/gif MIME types only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'profile-avatars',
  'profile-avatars',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
SET
  public = true,
  file_size_limit = 2097152,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

-- 3. Strict per-user folder isolation policies on storage.objects for 'profile-avatars'
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users read own avatar objects or admins read all'
  ) THEN
    CREATE POLICY "Users read own avatar objects or admins read all"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'profile-avatars'
        AND (
          lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
          OR (select private.is_current_user_admin())
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users upload own avatar objects'
  ) THEN
    CREATE POLICY "Users upload own avatar objects"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'profile-avatars'
        AND lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
        AND name !~ '(^|/)\.\.(/|$)'
        AND name ~* '\.(jpe?g|png|webp|gif)$'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users update own avatar objects'
  ) THEN
    CREATE POLICY "Users update own avatar objects"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'profile-avatars'
        AND lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
      )
      WITH CHECK (
        bucket_id = 'profile-avatars'
        AND lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
        AND name !~ '(^|/)\.\.(/|$)'
        AND name ~* '\.(jpe?g|png|webp|gif)$'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users delete own avatar objects or admins delete any'
  ) THEN
    CREATE POLICY "Users delete own avatar objects or admins delete any"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'profile-avatars'
        AND (
          lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
          OR (select private.is_current_user_admin())
        )
      );
  END IF;
END $$;
