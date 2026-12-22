-- RYT-264: notices on the phone in account deletion, the account export and the daily retention run.
--
-- What.
--   - delete_my_account deletes the caller's devices, and what waited for them goes with the rows. In
--     production the Auth deletion cascades as well; in PRE this statement is what removes them.
--   - export_my_data gains 'notice_devices', capped like the others: when each was added and last seen,
--     language, zone, switches, silence, and the host of its push service. Never the address nor its keys:
--     whoever holds them can write to that browser.
--   - prune_stale_rows deletes what was sent or dropped more than 2 days ago (45 for the kinds of the next
--     session, whose keys must outlive the date), devices not seen for 180 days or whose sign-in is gone,
--     and the log of the minute tick older than 2 days, which grows by 1,440 rows a day. Rows a running
--     operation holds go on the next run. auth.sessions is read only while there are devices, so a
--     database without notices does not need that table.
--
-- How. The three functions are patched in place from their current definitions (pg_get_functiondef), after
-- 20270226130000_next_session_account_data.sql and as it did. Each patch is skipped when already applied
-- and raises when its function or its anchor is missing. Production and PRE alike.
--
-- Actor matrix. Unchanged: deletion and export act on the caller only and anon cannot execute them;
-- prune_stale_rows stays owner-only (cron).
--
-- Recovery. Remove the added statements and section (create or replace with the bodies before this file).
set local lock_timeout = '5s';

do $deletion$
declare env text; priv text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.push_devices') is null then continue; end if;
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null then raise exception 'delete_my_account missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.push_devices where user_id = viewer') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format('delete from %1$s.push_devices where user_id = viewer; %2$s', priv, anchor));
  end loop;
end;
$deletion$;

do $export$
declare env text; priv text; fn regprocedure; def text; anchor text := 'sections := jsonb_build_object(';
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.push_devices') is null then continue; end if;
    fn := to_regprocedure(env || '.export_my_data()');
    if fn is null then raise exception 'export_my_data missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '''notice_devices'', coalesce(') > 0 then continue; end if;
    if strpos(def, anchor) = 0 then
      raise exception 'export_my_data changed: % not found in %', anchor, env; end if;
    execute replace(def, anchor, anchor || chr(10) || format(
      $section$    'notice_devices', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select d.created_at k, d.id, jsonb_build_object('created_at', d.created_at, 'seen_at', d.seen_at,
          'language', d.language, 'time_zone', d.time_zone, 'turn', d.turn_on, 'gift', d.gift_on,
          'next', d.next_on, 'join', d.join_on, 'muted_until', d.muted_until,
          'service', split_part(d.endpoint, '/', 3)) j
        from %1$s.push_devices d where d.user_id = viewer
        order by d.created_at, d.id limit cap + 1) x), '[]'::jsonb),$section$,
      priv));
  end loop;
end;
$export$;

do $retention$
declare env text; priv text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.push_devices') is null then continue; end if;
    fn := to_regprocedure(priv || '.prune_stale_rows()');
    if fn is null then raise exception 'prune_stale_rows missing in %', priv; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.push_devices') > 0 then continue; end if;
    anchor := 'delete from ' || priv || '.account_deletion_requests r';
    if strpos(def, anchor) = 0 then
      raise exception 'prune_stale_rows changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'delete from %1$s.push_outbox po where po.id in (select x.id from %1$s.push_outbox x '
        'where x.state <> ''pending'' and x.settled_at < now() - case when x.kind in (''turn'', ''gift'', ''join'') '
        'then interval ''2 days'' else interval ''45 days'' end for update skip locked); '
      'get diagnostics n = row_count; result := result || jsonb_build_object(''push_outbox'', n); n := 0; '
      'if exists (select 1 from %1$s.push_devices) then '
        'delete from %1$s.push_devices pd where pd.id in (select x.id from %1$s.push_devices x '
          'where x.seen_at < now() - interval ''180 days'' or not exists (select 1 from auth.sessions s '
          'where s.id = x.session_id and s.user_id = x.user_id) for update skip locked); '
        'get diagnostics n = row_count; end if; '
      'result := result || jsonb_build_object(''push_devices'', n); '
      'if to_regclass(''cron.job_run_details'') is not null then begin '
        'execute ''delete from cron.job_run_details r where r.end_time < now() - interval ''''2 days'''' '
          'and r.jobid in (select j.jobid from cron.job j where j.jobname = ''''rytta-push-tick'''')''; '
      'exception when others then raise warning ''log of the notice tick not pruned''; end; end if; %2$s',
      priv, anchor));
  end loop;
end;
$retention$;
