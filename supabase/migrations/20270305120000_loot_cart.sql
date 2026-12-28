-- RYT-273: one cart for what the DM hands out (owner's decisions of 28 December 2026,
-- docs/evidence/RYT-273/design.md; ADR 080).
--
-- What.
--   - public.distribute_loot, replaced. An allocation may be {character_id, lot_id, quantity}: units of a lot of
--     the stash for a character, with their own name, picture, notes and origin. Gold may carry lines and stash
--     at once, each character their own amount; from_stash, lines paid out of the stash's purse; award, which
--     journals it as a reward; and the quest, encounter or open promise it settles, as award_gold does.
--     Everything is one transaction: what leaves the stash goes first. What clients already open send keeps its
--     payload, digest and answer.
--   - public.undo_gold, replaced. It also takes back what the stash got of the batch, and refuses ('Insufficient
--     gold') when it is no longer there. A batch that took gold out of the stash is not undone ('Invalid state').
--   - private.stash_moves.reverses_group and private.stash_gold, replaced: a move of the stash's gold may say
--     which batch it reverses. private.economy_stash, patched, counts neither of the two.
--   - private.mcp_pending_preview_base, patched: the DM who approves an undo asked for by their AI also reads
--     what the stash gives back.
--
-- Actor matrix. Unchanged: both RPCs are the DM's, or an administrator's with access; anon has no execution;
--   Player, outsider and DM of another campaign: 'Forbidden'. A lot, a character, a quest, an encounter or a
--   promise of another campaign is refused. An OAuth token takes nothing out of the stash.
--
-- News. What a character gets of either origin is one row of theirs, and one notice.
--
-- Locks. The campaign first; then lots by id, the stash, the promise and purses by character id.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists, and the patches run in
-- both. Recovery, in both environments: first a web without the cart; then distribute_loot from
-- 20270302130000_stash_loot_and_sales.sql, undo_gold from 20270108120000_gold_journal.sql, stash_gold from
-- 20270302120000_stash.sql and economy_stash from 20270302140000_stash_news_and_economy.sql and the 'undo_gold' case of
-- mcp_pending_preview_base from 20270131120000_mcp_dm_live_play.sql. The column stays.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table private.stash_moves add column if not exists reverses_group uuid;
comment on column private.stash_moves.reverses_group is
  'RYT-273: the batch whose gold this move takes back.';
create unique index if not exists stash_moves_reverses on private.stash_moves (campaign_id, reverses_group)
  where reverses_group is not null;

/** Changes the stash's gold by delta and writes its move. The caller holds the campaign lock.
    Replaces 20270302120000_stash.sql: a move may say which batch it reverses. */
create or replace function private.stash_gold(target_campaign uuid, delta numeric, move_kind text,
  move_group uuid, target_character uuid, actor uuid, as_dm boolean, ref jsonb default null) returns numeric
language plpgsql security definer set search_path = '' as $fn$
declare balance numeric; new_revision bigint;
begin
  select s.gold into balance from private.stashes s where s.campaign_id = target_campaign for update;
  balance := coalesce(balance, 0) + delta;
  if balance < 0 then raise exception 'Insufficient gold' using errcode = 'P0001'; end if;
  if balance > 9999999999.99 then raise exception 'Gold limit' using errcode = 'P0001'; end if;
  if delta <> 0 then
    new_revision := private.stash_bump(target_campaign);
    update private.stashes s set gold = balance where s.campaign_id = target_campaign;
    insert into private.stash_moves (campaign_id, group_id, kind, delta, balance_after, stash_revision, people,
        character_id, actor_id, by_dm, order_id, reverses_group)
      values (target_campaign, move_group, move_kind, delta, balance, new_revision, (ref ->> 'people')::integer,
        target_character, actor, as_dm, (ref ->> 'order_id')::uuid,
        (ref ->> 'reverses_group')::uuid);
  end if;
  return balance;
end;
$fn$;

/** Hands out items and gold to characters and to the stash, and what the stash has to characters, once.
    Replaces 20270302130000_stash_loot_and_sales.sql. */
create or replace function public.distribute_loot(target_campaign uuid, allocations jsonb, batch_name text, request_id uuid, gold jsonb default null)
  returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  payload jsonb; prior jsonb; allocation record; definition public.item_definitions;
  saved_name text; batch_id uuid; receipt jsonb := '[]'::jsonb;
  recipe jsonb := '[]'::jsonb; grant_result jsonb; entry jsonb;
  gold_reason text; gold_lines jsonb; line record; result jsonb; stash_gold numeric; target_lot uuid;
  refs jsonb := '{}'::jsonb; paid public.reward_promises; shared_lines jsonb; shared_gold numeric; moved boolean := false;
begin
  perform private.shop_lock(target_campaign, true, null);
  -- A JSON null is no gold, like SQL null.
  if jsonb_typeof(gold) = 'null' then gold := null; end if;
  if jsonb_typeof(allocations) is distinct from 'array' then raise exception 'Invalid allocations' using errcode = '22023'; end if;
  if jsonb_array_length(allocations) > 100 or octet_length(allocations::text) > 32000
      or (jsonb_array_length(allocations) = 0 and gold is null) then
    raise exception 'Invalid allocations' using errcode = '22023';
  end if;
  if gold is not null and (jsonb_typeof(gold) <> 'object' or octet_length(gold::text) > 16000
      or not gold ?| array['lines', 'stash', 'from_stash']
      or exists (select 1 from jsonb_object_keys(gold) k where k not in ('lines', 'stash', 'from_stash', 'reason',
        'award', 'quest_id', 'encounter_id', 'promise_id'))
      or coalesce(jsonb_typeof(gold -> 'award'), 'boolean') <> 'boolean'
      -- What a quest or a promise pays is new gold, never the group's own.
      or (gold ?| array['award', 'quest_id', 'encounter_id', 'promise_id'] and not gold ?| array['lines', 'stash'])
      or (gold ? 'stash' and jsonb_typeof(gold -> 'stash') is distinct from 'number')
      or coalesce(jsonb_typeof(gold -> 'reason'), 'null') not in ('null', 'string')) then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  -- As every write that takes from the stash.
  if mcp.oauth_client() is not null and (coalesce(gold ? 'from_stash', false)
      or allocations @? '$[*].lot_id') then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if batch_name is not null then
    saved_name := private.check_text(batch_name, 80, false);
    -- What comes from the stash is there once: a saved batch is what comes from the storeroom.
    if not exists (select 1 from jsonb_array_elements(allocations) a where a ? 'definition_id') then
      raise exception 'Invalid allocations' using errcode = '22023'; end if;
  end if;
  payload := jsonb_build_array('distribute_loot', target_campaign, saved_name,
    encode(sha256(convert_to(allocations::text, 'UTF8')), 'hex'));
  if gold is not null then
    payload := payload || jsonb_build_array(encode(sha256(convert_to(gold::text, 'UTF8')), 'hex'));
  end if;
  prior := private.shop_claim(request_id, payload);
  if prior is not null then return prior; end if;
  if gold is not null then
    if exists (select 1 from public.gold_movements g where g.group_id = distribute_loot.request_id) then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    gold_reason := nullif(private.check_text(gold ->> 'reason', 200, true), '');
    if gold ? 'stash' then
      stash_gold := private.money_value(gold -> 'stash', 100000000);
      if stash_gold <= 0 then raise exception 'Invalid request' using errcode = '22023'; end if;
    end if;
    if gold ? 'lines' then
      select jsonb_agg(jsonb_build_object('character_id', x.line_character, 'amount', x.line_amount))
        into gold_lines from private.gold_lines(target_campaign, gold -> 'lines') x;
    end if;
    if gold ? 'from_stash' then
      select jsonb_agg(jsonb_build_object('character_id', x.line_character, 'amount', x.line_amount)),
          sum(x.line_amount)
        into shared_lines, shared_gold from private.gold_lines(target_campaign, gold -> 'from_stash') x;
    end if;
    refs := private.gold_refs(target_campaign, gold);
  end if;
  if exists (select 1 from private.stash_moves m
      where m.campaign_id = target_campaign and m.group_id = distribute_loot.request_id) then
    raise exception 'Request mismatch' using errcode = '22023'; end if;

  if saved_name is not null and (select count(*) from private.loot_batches where campaign_id = target_campaign)
      >= private.quota_limit('loot_batches_per_campaign') then
    raise exception 'Batch limit reached' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(allocations) a where jsonb_typeof(a) <> 'object'
    or jsonb_typeof(a->'quantity') is distinct from 'number'
    or case when a ? 'lot_id' then a - array['character_id','lot_id','quantity'] <> '{}'::jsonb
        or jsonb_typeof(a->'character_id') is distinct from 'string' or jsonb_typeof(a->'lot_id') <> 'string'
      else a - array['character_id','stash','definition_id','quantity','revision'] <> '{}'::jsonb
        or (a ? 'character_id') = (a ? 'stash') or (a ? 'stash' and a -> 'stash' <> 'true'::jsonb)
        or jsonb_typeof(a->'revision') is distinct from 'number'
        or (a ? 'character_id' and jsonb_typeof(a->'character_id') <> 'string')
        or jsonb_typeof(a->'definition_id') is distinct from 'string' end) then
    raise exception 'Invalid allocation' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(allocations) as a(character_id uuid, definition_id uuid, lot_id uuid)
      group by a.character_id, a.definition_id, a.lot_id having count(*) > 1) then
    raise exception 'Duplicate allocation' using errcode = '22023';
  end if;
  -- What leaves the stash goes first: it is as the DM saw it, and it makes room for what comes in.
  for allocation in select * from jsonb_to_recordset(allocations) as a(character_id uuid, lot_id uuid, quantity integer)
      where a.lot_id is not null order by a.lot_id, a.character_id
  loop
    if allocation.quantity is null or allocation.quantity not between 1 and 100000 then
      raise exception 'Invalid quantity' using errcode = '22023'; end if;
    perform 1 from public.characters c where c.campaign_id = target_campaign
      and c.id = allocation.character_id and (c.is_active or c.absent) and c.archived_at is null for share;
    if not found then raise exception 'Character unavailable' using errcode = '42501'; end if;
    perform private.lot_take(target_campaign, allocation.lot_id, allocation.quantity);
    grant_result := private.stack_add(target_campaign, allocation.character_id, allocation.lot_id,
      allocation.quantity, distribute_loot.request_id, gen_random_uuid());
    perform private.stash_thing(target_campaign, 'took', distribute_loot.request_id, allocation.lot_id,
      allocation.quantity, allocation.character_id);
    perform private.news_put(target_campaign, private.news_owner(target_campaign, allocation.character_id),
      allocation.character_id, 'item_received', (grant_result ->> 'item_id')::uuid, jsonb_build_object('items',
        jsonb_build_array(grant_result || jsonb_build_object('quantity', allocation.quantity, 'name',
          (select left(d.name, 80) from public.item_definitions d where d.campaign_id = target_campaign
            and d.id = (grant_result ->> 'definition_id')::uuid)))));
    receipt := receipt || jsonb_build_array(jsonb_build_object('character_id', allocation.character_id,
      'lot_id', allocation.lot_id, 'definition_id', grant_result -> 'definition_id',
      'quantity', allocation.quantity, 'event_id', grant_result -> 'event_id'));
    moved := true;
  end loop;
  for allocation in select * from jsonb_to_recordset(allocations) as a(character_id uuid, definition_id uuid, quantity integer, revision bigint, lot_id uuid)
      where a.lot_id is null
  loop
    if allocation.quantity is null or allocation.quantity not between 1 and 1000 then
      raise exception 'Invalid quantity' using errcode = '22023';
    end if;
    -- Without a character the line is for the stash.
    if allocation.character_id is not null then
      perform 1 from public.characters c where c.campaign_id = target_campaign
        and c.id = allocation.character_id and (c.is_active or c.absent) and c.archived_at is null for share;
      if not found then
        raise exception 'Character unavailable' using errcode = '42501';
      end if;
    end if;
    select * into definition from public.item_definitions d where d.campaign_id = target_campaign
      and d.id = allocation.definition_id and not d.archived for share;
    if not found then raise exception 'Item unavailable' using errcode = '42501'; end if;
    if definition.revision is distinct from allocation.revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if allocation.character_id is null then
      target_lot := private.lot_add(target_campaign, definition.id, 'dm', null, null, '', allocation.quantity);
      grant_result := jsonb_build_object('event_id', private.stash_thing(target_campaign, 'loot',
        distribute_loot.request_id, target_lot, allocation.quantity, null));
      entry := jsonb_build_object('stash', true, 'definition_id', definition.id, 'quantity', allocation.quantity);
    else
      grant_result := private.grant_units(target_campaign, allocation.character_id, definition.id, allocation.quantity, 'dm', gen_random_uuid());
      entry := jsonb_build_object('character_id', allocation.character_id, 'definition_id', definition.id, 'quantity', allocation.quantity);
    end if;
    recipe := recipe || jsonb_build_array(entry);
    receipt := receipt || jsonb_build_array(entry || jsonb_build_object('event_id',grant_result->'event_id'));
  end loop;
  if moved or target_lot is not null then perform private.stash_bump(target_campaign); end if;
  -- The group's own gold: it changes place, so no purse earns it.
  if shared_lines is not null then
    for line in select (x ->> 'character_id')::uuid character_id, (x ->> 'amount')::numeric amount
        from jsonb_array_elements(shared_lines) x order by 1 loop
      perform private.stash_gold(target_campaign, -line.amount, 'gold_out', distribute_loot.request_id,
        line.character_id, auth.uid(), true);
      perform private.news_put(target_campaign, private.news_owner(target_campaign, line.character_id),
        line.character_id, 'gold_changed', distribute_loot.request_id, jsonb_strip_nulls(jsonb_build_object(
          'delta', line.amount, 'reason', gold_reason, 'movement', 'stash_share',
          'group_id', distribute_loot.request_id, 'balance_after', private.move_gold(target_campaign,
            line.character_id, line.amount, 'stash', jsonb_build_object('group_id', distribute_loot.request_id,
              'reason', gold_reason)))));
    end loop;
  end if;
  if refs ? 'promise_id' then
    select * into paid from public.reward_promises p
      where p.campaign_id = target_campaign and p.id = (refs ->> 'promise_id')::uuid for update;
    if paid.status is distinct from 'open' then raise exception 'Invalid state' using errcode = 'P0001'; end if;
    if not refs ? 'quest_id' and paid.quest_id is not null then
      refs := refs || jsonb_build_object('quest_id', paid.quest_id); end if;
  end if;
  if stash_gold is not null then
    perform private.stash_gold(target_campaign, stash_gold, 'gold_loot', distribute_loot.request_id, null,
      auth.uid(), true);
  end if;
  if gold_lines is not null then
    for line in select (x ->> 'character_id')::uuid character_id, (x ->> 'amount')::numeric amount
        from jsonb_array_elements(gold_lines) x order by 1 loop
      perform private.move_gold(target_campaign, line.character_id, line.amount,
        case when (gold ->> 'award')::boolean then 'award' else 'loot' end,
        refs || jsonb_build_object('group_id', distribute_loot.request_id, 'reason', gold_reason));
    end loop;
  end if;
  if paid.id is not null then
    update public.reward_promises p set status = 'paid', paid_group = distribute_loot.request_id,
        settled_at = now(), updated_at = now(), revision = p.revision + 1
      where p.id = paid.id;
  end if;
  if saved_name is not null then
    insert into private.loot_batches(campaign_id, name, allocations)
      values (target_campaign, saved_name, recipe)
      on conflict (campaign_id, name) do nothing returning id into batch_id;
    if batch_id is null then raise exception 'Batch name in use' using errcode = '22023'; end if;
  end if;
  result := jsonb_build_object('allocations', receipt, 'batch_id', batch_id);
  if gold is not null then
    result := result || jsonb_build_object('gold', jsonb_build_object('group_id', distribute_loot.request_id,
      'reason', gold_reason, 'movements', private.gold_group_json(target_campaign, distribute_loot.request_id))
      || case when stash_gold is not null then jsonb_build_object('stash', stash_gold) else '{}'::jsonb end
      || case when shared_gold is not null then jsonb_build_object('from_stash', shared_gold) else '{}'::jsonb end
      || case when paid.id is not null then jsonb_build_object('promise', private.reward_promise_json(paid.id))
        else '{}'::jsonb end);
  end if;
  if target_lot is not null or stash_gold is not null then
    perform private.stash_news(target_campaign, distribute_loot.request_id, gold_reason); end if;
  return private.inventory_finish(request_id, payload, result);
end;
$fn$;

/** Reverses an award, a charge or the new gold of a loot batch (DM), once: one 'undo' row per character, and
    what the stash got of it goes back out. A promise paid by it is open again. Replaces
    20270108120000_gold_journal.sql. */
create or replace function public.undo_gold(target_campaign uuid, target_group uuid, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  request jsonb;
  m public.gold_movements;
  paid_promise uuid;
  result jsonb;
  stash_part numeric;
  heard record;
begin
  if viewer is null or target_campaign is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform private.shop_lock(target_campaign, true, null);
  if undo_gold.request_id is null or target_group is null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  request := jsonb_build_array('undo_gold', target_campaign, target_group);
  select * into prior from private.campaign_requests r where r.request_id = undo_gold.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.campaign_id <> target_campaign or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;
  if exists (select 1 from public.gold_movements g where g.group_id = undo_gold.request_id)
      or exists (select 1 from private.stash_moves s
        where s.campaign_id = target_campaign and s.group_id = undo_gold.request_id) then
    raise exception 'Request mismatch' using errcode = '22023'; end if;
  select sum(s.delta) into stash_part from private.stash_moves s
    where s.campaign_id = target_campaign and s.group_id = target_group and s.kind = 'gold_loot';
  if stash_part is null and not exists (select 1 from public.gold_movements g
      where g.campaign_id = target_campaign and g.group_id = target_group) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if exists (select 1 from public.gold_movements g where g.campaign_id = target_campaign
      and g.group_id = target_group and (g.reconstructed or g.kind not in ('award', 'charge', 'loot')))
      -- Its characters may be gone since; the stash remembers that it gave.
      or exists (select 1 from private.stash_moves s where s.campaign_id = target_campaign
        and s.group_id = target_group and s.lot_id is null and s.kind <> 'gold_loot') then
    raise exception 'Invalid state' using errcode = 'P0001'; end if;
  if exists (select 1 from public.gold_movements g
      where g.campaign_id = target_campaign and g.reverses_group = target_group)
      or exists (select 1 from private.stash_moves s
        where s.campaign_id = target_campaign and s.reverses_group = target_group) then
    raise exception 'Already undone' using errcode = 'P0001'; end if;
  if stash_part is not null then
    if mcp.oauth_client() is not null then raise exception 'Forbidden' using errcode = '42501'; end if;
    perform private.stash_gold(target_campaign, -stash_part, 'gold_out', undo_gold.request_id, null, viewer, true,
      jsonb_build_object('reverses_group', target_group));
    -- What the table heard of it: the row goes when it said nothing else.
    for heard in select n.id, n.user_id, n.payload ? 'items' things from private.player_news n
        where n.campaign_id = target_campaign and n.kind = 'stash_left' and n.subject_id = target_group
          and n.payload ? 'gold' and n.undone_at is null order by n.id for update loop
      if heard.things then
        update private.player_news n set payload = n.payload - 'gold' where n.id = heard.id;
      else
        delete from private.player_news n where n.id = heard.id;
      end if;
      perform private.news_signal(heard.user_id, target_campaign);
    end loop;
  end if;
  for m in select * from public.gold_movements g
      where g.campaign_id = target_campaign and g.group_id = target_group order by g.character_id loop
    perform private.move_gold(target_campaign, m.character_id, -m.delta, 'undo',
      jsonb_build_object('group_id', undo_gold.request_id, 'reverses_group', target_group, 'reason', m.reason,
        'quest_id', m.quest_id, 'encounter_id', m.encounter_id, 'promise_id', m.promise_id));
  end loop;
  update public.reward_promises p set status = 'open', paid_group = null, settled_at = null,
      updated_at = now(), revision = p.revision + 1
    where p.campaign_id = target_campaign and p.status = 'paid' and p.paid_group = target_group
    returning p.id into paid_promise;
  result := jsonb_build_object('group_id', undo_gold.request_id, 'kind', 'undo', 'reverses_group', target_group,
    'movements', private.gold_group_json(target_campaign, undo_gold.request_id),
    'promise', case when paid_promise is not null then private.reward_promise_json(paid_promise) end);
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (undo_gold.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

revoke all on function private.stash_gold(uuid, numeric, text, uuid, uuid, uuid, boolean, jsonb)
  from public, anon, authenticated;
revoke all on function public.distribute_loot(uuid, jsonb, text, uuid, jsonb), public.undo_gold(uuid, uuid, uuid)
  from public, anon;
grant execute on function public.distribute_loot(uuid, jsonb, text, uuid, jsonb), public.undo_gold(uuid, uuid, uuid)
  to authenticated;
$ddl$;
begin
  if to_regprocedure('private.economy_stash(uuid,timestamptz,timestamptz)') is null then
    raise exception 'Apply 20270302140000_stash_news_and_economy.sql first'; end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.economy_stash(uuid,timestamptz,timestamptz)') is null
        or to_regprocedure('pre_private.gold_refs(uuid,jsonb)') is null
        or to_regprocedure('pre_private.reward_promise_json(uuid)') is null
        or to_regprocedure('pre_private.news_owner(uuid,uuid)') is null then
      raise exception 'Incomplete PRE prerequisites for the loot cart';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

do $patches$
declare helper text; patch record; fn regprocedure; def text; own text;
begin
  foreach helper in array array['private', 'pre_private'] loop
    if to_regclass(helper || '.stash_moves') is null then continue; end if;
    -- A batch undone, and the move that undid it, say nothing of what the table earns.
    own := ' and m.reverses_group is null and not exists (select 1 from ' || helper || '.stash_moves u'
      || ' where u.campaign_id = m.campaign_id and u.reverses_group = m.group_id)';
    for patch in select * from (values
      ('economy_stash(uuid,timestamptz,timestamptz)', array[
        'where m.campaign_id = target_campaign and m.lot_id is null and m.created_at >= v.starts',
        'where m.campaign_id = target_campaign and m.kind = ''gold_loot'' and m.created_at >= level_from'],
        array['', ''], array[own, own]),
      -- The DM who approves an undo asked for by their AI reads what leaves the stash too.
      ('mcp_pending_preview_base(text,uuid,jsonb)', array[
        '(select string_agg(coalesce(c.name, ''?'') ||
          '' '' || m.delta::text',
        'where m.campaign_id = target_campaign and m.group_id = (call ->> ''group'')::uuid)'],
        array['concat_ws('', '', ', ''],
        array['', ', (select ''Stash '' || sum(s.delta)::text || '' gp'' from ' || helper || '.stash_moves s'
          || ' where s.campaign_id = target_campaign and s.group_id = (call ->> ''group'')::uuid'
          || ' and s.kind = ''gold_loot''))'])
      ) x(signature, anchors, openings, additions) loop
      fn := to_regprocedure(helper || '.' || patch.signature);
      if fn is null then raise exception '%.% missing', helper, patch.signature; end if;
      def := pg_get_functiondef(fn);
      if strpos(def, patch.additions[2]) > 0 then continue; end if;
      for n in 1..2 loop
        if (length(def) - length(replace(def, patch.anchors[n], ''))) / length(patch.anchors[n]) <> 1 then
          raise exception '%.% changed: one anchor expected', helper, patch.signature; end if;
        def := replace(def, patch.anchors[n], patch.openings[n] || patch.anchors[n] || patch.additions[n]);
      end loop;
      execute def;
    end loop;
  end loop;
end;
$patches$;
