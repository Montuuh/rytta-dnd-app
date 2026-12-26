-- RYT-254: player news in account deletion, the account export and the daily retention run.
--
-- What.
--   - delete_my_account deletes the caller's news, module visits and signals, and clears the
--     caller as the actor of other people's news. In production the Auth deletion cascades as
--     well; in PRE, where the shared Auth user is not deleted, these statements are what removes
--     them.
--   - export_my_data gains a 'news' section (capped like the others): the caller's own rows with
--     kind, module, character, payload and dates, created since the release gate opened
--     (private.news_visible_from). Never the actor's id.
--   - prune_stale_rows deletes news older than 31 days (the tray reads 30), keeps the newest 300
--     per Player and campaign, and deletes signals older than a day. Rows a running operation
--     holds are skipped and go on the next run.
--
-- How. The three functions are patched in place from their current definitions
-- (pg_get_functiondef), as every migration since 20261217120000 does: deletion statements before
-- the profile deletion, the export section first in the sections object, the retention
-- statements before the account deletion requests. Each patch is skipped when already applied and
-- raises when its anchor is missing. Production and PRE alike.
--
-- Actor matrix. Unchanged: deletion and export act on the caller only, anon cannot execute
-- them; prune_stale_rows stays owner-only (cron).
--
-- Recovery. Remove the added statements and section (create or replace with the bodies before
-- this file).
set local lock_timeout = '5s';

do $deletion$
declare env text; priv text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.player_news') is null then continue; end if;
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null then raise exception 'delete_my_account missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.player_news where user_id = viewer') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'delete from %1$s.player_news where user_id = viewer; '
      'update %1$s.player_news set actor_id = null where actor_id = viewer; '
      'delete from %1$s.player_news_reads where user_id = viewer; '
      'delete from %2$s.news_signals where user_id = viewer; %3$s',
      priv, env, anchor));
  end loop;
end;
$deletion$;

do $export$
declare env text; priv text; fn regprocedure; def text; anchor text := 'sections := jsonb_build_object(';
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.player_news') is null then continue; end if;
    fn := to_regprocedure(env || '.export_my_data()');
    if fn is null then raise exception 'export_my_data missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '''news'', coalesce(') > 0 then continue; end if;
    if strpos(def, anchor) = 0 then
      raise exception 'export_my_data changed: % not found in %', anchor, env; end if;
    execute replace(def, anchor, anchor || chr(10) || format(
      $section$    'news', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select n.created_at k, n.id, jsonb_build_object('id', n.id, 'campaign_id', n.campaign_id,
          'character_id', n.character_id, 'kind', n.kind, 'module', n.module, 'payload', n.payload,
          'created_at', n.created_at, 'updated_at', n.updated_at, 'seen_at', n.seen_at,
          'card_shown_at', n.card_shown_at, 'undone_at', n.undone_at) j
        from %1$s.player_news n
        where n.user_id = viewer and n.created_at >= %1$s.news_visible_from()
        order by n.created_at, n.id limit cap + 1) x), '[]'::jsonb),$section$,
      priv));
  end loop;
end;
$export$;

do $retention$
declare env text; priv text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.player_news') is null then continue; end if;
    fn := to_regprocedure(priv || '.prune_stale_rows()');
    if fn is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.player_news') > 0 then continue; end if;
    anchor := 'delete from ' || priv || '.account_deletion_requests r';
    if strpos(def, anchor) = 0 then
      raise exception 'prune_stale_rows changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'delete from %1$s.player_news pn where pn.id in (select x.id from %1$s.player_news x '
        'where x.created_at < now() - interval ''31 days'' for update skip locked); '
      'get diagnostics n = row_count; result := result || jsonb_build_object(''player_news_expired'', n); '
      'delete from %1$s.player_news pn where pn.id in (select y.id from %1$s.player_news y '
        'where y.id in (select k.id from (select v.id, row_number() over '
        '(partition by v.user_id, v.campaign_id order by v.updated_at desc, v.id desc) rank '
        'from %1$s.player_news v) k where k.rank > 300) for update skip locked); '
      'get diagnostics n = row_count; result := result || jsonb_build_object(''player_news_trimmed'', n); '
      'delete from %2$s.news_signals s where s.created_at < now() - interval ''1 day''; '
      'get diagnostics n = row_count; result := result || jsonb_build_object(''news_signals'', n); %3$s',
      priv, env, anchor));
  end loop;
end;
$retention$;
