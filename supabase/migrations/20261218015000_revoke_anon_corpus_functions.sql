-- Revoke anonymous execute on the corpus list and summary functions.
-- They are SECURITY INVOKER, so row-level security already hides every row from
-- anon, but nothing signed-out needs them: the website calls them only after
-- sign-in. Closing them removes a probe surface and keeps anon at zero grants.
REVOKE EXECUTE ON FUNCTION public.canonical_corpus_storage_path(UUID, BIGINT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.format_corpus_serial_filename(BIGINT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_corpus_oversight_summary(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.list_corpus_upload_ids(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INTEGER) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.list_corpus_uploads_page(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.matches_corpus_status_filter(TEXT, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.canonical_corpus_storage_path(UUID, BIGINT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.format_corpus_serial_filename(BIGINT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_corpus_oversight_summary(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_corpus_upload_ids(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INTEGER) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_corpus_uploads_page(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INTEGER, INTEGER) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.matches_corpus_status_filter(TEXT, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated, service_role;
