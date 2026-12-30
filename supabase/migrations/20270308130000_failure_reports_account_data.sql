-- RYT-276, part 2 of 2: the failures somebody met in account deletion, the account export and the daily retention
-- run (ADR 084). Part 1 is 20270308120000_failure_reports.sql.
--
-- What.
--   - delete_my_account deletes the caller's reports, words included. In production deleting the Auth user does it as
--     well; in PRE this statement is what does. A failure left without reports shows nowhere and goes that night.
--   - export_my_data gains 'failure_reports', capped like the others: all that is kept of each, and what the caller
--     wrote. The name of the campaign only while they are an active member, as in the rest of the export.
--   - prune_stale_rows deletes the reports of more than 90 days, and the failures without any.
--
-- How. The three functions are changed in place from their current definitions (pg_get_functiondef), as
-- 20270304130000_cheat_sheet_account_data.sql did. Each patch is skipped when already applied and raises when its
-- function is missing or its anchor is not there exactly once. Production and PRE alike.
--
-- Actor matrix. Unchanged: deletion and export act on the caller only and anon cannot execute them;
-- prune_stale_rows stays owner-only (cron).
--
-- Recovery. Remove the added statements and section (create or replace with the bodies before this file).
set local lock_timeout = '5s';

do $patches$
declare env text; helper text; patch record; fn regprocedure; def text;
begin
  if to_regclass('private.failure_reports') is null then
    raise exception 'Apply 20270308120000_failure_reports.sql first'; end if;
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    if to_regclass(helper || '.failure_reports') is null then
      raise exception '%.failure_reports missing', helper; end if;
    for patch in select * from (values
      (env || '.delete_my_account(text,uuid)', '.failure_reports where user_id = viewer',
        '.cheat_sheets where user_id = viewer',
        'delete from ' || env || '.profiles where user_id = viewer;',
        'delete from ' || helper || '.failure_reports where user_id = viewer; delete from '
          || env || '.profiles where user_id = viewer;'),
      (env || '.export_my_data()', '''failure_reports'', coalesce(', '''cheat_sheets'', coalesce(',
        'sections := jsonb_build_object(',
        'sections := jsonb_build_object(' || chr(10) || format(
          $section$    'failure_reports', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select r.happened_at k, r.id, jsonb_build_object('happened_at', r.happened_at, 'kind', f.kind,
          'screen', f.place, 'operation', f.operation, 'code', f.code, 'campaign_id', r.campaign_id,
          'campaign_name', case when me.active then c.name end, 'error', r.error, 'trace', r.trace,
          'build', r.build, 'device', r.device, 'browser', r.browser, 'installed', r.installed, 'note', r.note) j
        from %1$s.failure_reports r join %1$s.failures f on f.id = r.failure_id
          left join %2$s.campaigns c on c.id = r.campaign_id
          left join %2$s.campaign_members me on me.campaign_id = r.campaign_id and me.user_id = viewer
        where r.user_id = viewer and mcp.oauth_client() is null
        order by r.happened_at, r.id limit cap + 1) x), '[]'::jsonb),$section$,
          helper, env)),
      (helper || '.prune_stale_rows()', '.failure_reports', '''cheat_sheets'', n',
        'delete from ' || helper || '.account_deletion_requests r',
        format(
          'delete from %1$s.failure_reports r where r.received_at < now() - interval ''90 days''; '
          'get diagnostics n = row_count; result := result || jsonb_build_object(''failure_reports'', n); '
          'delete from %1$s.failures f where f.last_at < now() - interval ''1 hour'' '
            'and not exists (select 1 from %1$s.failure_reports r where r.failure_id = f.id); '
          'get diagnostics n = row_count; result := result || jsonb_build_object(''failures'', n); '
          'delete from %1$s.account_deletion_requests r', helper))
      ) x(signature, done, before, anchor, replacement) loop
      fn := to_regprocedure(patch.signature);
      if fn is null then raise exception '% missing', patch.signature; end if;
      def := pg_get_functiondef(fn);
      if strpos(def, patch.done) > 0 then continue; end if;
      if strpos(def, patch.before) = 0 then
        raise exception '%: apply 20270304130000_cheat_sheet_account_data.sql first', patch.signature; end if;
      if (length(def) - length(replace(def, patch.anchor, ''))) / length(patch.anchor) <> 1 then
        raise exception '% changed: one anchor expected', patch.signature; end if;
      execute replace(def, patch.anchor, patch.replacement);
    end loop;
  end loop;
end;
$patches$;
