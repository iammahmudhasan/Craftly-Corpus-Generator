-- ============================================================================
-- 12. Department Analytics Support & Executive Playbook PDF Storage
-- ============================================================================

DO $$
BEGIN
  ALTER TABLE public.department_resources
    DROP CONSTRAINT IF EXISTS department_resources_resource_type_check;
  ALTER TABLE public.department_resources
    ADD CONSTRAINT department_resources_resource_type_check
    CHECK (resource_type IN ('analytics', 'projects', 'applicants', 'playbook', 'blockers'));
EXCEPTION WHEN undefined_table THEN
  NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.department_playbooks (
  department_id TEXT PRIMARY KEY REFERENCES public.departments(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.department_playbooks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.department_playbooks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.department_playbooks TO authenticated;
GRANT ALL ON TABLE public.department_playbooks TO service_role;

DROP POLICY IF EXISTS "CEO reads all playbooks or member reads assigned department" ON public.department_playbooks;
CREATE POLICY "CEO reads all playbooks or member reads assigned department"
  ON public.department_playbooks
  FOR SELECT
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR department_id = (select private.current_user_department())
  );

DROP POLICY IF EXISTS "CEO or department admins manage playbooks" ON public.department_playbooks;
CREATE POLICY "CEO or department admins manage playbooks"
  ON public.department_playbooks
  FOR ALL
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'department-playbooks',
  'department-playbooks',
  false,
  26214400,
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = ARRAY['application/pdf'];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'CEO reads all playbook PDFs or member reads assigned department'
  ) THEN
    CREATE POLICY "CEO reads all playbook PDFs or member reads assigned department"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'department-playbooks'
        AND (
          (select private.is_current_user_ceo())
          OR lower((storage.foldername(name))[1]) = lower((select private.current_user_department()))
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'CEO or department admins upload playbook PDFs'
  ) THEN
    CREATE POLICY "CEO or department admins upload playbook PDFs"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'department-playbooks'
        AND name !~ '(^|/)\.\.(/|$)'
        AND name ~* '\.pdf$'
        AND (
          (select private.is_current_user_ceo())
          OR (
            (select private.is_current_user_admin())
            AND lower((storage.foldername(name))[1]) = lower((select private.current_user_department()))
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'CEO or department admins update playbook PDFs'
  ) THEN
    CREATE POLICY "CEO or department admins update playbook PDFs"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'department-playbooks'
        AND (
          (select private.is_current_user_ceo())
          OR (
            (select private.is_current_user_admin())
            AND lower((storage.foldername(name))[1]) = lower((select private.current_user_department()))
          )
        )
      )
      WITH CHECK (
        bucket_id = 'department-playbooks'
        AND name !~ '(^|/)\.\.(/|$)'
        AND name ~* '\.pdf$'
        AND (
          (select private.is_current_user_ceo())
          OR (
            (select private.is_current_user_admin())
            AND lower((storage.foldername(name))[1]) = lower((select private.current_user_department()))
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'CEO or department admins delete playbook PDFs'
  ) THEN
    CREATE POLICY "CEO or department admins delete playbook PDFs"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'department-playbooks'
        AND (
          (select private.is_current_user_ceo())
          OR (
            (select private.is_current_user_admin())
            AND lower((storage.foldername(name))[1]) = lower((select private.current_user_department()))
          )
        )
      );
  END IF;
END $$;
