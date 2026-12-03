-- Strict Role Enforcement: Admin-Only Delete & Trash RLS
-- Contributors can upload and read their own archives, but NEVER delete DB rows or Storage objects.

-- 1. public.corpus_uploads: restrict DELETE policy strictly to admins
DROP POLICY IF EXISTS "Contributors or Admins can delete uploads" ON public.corpus_uploads;
DROP POLICY IF EXISTS "Admins can delete uploads" ON public.corpus_uploads;
CREATE POLICY "Admins can delete uploads"
  ON public.corpus_uploads
  FOR DELETE
  TO authenticated
  USING ((select private.is_current_user_admin()));

-- 2. storage.objects ('corpus-archives'): restrict DELETE policy strictly to admins
DROP POLICY IF EXISTS "Allow user or admin to delete objects" ON storage.objects;
DROP POLICY IF EXISTS "Admins can delete corpus objects" ON storage.objects;
CREATE POLICY "Admins can delete corpus objects"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'corpus-archives'
    AND (select private.is_current_user_admin())
  );
