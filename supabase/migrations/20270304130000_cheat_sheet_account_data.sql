-- RYT-268, part 2 of 2: the DM's own leaf of the cheat sheet in account deletion, the account export and the daily
-- retention run (ADR 082). Part 1 is 20270304120000_cheat_sheet.sql.
--
-- What.
--   - delete_my_account deletes the caller's sheets, in every campaign. In production deleting the Auth user does
--     it as well; in PRE this statement is what does. A campaign that goes takes its sheets.
--   - export_my_data gains 'cheat_sheets', capped like the others: the campaign, the paper, and the kind and name
--     of each pin. The words are the caller's own, so they also come out once they are no longer a DM there; the
--     name of the campaign only while they are an active member, as in the rest of the export.
--   - prune_stale_rows deletes the sheet of whoever has not been an active DM of the campaign for 30 days. The
--     first run that finds it writes the date (unused_since) and one that finds them a DM again clears it: a paper
--     that nobody had touched for a month would otherwise go the same night its DM changed role.
--
-- How. The three functions are changed in place from their current definitions (pg_get_functiondef), on top of
-- 20270303150000_table_shows_account_data.sql and as it did. Each patch is skipped when already applied and raises
-- when its function is missing or its anchor is not there exactly once. Production and PRE alike.
--
-- Actor matrix. Unchanged: deletion and export act on the caller only and anon cannot execute them;
-- prune_stale_rows stays owner-only (cron).
--
-- Locks. The retention skips rows a running operation holds; they go on the next run.
--
-- Recovery. Remove the added statements and section (create or replace with the bodies before this file).
set local lock_timeout = '5s';

do $patches$
declare env text; helper text; patch record; fn regprocedure; def text;
begin
  if to_regclass('private.cheat_sheets') is null then
    raise exception 'Apply 20270304120000_cheat_sheet.sql first'; end if;
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    if to_regclass(helper || '.cheat_sheets') is null then raise exception '%.cheat_sheets missing', helper; end if;
    for patch in select * from (values
      (env || '.delete_my_account(text,uuid)', '.cheat_sheets where user_id = viewer',
        '.table_shows set shown_by = null',
        'delete from ' || env || '.profiles where user_id = viewer;',
        'delete from ' || helper || '.cheat_sheets where user_id = viewer; delete from '
          || env || '.profiles where user_id = viewer;'),
      (env || '.export_my_data()', '''cheat_sheets'', coalesce(', '''shown_to_me'', coalesce(',
        'sections := jsonb_build_object(',
        'sections := jsonb_build_object(' || chr(10) || format(
          $section$    'cheat_sheets', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select s.updated_at k, s.campaign_id id, jsonb_build_object('campaign_id', s.campaign_id,
          'campaign_name', case when me.active then c.name end, 'note', s.note, 'updated_at', s.updated_at,
          'pins', (select coalesce(jsonb_agg(p.pin - 'ref' order by p.place), '[]'::jsonb)
            from jsonb_array_elements(s.pins) with ordinality p(pin, place))) j
        from %1$s.cheat_sheets s join %2$s.campaigns c on c.id = s.campaign_id
          left join %2$s.campaign_members me on me.campaign_id = s.campaign_id and me.user_id = viewer
        where s.user_id = viewer and mcp.oauth_client() is null
        order by s.updated_at, s.campaign_id limit cap + 1) x), '[]'::jsonb),$section$,
          helper, env)),
      (helper || '.prune_stale_rows()', '.cheat_sheets', '''table_shows'', n',
        'delete from ' || helper || '.account_deletion_requests r',
        format(
          'update %1$s.cheat_sheets cs set unused_since = case when cs.unused_since is null then now() end '
            'where (cs.campaign_id, cs.user_id) in (select x.campaign_id, x.user_id from %1$s.cheat_sheets x '
            'where (x.unused_since is null) <> exists (select 1 from %2$s.campaign_members m '
            'where m.campaign_id = x.campaign_id and m.user_id = x.user_id and m.active and m.role = ''dm'') '
            'for update skip locked); '
          'delete from %1$s.cheat_sheets cs where (cs.campaign_id, cs.user_id) in '
            '(select x.campaign_id, x.user_id from %1$s.cheat_sheets x '
            'where x.unused_since < now() - interval ''30 days'' '
            'and not exists (select 1 from %2$s.campaign_members m where m.campaign_id = x.campaign_id '
            'and m.user_id = x.user_id and m.active and m.role = ''dm'') for update skip locked); '
          'get diagnostics n = row_count; result := result || jsonb_build_object(''cheat_sheets'', n); '
          'delete from %1$s.account_deletion_requests r', helper, env))
      ) x(signature, done, before, anchor, replacement) loop
      fn := to_regprocedure(patch.signature);
      if fn is null then raise exception '% missing', patch.signature; end if;
      def := pg_get_functiondef(fn);
      if strpos(def, patch.done) > 0 then continue; end if;
      if strpos(def, patch.before) = 0 then
        raise exception '%: apply 20270303150000_table_shows_account_data.sql first', patch.signature; end if;
      if (length(def) - length(replace(def, patch.anchor, ''))) / length(patch.anchor) <> 1 then
        raise exception '% changed: one anchor expected', patch.signature; end if;
      execute replace(def, patch.anchor, patch.replacement);
    end loop;
  end loop;
end;
$patches$;
