-- Intake repeat keys for the lead's intake_check.py (CORPUS-NOTE-20DEC-LATE, rule D1).
-- intake_check.py keys a case as the first 16 hex digits of sha1(norm(first user message
-- + "||" + answer)); this is not the server's case hash, so the server keeps these keys too.
-- The lead's prior-hashes-to-011414.txt seeds the table (source 'lead-to-011414', loaded
-- once outside this file); from archive 11415 on, the cron job `intake-hash-sweep` reads each
-- new r12 archive and adds its keys (corpus-upload?action=intake_hash_sweep). Contributors
-- download the list with `craftly.mjs --intake-hashes FILE` (corpus-upload?action=intake_hashes).
create table if not exists private.case_intake_hashes (
  qa_hash text primary key check (qa_hash ~ '^[0-9a-f]{16}$'),
  upload_id uuid references public.corpus_uploads(id) on delete set null,
  source text not null default 'sweep',
  created_at timestamptz not null default now()
);
alter table private.case_intake_hashes enable row level security;

create table if not exists private.case_intake_hash_runs (
  upload_id uuid primary key references public.corpus_uploads(id) on delete cascade,
  hashed_at timestamptz not null default now(),
  keys integer not null default 0,
  error text
);
alter table private.case_intake_hash_runs enable row level security;

-- Seeded archives (to 11414) are covered by the lead's list.
create or replace function public.list_uploads_for_intake_hashes(p_limit integer default 10)
returns table (id uuid, storage_path text, corpus_seq integer, file_size_bytes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.storage_path, u.corpus_seq, u.file_size_bytes
  from public.corpus_uploads u
  where u.corpus_seq > 11414
    and u.format_version = 'r12.1-zip/1'
    and not u.is_trashed
    and u.status <> 'failed'
    and u.created_at < now() - interval '5 minutes'
    and not exists (
      select 1 from private.case_intake_hash_runs r
      where r.upload_id = u.id and (r.error is null or r.hashed_at > now() - interval '1 hour')
    )
  order by u.corpus_seq
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;
revoke all on function public.list_uploads_for_intake_hashes(integer) from public, anon, authenticated;
grant execute on function public.list_uploads_for_intake_hashes(integer) to service_role;

create or replace function public.record_intake_hashes(p_upload_id uuid, p_hashes text[], p_error text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer := 0;
begin
  if p_error is null then
    insert into private.case_intake_hashes (qa_hash, upload_id, source)
    select distinct h, p_upload_id, 'sweep' from unnest(coalesce(p_hashes, '{}'::text[])) h
    where h ~ '^[0-9a-f]{16}$'
    on conflict (qa_hash) do nothing;
    get diagnostics n = row_count;
  end if;
  insert into private.case_intake_hash_runs (upload_id, hashed_at, keys, error)
  values (p_upload_id, now(), coalesce(array_length(p_hashes, 1), 0), left(p_error, 500))
  on conflict (upload_id) do update set hashed_at = excluded.hashed_at, keys = excluded.keys, error = excluded.error;
  return n;
end;
$$;
revoke all on function public.record_intake_hashes(uuid, text[], text) from public, anon, authenticated;
grant execute on function public.record_intake_hashes(uuid, text[], text) to service_role;

-- One page of keys after p_after, in order; next_after is null on the last page.
create or replace function public.export_intake_hashes(p_after text default null, p_limit integer default 50000)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with page as (
    select qa_hash from private.case_intake_hashes
    where qa_hash > coalesce(p_after, '')
    order by qa_hash
    limit least(greatest(coalesce(p_limit, 50000), 1), 50000)
  )
  select jsonb_build_object(
    'hashes', coalesce((select string_agg(qa_hash, E'\n' order by qa_hash) from page), ''),
    'next_after', (select case when count(*) >= least(greatest(coalesce(p_limit, 50000), 1), 50000) then max(qa_hash) end from page)
  );
$$;
revoke all on function public.export_intake_hashes(text, integer) from public, anon, authenticated;
grant execute on function public.export_intake_hashes(text, integer) to service_role;

select cron.unschedule('intake-hash-sweep') where exists (select 1 from cron.job where jobname = 'intake-hash-sweep');
select cron.schedule(
  'intake-hash-sweep',
  '3-59/10 * * * *',
  $job$select net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/corpus-upload?action=intake_hash_sweep',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-recovery-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'staged_recovery_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );$job$
);
