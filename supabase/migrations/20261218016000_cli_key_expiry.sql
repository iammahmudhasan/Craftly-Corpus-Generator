-- Every CLI/API key expires. Admin keys can read and change the whole corpus, so
-- they live at most 90 days; upload-only keys live at most 365 days. The cap is
-- applied in the database, so no code path can create a key that never expires.
-- The edge functions already refuse a key once expires_at has passed.
-- Keys made before this rule get a full term from today rather than expiring at once.
UPDATE public.cli_api_keys
SET expires_at = now() + CASE WHEN scope = 'upload' THEN INTERVAL '365 days' ELSE INTERVAL '90 days' END
WHERE expires_at IS NULL;

CREATE OR REPLACE FUNCTION public.cli_api_keys_cap_expiry()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cap TIMESTAMPTZ;
BEGIN
  v_cap := COALESCE(NEW.created_at, now())
    + CASE WHEN NEW.scope = 'upload' THEN INTERVAL '365 days' ELSE INTERVAL '90 days' END;
  IF NEW.expires_at IS NULL OR NEW.expires_at > v_cap THEN
    NEW.expires_at := v_cap;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.cli_api_keys_cap_expiry() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_cli_api_keys_cap_expiry ON public.cli_api_keys;
CREATE TRIGGER trg_cli_api_keys_cap_expiry
  BEFORE INSERT OR UPDATE OF expires_at, scope, created_at ON public.cli_api_keys
  FOR EACH ROW EXECUTE FUNCTION public.cli_api_keys_cap_expiry();
