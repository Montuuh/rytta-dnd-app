-- RYT-266, part 4 of 4: what the DM shows in account deletion, the account export and the daily retention run (ADR
-- 081). Parts 1 to 3 are 20270303120000_table_shows.sql to 20270303140000_table_shows_notices.sql.
--
-- What.
--   - delete_my_account deletes what the caller was shown and their signals, and clears them as the author of what
--     they showed: it stays for whoever keeps it. In production deleting the Auth user does it as well; in PRE these
--     statements are what does. A campaign that goes takes its shows, and the hourly purge their files.
--   - export_my_data gains two sections, capped like the others. shown_to_me: when, campaign, kind, when they opened
--     and closed it, and the words only of what they keep and can read now. shown_by_me: when, campaign, kind, words,
--     the DM's own name for it, whether it was kept and how many people it was for: never who, nor whether they opened
--     it. No account id and no path of a file in either. Each of notice_devices gains its new switch, show.
--   - prune_stale_rows deletes what was not kept 30 days after it ended or its hours passed. What is kept stays until
--     the DM removes it. The notices of kind 'shown' go after 2 days, like the turns and the gifts.
--
-- How. The three functions are changed in place from their current definitions (pg_get_functiondef), on top of
-- 20270302150000_stash_account_data.sql and as it did. Each patch is skipped when already applied and raises when
-- its function is missing or its anchor is not there exactly once. Production and PRE alike.
--
-- Actor matrix. Unchanged: deletion and export act on the caller only and anon cannot execute them;
-- prune_stale_rows stays owner-only (cron).
--
-- Locks. The retention skips rows a running operation holds; they go on the next run.
--
-- Recovery. Remove the added statements and sections (create or replace with the bodies before this file).
set local lock_timeout = '5s';

do $patches$
declare env text; helper text; patch record; fn regprocedure; def text;
begin
  if to_regclass('private.table_shows') is null then
    raise exception 'Apply 20270303120000_table_shows.sql first'; end if;
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    if to_regclass(helper || '.table_shows') is null then raise exception '%.table_shows missing', helper; end if;
    if to_regprocedure(helper || '.push_shown(uuid,uuid)') is null then
      raise exception 'Apply 20270303140000_table_shows_notices.sql first'; end if;
    for patch in select * from (values
      (env || '.delete_my_account(text,uuid)', '.table_shows set shown_by = null',
        'delete from ' || env || '.profiles where user_id = viewer;',
        -- Shows, people, signals: the order of the locks.
        format('update %1$s.table_shows set shown_by = null where shown_by = viewer; '
          'delete from %1$s.table_show_people where user_id = viewer; '
          'delete from %2$s.show_signals where user_id = viewer; '
          'delete from %2$s.profiles where user_id = viewer;', helper, env)),
      (env || '.export_my_data()', '''shown_to_me'', coalesce(',
        'sections := jsonb_build_object(',
        'sections := jsonb_build_object(' || chr(10) || format(
          $section$    'shown_to_me', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select s.created_at k, s.id, jsonb_build_object('campaign_id', s.campaign_id,
          'campaign_name', case when me.active then c.name end, 'kind', s.kind, 'shown_at', s.created_at,
          'opened_at', p.opened_at, 'closed_at', p.closed_at,
          'content', case when s.keep and %1$s.can_use_chronicles(s.campaign_id) then s.content end) j
        from %1$s.table_show_people p join %1$s.table_shows s on s.id = p.show_id
          join %2$s.campaigns c on c.id = s.campaign_id
          left join %2$s.campaign_members me on me.campaign_id = s.campaign_id and me.user_id = viewer
        where p.user_id = viewer order by s.created_at, s.id limit cap + 1) x), '[]'::jsonb),
    'shown_by_me', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select s.created_at k, s.id, jsonb_build_object('campaign_id', s.campaign_id,
          'campaign_name', case when me.active then c.name end, 'kind', s.kind, 'shown_at', s.created_at,
          'content', s.content, 'label', s.label, 'keep', s.keep, 'for_all', s.for_all,
          'people', (select count(*) from %1$s.table_show_people p where p.show_id = s.id)) j
        from %1$s.table_shows s join %2$s.campaigns c on c.id = s.campaign_id
          left join %2$s.campaign_members me on me.campaign_id = s.campaign_id and me.user_id = viewer
        where s.shown_by = viewer order by s.created_at, s.id limit cap + 1) x), '[]'::jsonb),$section$,
          helper, env)),
      (env || '.export_my_data()', '''show'', d.show_on', '''join'', d.join_on,',
        '''join'', d.join_on, ''show'', d.show_on,'),
      (helper || '.prune_stale_rows()', '.table_shows',
        'delete from ' || helper || '.account_deletion_requests r',
        format(
          'delete from %1$s.table_shows ts where ts.id in (select x.id from %1$s.table_shows x '
            'where not x.keep and least(x.ended_at, x.created_at + interval ''4 hours'') '
            '< now() - interval ''30 days'' for update skip locked); '
          'get diagnostics n = row_count; result := result || jsonb_build_object(''table_shows'', n); '
          'delete from %1$s.account_deletion_requests r', helper)),
      (helper || '.prune_stale_rows()', '(''turn'', ''gift'', ''join'', ''shown'')',
        'x.kind in (''turn'', ''gift'', ''join'')', 'x.kind in (''turn'', ''gift'', ''join'', ''shown'')')
      ) x(signature, done, anchor, replacement) loop
      fn := to_regprocedure(patch.signature);
      if fn is null then raise exception '% missing', patch.signature; end if;
      def := pg_get_functiondef(fn);
      if strpos(def, patch.done) > 0 then continue; end if;
      if (length(def) - length(replace(def, patch.anchor, ''))) / length(patch.anchor) <> 1 then
        raise exception '% changed: one anchor expected', patch.signature; end if;
      execute replace(def, patch.anchor, patch.replacement);
    end loop;
  end loop;
end;
$patches$;
