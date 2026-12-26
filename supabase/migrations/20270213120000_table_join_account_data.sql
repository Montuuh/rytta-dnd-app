-- RYT-245: table codes and join requests in account deletion and the account export.
--
-- What.
--   - delete_my_account also deletes the caller's join requests (their signals cascade), and
--     clears the caller as the DM who decided other requests and as the creator of a table code.
--     In production the Auth deletion cascades as well; in PRE, where the shared Auth user is not
--     deleted, these statements are what removes them.
--   - Code attempts are not deleted by delete_my_account: they are pruned after a day, and only
--     the foreign key's cascade removes them, when the Auth user itself is deleted (production).
--     A PRE account deletion, whose Auth user survives, therefore does not reset its limits; a
--     production deletion that keeps or bans the Auth user leaves them to the daily pruning.
--   - export_my_data gains a 'join_requests' section (capped like the others): campaign id,
--     status (a pending row past its expiry reads 'lapsed'), dates, and the campaign name only
--     while the account is an active member or its request is still waiting.
--
-- How. Both functions are patched in place from their current definitions (pg_get_functiondef),
-- as every migration since 20261217120000 does, so nothing added by earlier migrations is lost:
-- the deletion statements go before the profile deletion, the export section first in the
-- sections object. Each patch is skipped when already applied and raises when its anchor is
-- missing. Production and PRE alike.
--
-- Actor matrix. Unchanged: both functions act on the caller only; anon cannot execute them.
--
-- Recovery. Apply this file's inverse by removing the added statements and section from both
-- functions (create or replace with the bodies before this file).
set local lock_timeout = '5s';

do $deletion$
declare env text; priv text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.campaign_join_requests') is null then continue; end if;
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null then raise exception 'delete_my_account missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.campaign_join_requests') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.campaign_join_requests set decided_by = null where decided_by = viewer; '
      'delete from %1$s.campaign_join_requests where user_id = viewer; '
      'update %1$s.campaign_join_codes set created_by = null where created_by = viewer; %2$s',
      priv, anchor));
  end loop;
end;
$deletion$;

do $export$
declare env text; priv text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.campaign_join_requests') is null then continue; end if;
    fn := to_regprocedure(env || '.export_my_data()');
    if fn is null then raise exception 'export_my_data missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '''join_requests'', coalesce(') > 0 then continue; end if;
    anchor := 'sections := jsonb_build_object(';
    if strpos(def, anchor) = 0 then
      raise exception 'export_my_data changed: % not found in %', anchor, env; end if;
    execute replace(def, anchor, anchor || chr(10) || format(
      $section$    'join_requests', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select r.created_at k, r.id, jsonb_build_object('id', r.id, 'campaign_id', r.campaign_id,
          'campaign_name', case when (r.status = 'pending' and r.expires_at > now())
              or exists (select 1 from %1$s.campaign_members m
                where m.campaign_id = r.campaign_id and m.user_id = viewer and m.active)
            then c.name end,
          'status', case when r.status = 'pending' and r.expires_at <= now() then 'lapsed'
            else r.status end,
          'created_at', r.created_at, 'expires_at', r.expires_at, 'decided_at', r.decided_at) j
        from %2$s.campaign_join_requests r join %1$s.campaigns c on c.id = r.campaign_id
        where r.user_id = viewer order by r.created_at, r.id limit cap + 1) x), '[]'::jsonb),$section$,
      env, priv));
  end loop;
end;
$export$;
