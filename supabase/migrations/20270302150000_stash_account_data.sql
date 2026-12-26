-- RYT-265, part 5 of 5: the stash in account deletion, the account export and the daily retention run (ADR
-- 080). Parts 1 to 4 are 20270302120000_stash.sql to 20270302140000_stash_news_and_economy.sql.
--
-- What.
--   - delete_my_account clears the caller as the author of moves. The move stays, with the character's name:
--     it says where a thing or the gold of the group went. In production deleting the Auth user does it as
--     well; in PRE this statement is what does. The characters and what they carry are handled as before.
--   - export_my_data gains 'stash_moves', capped like the others: what the caller left, took, gave back, put
--     in or shared, in which campaign, for which character and when. No account id. The names of the item and
--     the character only while the caller is an active member, as the rest of the export.
--   - prune_stale_rows deletes moves of things that are older than 180 days and past the newest 500 of their
--     campaign (one request goes or stays whole), and then the empty lots that no move names. Gold moves stay,
--     as gold_movements do. Nothing that is in the stash ever expires. A taking whose move was deleted can no
--     longer be given back with its button; it can be left again.
--
-- How. The three functions are patched in place from their current definitions (pg_get_functiondef), after
-- 20270227140000_notices_account_data.sql and as it did. Each patch is skipped when already applied and
-- raises when its function is missing or its anchor is not there exactly once. Production and PRE alike.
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
  if to_regclass('private.stash_moves') is null then raise exception 'Apply 20270302120000_stash.sql first'; end if;
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    if to_regclass(helper || '.stash_moves') is null then raise exception '%.stash_moves missing', helper; end if;
    for patch in select * from (values
      (env || '.delete_my_account(text,uuid)', '.stash_moves set actor_id = null',
        'delete from ' || env || '.profiles where user_id = viewer;',
        'update ' || helper || '.stash_moves set actor_id = null where actor_id = viewer; delete from '
          || env || '.profiles where user_id = viewer;'),
      (env || '.export_my_data()', '''stash_moves'', coalesce(',
        'sections := jsonb_build_object(',
        'sections := jsonb_build_object(' || chr(10) || format(
          $section$    'stash_moves', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select m.created_at k, m.id, jsonb_build_object('campaign_id', m.campaign_id, 'character_id', m.character_id,
          'character', case when me.active then c.name end, 'kind', m.kind,
          'item', case when me.active then d.name end, 'quantity', m.quantity, 'gold', m.delta,
          'as_dm', m.by_dm, 'created_at', m.created_at) j
        from %1$s.stash_moves m
          left join %2$s.campaign_members me on me.campaign_id = m.campaign_id and me.user_id = viewer
          left join %2$s.characters c on c.campaign_id = m.campaign_id and c.id = m.character_id
          left join %1$s.stash_lots l on l.campaign_id = m.campaign_id and l.id = m.lot_id
          left join %2$s.item_definitions d on d.campaign_id = l.campaign_id and d.id = l.definition_id
        where m.actor_id = viewer order by m.created_at, m.id limit cap + 1) x), '[]'::jsonb),$section$,
          helper, env)),
      (helper || '.prune_stale_rows()', '.stash_moves',
        'delete from ' || helper || '.account_deletion_requests r',
        format(
          'delete from %1$s.stash_moves sm where sm.id in (select x.id from %1$s.stash_moves x '
            'where x.id in (select k.id from (select m.id, m.created_at, rank() over '
            '(partition by m.campaign_id order by m.created_at desc) place '
            'from %1$s.stash_moves m where m.lot_id is not null) k '
            'where k.place > 500 and k.created_at < now() - interval ''180 days'') for update skip locked); '
          'get diagnostics n = row_count; result := result || jsonb_build_object(''stash_moves'', n); '
          'delete from %1$s.stash_lots sl where sl.id in (select x.id from %1$s.stash_lots x '
            'where x.quantity = 0 and not exists (select 1 from %1$s.stash_moves m '
            'where m.campaign_id = x.campaign_id and m.lot_id = x.id) for update skip locked); '
          'get diagnostics n = row_count; result := result || jsonb_build_object(''stash_lots'', n); '
          'delete from %1$s.account_deletion_requests r', helper))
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
