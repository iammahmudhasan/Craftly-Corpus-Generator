-- ============================================================================
-- 14. Account Profile Phone & Department Shift Requests
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone TEXT;

CREATE TABLE IF NOT EXISTS public.department_shift_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  requester_name TEXT NOT NULL DEFAULT 'Member',
  from_department TEXT NOT NULL CHECK (
    from_department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  to_department TEXT NOT NULL CHECK (
    to_department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
    AND to_department <> from_department
  ),
  reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 2000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'approved', 'declined', 'cancelled')
  ),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_department_shift_requests_requester
  ON public.department_shift_requests (requester_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.touch_department_shift_requests_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_department_shift_requests_updated_at
  BEFORE UPDATE ON public.department_shift_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_department_shift_requests_updated_at();

ALTER TABLE public.department_shift_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.department_shift_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.department_shift_requests TO authenticated;
GRANT ALL ON TABLE public.department_shift_requests TO service_role;

DROP POLICY IF EXISTS "Users read own shift requests or CEO/admins read all" ON public.department_shift_requests;
CREATE POLICY "Users read own shift requests or CEO/admins read all"
  ON public.department_shift_requests
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = requester_id
    OR (select private.is_current_user_ceo())
    OR (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Users submit own pending shift request" ON public.department_shift_requests;
CREATE POLICY "Users submit own pending shift request"
  ON public.department_shift_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = requester_id
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS "CEO reviews shift requests or requester cancels pending" ON public.department_shift_requests;
CREATE POLICY "CEO reviews shift requests or requester cancels pending"
  ON public.department_shift_requests
  FOR UPDATE
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      (select auth.uid()) = requester_id
      AND status = 'pending'
    )
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select auth.uid()) = requester_id
      AND status = 'cancelled'
      AND reviewed_by IS NULL
      AND reviewed_at IS NULL
    )
  );
