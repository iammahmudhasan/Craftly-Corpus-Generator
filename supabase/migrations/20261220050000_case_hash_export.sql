-- Case hashes for the batch gate's repeat check (CORPUS-NOTE-20DEC-NIGHT §10).
-- corpus-upload?action=case_hashes pages through corpus_case_hashes by its indexed hkey,
-- so a contributor's gate (`craftly.mjs --case-hashes FILE`) checks a new batch against
-- every case already uploaded. A hash is the sha256 of a case's visible content; it
-- reveals nothing of the case. Service role only (called by the edge function).
create or replace function public.export_case_hashes(p_after bigint default null, p_limit integer default 20000)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with page as (
    select hkey from public.corpus_case_hashes
    where hkey > coalesce(p_after, -9223372036854775808)
    order by hkey
    limit greatest(1, least(coalesce(p_limit, 20000), 50000))
  ), edge as (
    select max(hkey) as last_key, count(*) as n from page
  )
  select jsonb_build_object(
    'hashes', coalesce((
      select string_agg(distinct h.hash, E'\n')
      from public.corpus_case_hashes h, edge
      where h.hkey > coalesce(p_after, -9223372036854775808) and h.hkey <= edge.last_key
    ), ''),
    'next_after', (select case when n >= greatest(1, least(coalesce(p_limit, 20000), 50000)) then last_key end from edge)
  );
$$;

revoke all on function public.export_case_hashes(bigint, integer) from public, anon, authenticated;
grant execute on function public.export_case_hashes(bigint, integer) to service_role;
