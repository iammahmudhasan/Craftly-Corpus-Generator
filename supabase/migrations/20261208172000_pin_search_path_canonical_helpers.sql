-- Pin immutable helper search_path to resolve Supabase Security Advisor lint 0011_function_search_path_mutable

ALTER FUNCTION public.format_corpus_serial_filename(BIGINT)
  SET search_path = public;

ALTER FUNCTION public.canonical_corpus_storage_path(UUID, BIGINT)
  SET search_path = public;
