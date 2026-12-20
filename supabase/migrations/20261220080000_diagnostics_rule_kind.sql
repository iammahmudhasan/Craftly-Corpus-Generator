-- Rule rejections from the website reached upload_diagnostics as kind 'system': the queue
-- patch in uploadQueuePrep.model.ts dropped failureKind, so the auto-resolve sweep never
-- touched them and they stayed open after the contributor uploaded successfully. The browser
-- now keeps the kind; this trigger also marks any web preflight report whose message is a
-- validator message as 'content' (browser tabs still on the old bundle), and the rows already
-- stuck are corrected, given the error codes the browser now gives them, and swept.
create or replace function private.diagnostic_kind_from_message()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.source = 'web' and new.stage = 'preflight'
     and coalesce(new.diagnostics->>'kind', 'system') = 'system'
     and coalesce(new.error_message, '') !~* '^\s*could not read file'
     and coalesce(new.error_message, '') ~* '^\s*(case \S+:|library/|manifest\.json|cases\.jsonl|exhibits/|batch must|source judgement|coding drift|justified-decline|multi-turn deficit|family grouping|assistant turn ratio|final assistant replies|duplicate \(task)'
  then
    new.diagnostics := coalesce(new.diagnostics, '{}'::jsonb) || jsonb_build_object('kind', 'content');
  end if;
  return new;
end;
$$;

drop trigger if exists upload_diagnostics_rule_kind on public.upload_diagnostics;
create trigger upload_diagnostics_rule_kind
  before insert or update of diagnostics, error_message on public.upload_diagnostics
  for each row execute function private.diagnostic_kind_from_message();

-- Rows already open: the trigger marks them content; the codes follow classifyFailureCode.
update public.upload_diagnostics
set diagnostics = diagnostics,
    error_code = case
      when error_message ~* '^[^|]*answer_span' then 'answer_span_invalid'
      when error_message ~* '^[^|]*a quote must be a slice of the exhibit' then 'quote_source_binary'
      when error_message ~* '^[^|]*companion' and error_message ~* '^[^|]*\.csv' then 'csv_companion_mismatch'
      when error_message ~* '^[^|]*check\.contains' then 'check_contains_missing'
      when error_message ~* '^[^|]*must pair with skill' then 'approach_skill_mismatch'
      when error_message ~* '^\s*library/' or error_message ~* '^[^|]*library doc_id' then 'library_index_invalid'
      when error_message ~* '^\s*manifest\.json' then 'manifest_field_missing'
      else error_code
    end,
    updated_at = now()
where status = 'open' and source = 'web' and stage = 'preflight';

select private.sweep_content_diagnostics();
