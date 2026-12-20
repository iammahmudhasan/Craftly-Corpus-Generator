-- The review step checks quotes (CORPUS-NOTE-20DEC-NIGHT §2 and §10). A case the batch gate
-- flagged (private.case_gate_flags, open) cannot be approved: a trigger on case_reviews
-- refuses verdict 'approved' while the flag is open, whatever client submits it. Reviewers
-- see the open flags of the archive they review through gate_flags_for_review.
create or replace function private.refuse_approving_gate_flagged()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  if new.verdict = 'approved' and exists (
    select 1 from private.case_gate_flags f
    where f.upload_id = new.upload_id and f.case_id = new.case_id and f.resolved_at is null
  ) then
    raise exception 'gate_flagged_case' using errcode = '22023',
      detail = 'The batch gate found this case broken (for example a quote that is not in its source). Mark it needs_fix.';
  end if;
  return new;
end;
$$;

drop trigger if exists case_reviews_refuse_gate_flagged on public.case_reviews;
create trigger case_reviews_refuse_gate_flagged
  before insert or update of verdict on public.case_reviews
  for each row execute function private.refuse_approving_gate_flagged();

create or replace function public.gate_flags_for_review(p_upload_id uuid)
returns table (case_id text, rule text, detail text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_current_user_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  return query
    select f.case_id, f.rule, f.detail, f.created_at
    from private.case_gate_flags f
    where f.upload_id = p_upload_id and f.resolved_at is null
    order by f.case_id, f.rule;
end;
$$;

revoke all on function public.gate_flags_for_review(uuid) from public, anon;
grant execute on function public.gate_flags_for_review(uuid) to authenticated;
