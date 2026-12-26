-- RYT-263: the next session in account deletion, the account export and the daily retention run.
--
-- What.
--   - delete_my_account deletes the caller's answers and their rows of private.campaign_requests. Leaving
--     the campaigns already removes the answers through the foreign key to campaign_members; the
--     statement keeps the rule in sight. The request rows went with the Auth user in production and
--     stayed in PRE. Only their own actor can replay them, nothing references them, and the retention
--     run deletes them after 30 days, so nobody else's operation depends on one.
--   - export_my_data gains two sections, capped like the others: 'next_session_answers', the caller's
--     own rows (campaign, start, zone, going, note and dates), and 'next_sessions', the date (start,
--     zone, place and note) of each campaign the caller runs as an active DM. Never another person's
--     answer. Start and zone go as stored: converting them would break the whole export the day the
--     server stops knowing a zone.
--   - prune_stale_rows deletes the dates that ended, or whose hour passed, more than 90 days ago,
--     their answers with them. Until then the DM's next form starts from their hour and place. A row
--     that a running operation holds is skipped and goes on the next run.
--
-- How. The three functions are patched in place from their current definitions (pg_get_functiondef),
-- as 20270218120000_player_news_account_data.sql did. Each patch is skipped when already applied and
-- raises when its function or its anchor is missing. Production and PRE alike.
--
-- Actor matrix. Unchanged: deletion and export act on the caller only and anon cannot execute them;
-- prune_stale_rows stays owner-only (cron).
--
-- Recovery. Remove the added statements and sections (create or replace with the bodies before this
-- file).
set local lock_timeout = '5s';

do $deletion$
declare env text; priv text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.next_session_answers') is null then continue; end if;
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null then raise exception 'delete_my_account missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.next_session_answers where user_id = viewer') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'delete from %1$s.next_session_answers where user_id = viewer; '
      'delete from %1$s.campaign_requests where actor_id = viewer; %2$s', priv, anchor));
  end loop;
end;
$deletion$;

do $export$
declare env text; priv text; fn regprocedure; def text; anchor text := 'sections := jsonb_build_object(';
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.next_session_answers') is null then continue; end if;
    fn := to_regprocedure(env || '.export_my_data()');
    if fn is null then raise exception 'export_my_data missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '''next_session_answers'', coalesce(') > 0 then continue; end if;
    if strpos(def, anchor) = 0 then
      raise exception 'export_my_data changed: % not found in %', anchor, env; end if;
    execute replace(def, anchor, anchor || chr(10) || format(
      $section$    'next_session_answers', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select a.answered_at k, a.session_id id, jsonb_build_object('campaign_id', a.campaign_id,
          'starts_at', n.starts_at, 'time_zone', n.time_zone, 'going', a.going, 'note', a.note,
          'answered_at', a.answered_at, 'updated_at', a.updated_at) j
        from %1$s.next_session_answers a join %1$s.next_sessions n on n.id = a.session_id
        where a.user_id = viewer order by a.answered_at, a.session_id limit cap + 1) x), '[]'::jsonb),
    'next_sessions', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select n.created_at k, n.id, jsonb_build_object('campaign_id', n.campaign_id,
          'starts_at', n.starts_at, 'time_zone', n.time_zone, 'place', n.place, 'note', n.note) j
        from %1$s.next_sessions n where exists (select 1 from %2$s.campaign_members m
          where m.campaign_id = n.campaign_id and m.user_id = viewer and m.active and m.role = 'dm')
        order by n.created_at, n.id limit cap + 1) x), '[]'::jsonb),$section$,
      priv, env));
  end loop;
end;
$export$;

do $retention$
declare env text; priv text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.next_sessions') is null then continue; end if;
    fn := to_regprocedure(priv || '.prune_stale_rows()');
    if fn is null then raise exception 'prune_stale_rows missing in %', priv; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.next_sessions') > 0 then continue; end if;
    anchor := 'delete from ' || priv || '.account_deletion_requests r';
    if strpos(def, anchor) = 0 then
      raise exception 'prune_stale_rows changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'delete from %1$s.next_sessions ns where ns.id in (select x.id from %1$s.next_sessions x '
        'where coalesce(x.ended_at, x.starts_at) < now() - interval ''90 days'' for update skip locked); '
      'get diagnostics n = row_count; result := result || jsonb_build_object(''next_sessions'', n); %2$s',
      priv, anchor));
  end loop;
end;
$retention$;
