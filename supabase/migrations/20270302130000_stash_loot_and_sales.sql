-- RYT-265, part 3 of 5: loot and sales reach the stash, loot reaches who has not come, and what already read
-- items learns that the stash holds some (owner's decisions G7, G8 and G9, 23 December 2026; ADR 080).
-- Parts 1 and 2 are 20270302120000_stash.sql and 20270302125000_stash_rpcs.sql.
--
-- What.
--   - public.distribute_loot, replaced. An allocation has either character_id or "stash": true; gold has
--     either lines or "stash": amount, and then its answer says it too. A line for the stash answers the
--     move as event_id. A character may be absent; a reserve one is refused, as before. What today's web
--     sends keeps its payload, digest and answer, so an old retry still replays.
--   - private.gold_lines and public.award_gold, patched: an absent character may receive gold.
--     charge_gold uses gold_lines and may charge one; no screen offers it.
--   - Saved batches keep their lines for the stash. public.list_loot_batches gains with_stash (default
--     false): without it those batches are left out, since the released web cannot read them.
--   - public.shop_orders.pays_stash and sell_to_shop(..., to_stash default false). private.complete_order,
--     replaced, is the one place where a sale is paid, whether automatic, approved or a counter offer
--     accepted. public.revert_order, replaced, takes the gold back from where it went: 'Insufficient
--     gold' if it is no longer there, and nothing changes. public.list_shop_orders says pays_stash.
--   - private.stash_news: what the table hears of loot left in the stash, one row per Player and batch. The
--     kind it writes comes with part 4; until then private.news_put drops it without an error.
--   - public.merge_item_definitions, patched: private.stash_merge moves the lots of the merged item and
--     joins the identical ones. item_definition_impact and storeroom_removal_impact add stash_units.
--   - private.can_read_item_image and private.mcp_picture_visible, patched: the group sees the picture of an
--     item that is, or was, in the stash, since its moves still show it.
--
-- Actor matrix. As before for every function: distribute_loot, award_gold, revert_order, the batches, the
--   merge and the impacts are the DM's; sell_to_shop and list_shop_orders are for whoever may play the
--   character. A sale for the stash asks for more, as the stash does: a Player's character in play, or any not
--   archived for the DM ('Character unavailable'). anon has no execution. Private functions have no grants.
--
-- Locks. The campaign's first, as before; then the stash, before the purses.
--
-- How. Replaced functions start from their text before this file. Patched ones are changed in place from
-- pg_get_functiondef, each anchor counted once; a patch already there is skipped and a missing anchor raises.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists, and the patches run
-- in both.
-- Clients already open keep working: named calls resolve to the new signatures of sell_to_shop and
-- list_loot_batches.
-- Recovery, in both environments, before the one of parts 2 and 1. First a web that neither sells for the
-- stash nor hands out to it. Drop public.list_loot_batches(uuid, text, boolean) and
-- public.sell_to_shop(uuid, uuid, uuid, jsonb, text, uuid, boolean) before the former ones come back, or named
-- calls are ambiguous: list_loot_batches (two arguments) from 20261205120000_distribute_loot.sql, and
-- sell_to_shop (six arguments) and list_shop_orders from
-- 20261120120000_items_decimal_catalogue_proposals.sql. Then distribute_loot, gold_lines and award_gold from
-- 20270108120000_gold_journal.sql, and remove what the patches add to the others.
-- While any order has pays_stash, keep the column and revert_order and complete_order as they are here: the
-- former ones would take the gold of an undone sale from the seller's purse, and pay the seller one that waits.
-- Without such orders both come back from 20270108120000_gold_journal.sql.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.shop_orders add column if not exists pays_stash boolean not null default false;
alter table public.shop_orders drop constraint if exists shop_orders_pays_stash;
alter table public.shop_orders add constraint shop_orders_pays_stash check (not pays_stash or kind = 'sale');

/** Tells the table what the DM left in the stash: one row per Player, but not who is absent. The gold's
    move and the lots are read back from the journal of the request. */
create or replace function private.stash_news(target_campaign uuid, move_group uuid, gold_reason text) returns void
language plpgsql security definer set search_path = '' as $fn$
declare things jsonb; units integer; coins numeric; news jsonb; member record;
begin
  select count(*), jsonb_agg(x.j order by x.n) filter (where x.n <= 20) into units, things from (
    select row_number() over (order by d.name, m.id) n, jsonb_build_object('event_id', m.id, 'item_id', m.lot_id,
        'definition_id', d.id, 'name', left(d.name, 80), 'quantity', m.quantity) j
      from private.stash_moves m
        join private.stash_lots l on l.campaign_id = m.campaign_id and l.id = m.lot_id
        join public.item_definitions d on d.campaign_id = l.campaign_id and d.id = l.definition_id
     where m.campaign_id = target_campaign and m.group_id = move_group and m.kind = 'loot') x;
  select m.delta into coins from private.stash_moves m
    where m.campaign_id = target_campaign and m.group_id = move_group and m.kind = 'gold_loot';
  news := jsonb_strip_nulls(jsonb_build_object('items', things, 'more', nullif(greatest(units - 20, 0), 0),
    'gold', case when coins is not null then jsonb_build_object('delta', coins, 'reason', gold_reason) end));
  for member in select m.user_id from public.campaign_members m
      where m.campaign_id = target_campaign and m.active and m.role = 'player'
        and not private.player_benched(target_campaign, m.user_id)
      order by m.user_id loop
    perform private.news_put(target_campaign, member.user_id, null, 'stash_left', move_group, news);
  end loop;
end;
$fn$;

/** The lots of a merged item become the kept item's; identical ones join, and the emptied lot stays for its
    moves. */
create or replace function private.stash_merge(target_campaign uuid, source_definition uuid,
  target_definition uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
declare lot private.stash_lots; twin uuid; moved boolean := false;
begin
  for lot in select * from private.stash_lots l
      where l.campaign_id = target_campaign and l.definition_id = source_definition order by l.id for update loop
    twin := null;
    if lot.quantity > 0 then
      select l.id into twin from private.stash_lots l
        where l.campaign_id = target_campaign and l.definition_id = target_definition and l.source = lot.source
          and l.custom_name is not distinct from lot.custom_name
          and l.image_path is not distinct from lot.image_path and l.notes = lot.notes
          and l.quantity > 0 and l.quantity + lot.quantity <= 100000
        order by l.created_at, l.id limit 1 for update;
      moved := true;
    end if;
    update private.stash_lots l set definition_id = target_definition,
        quantity = case when twin is null then l.quantity else 0 end
      where l.id = lot.id;
    if twin is not null then
      update private.stash_lots l set quantity = l.quantity + lot.quantity where l.id = twin; end if;
  end loop;
  if moved then perform private.stash_bump(target_campaign); end if;
end;
$fn$;

/** Hands out items and gold to characters and to the stash, once. Replaces 20270108120000_gold_journal.sql. */
create or replace function public.distribute_loot(target_campaign uuid, allocations jsonb, batch_name text, request_id uuid, gold jsonb default null)
  returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  payload jsonb; prior jsonb; allocation record; definition public.item_definitions;
  saved_name text; batch_id uuid; receipt jsonb := '[]'::jsonb;
  recipe jsonb := '[]'::jsonb; grant_result jsonb; entry jsonb;
  gold_reason text; gold_lines jsonb; line record; result jsonb; stash_gold numeric; target_lot uuid;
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
      or (gold ? 'lines') = (gold ? 'stash')
      or exists (select 1 from jsonb_object_keys(gold) k where k not in ('lines', 'stash', 'reason'))
      or (gold ? 'stash' and jsonb_typeof(gold -> 'stash') is distinct from 'number')
      or coalesce(jsonb_typeof(gold -> 'reason'), 'null') not in ('null', 'string')) then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  if batch_name is not null then
    saved_name := private.check_text(batch_name, 80, false);
    if jsonb_array_length(allocations) = 0 then raise exception 'Invalid allocations' using errcode = '22023'; end if;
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
    else
      select jsonb_agg(jsonb_build_object('character_id', x.line_character, 'amount', x.line_amount))
        into gold_lines from private.gold_lines(target_campaign, gold -> 'lines') x;
    end if;
  end if;
  if exists (select 1 from private.stash_moves m
      where m.campaign_id = target_campaign and m.group_id = distribute_loot.request_id) then
    raise exception 'Request mismatch' using errcode = '22023'; end if;

  if saved_name is not null and (select count(*) from private.loot_batches where campaign_id = target_campaign)
      >= private.quota_limit('loot_batches_per_campaign') then
    raise exception 'Batch limit reached' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(allocations) a where jsonb_typeof(a) <> 'object'
    or a - array['character_id','stash','definition_id','quantity','revision'] <> '{}'::jsonb
    or (a ? 'character_id') = (a ? 'stash') or (a ? 'stash' and a -> 'stash' <> 'true'::jsonb)
    or jsonb_typeof(a->'quantity') is distinct from 'number' or jsonb_typeof(a->'revision') is distinct from 'number'
    or (a ? 'character_id' and jsonb_typeof(a->'character_id') <> 'string') or jsonb_typeof(a->'definition_id') is distinct from 'string') then
    raise exception 'Invalid allocation' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(allocations) as a(character_id uuid, definition_id uuid)
      group by a.character_id, a.definition_id having count(*) > 1) then
    raise exception 'Duplicate allocation' using errcode = '22023';
  end if;
  for allocation in select * from jsonb_to_recordset(allocations) as a(character_id uuid, definition_id uuid, quantity integer, revision bigint)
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
  if target_lot is not null then perform private.stash_bump(target_campaign); end if;
  if stash_gold is not null then
    perform private.stash_gold(target_campaign, stash_gold, 'gold_loot', distribute_loot.request_id, null,
      auth.uid(), true);
  end if;
  if gold_lines is not null then
    for line in select (x ->> 'character_id')::uuid character_id, (x ->> 'amount')::numeric amount
        from jsonb_array_elements(gold_lines) x order by 1 loop
      perform private.move_gold(target_campaign, line.character_id, line.amount, 'loot',
        jsonb_build_object('group_id', distribute_loot.request_id, 'reason', gold_reason));
    end loop;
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
      || case when stash_gold is not null then jsonb_build_object('stash', stash_gold) else '{}'::jsonb end);
  end if;
  if target_lot is not null or stash_gold is not null then
    perform private.stash_news(target_campaign, distribute_loot.request_id, gold_reason); end if;
  return private.inventory_finish(request_id, payload, result);
end;
$fn$;

/** Saved batches by name. Without with_stash, those with a line for the stash are left out. */
drop function if exists public.list_loot_batches(uuid, text);
create or replace function public.list_loot_batches(target_campaign uuid, after_name text default null, with_stash boolean default false)
  returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if length(after_name) > 80 then raise exception 'Invalid cursor' using errcode = '22023'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(b) order by b.name), '[]'::jsonb) from (
    select id, name, allocations from private.loot_batches
    where campaign_id = target_campaign and (after_name is null or name > after_name)
      and (coalesce(with_stash, false) or not allocations @> '[{"stash": true}]'::jsonb)
    order by name limit 20
  ) b);
end;
$fn$;

/** Moves the things and the gold of an order. Replaces 20270108120000_gold_journal.sql: a sale may pay the
    stash. */
create or replace function private.complete_order(target_order uuid)
  returns void
language plpgsql security definer set search_path = '' as $fn$
declare o public.shop_orders; ln record; l public.shop_listings; price numeric; sum_total numeric := 0; taken integer;
begin
  select * into o from public.shop_orders where id = target_order for update;
  if o.status not in ('pending', 'countered') then raise exception 'Invalid state' using errcode = 'P0001'; end if;
  for ln in select * from public.shop_order_lines where order_id = o.id order by definition_id loop
    price := coalesce(ln.countered_price, ln.offered_price, ln.unit_price);
    if o.kind = 'purchase' then
      select * into l from public.shop_listings where id = ln.listing_id for update;
      if l.id is null or l.archived then raise exception 'Unavailable listing' using errcode = 'P0001'; end if;
      if l.stock is not null then
        if l.stock < ln.quantity then raise exception 'Out of stock' using errcode = 'P0001'; end if;
        update public.shop_listings set stock = stock - ln.quantity, revision = revision + 1 where id = l.id;
      end if;
      perform private.shop_add_units(o.campaign_id, o.character_id, ln.definition_id, ln.quantity, 'purchase');
    else
      taken := private.shop_take_units(o.campaign_id, o.character_id, ln.definition_id, ln.quantity, false, 'sale');
      if taken < ln.quantity then raise exception 'Insufficient items' using errcode = 'P0001'; end if;
      update public.shop_listings set stock = least(9999, stock + ln.quantity), revision = revision + 1
        where shop_id = o.shop_id and definition_id = ln.definition_id and not archived and stock is not null;
    end if;
    update public.shop_order_lines set final_price = price where id = ln.id;
    sum_total := sum_total + price * ln.quantity;
  end loop;
  if o.pays_stash then
    -- Whoever approves it, the move is the seller's: their character, their account.
    perform private.stash_gold(o.campaign_id, sum_total, 'sold', o.id, o.character_id, o.actor_id, false,
      jsonb_build_object('order_id', o.id));
  else
    perform private.move_gold(o.campaign_id, o.character_id,
      case when o.kind = 'purchase' then -sum_total else sum_total end, o.kind,
      jsonb_build_object('order_id', o.id));
  end if;
  update public.shop_orders set status = 'completed', total = sum_total, closed_at = now(),
    closed_by = auth.uid(), updated_at = now() where id = o.id;
end;
$fn$;

/** Undoes a completed order. Replaces 20270108120000_gold_journal.sql: gold paid to the stash comes back from
    the stash. */
create or replace function public.revert_order(target_campaign uuid, target_order uuid, note text, request_id uuid)
  returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('revert', target_campaign, target_order, note);
  prior jsonb; o public.shop_orders; ln record; taken integer; refund numeric := 0;
begin
  perform private.shop_lock(target_campaign, true, null);
  prior := private.shop_claim(request_id, payload);
  if prior is not null then return prior; end if;
  select * into o from public.shop_orders where id = target_order and campaign_id = target_campaign for update;
  if o.id is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  if o.status <> 'completed' then raise exception 'Invalid state' using errcode = 'P0001'; end if;
  for ln in select * from public.shop_order_lines where order_id = o.id order by definition_id loop
    if o.kind = 'purchase' then
      taken := private.shop_take_units(o.campaign_id, o.character_id, ln.definition_id,
        ln.quantity - ln.reverted_quantity, true, 'revert');
      if taken > 0 then
        update public.shop_listings set stock = least(9999, stock + taken), revision = revision + 1
          where id = ln.listing_id and not archived and stock is not null;
      end if;
    else
      taken := ln.quantity;
      perform private.shop_add_units(o.campaign_id, o.character_id, ln.definition_id, taken, 'revert');
      update public.shop_listings set stock = greatest(0, stock - taken), revision = revision + 1
        where shop_id = o.shop_id and definition_id = ln.definition_id and not archived and stock is not null;
    end if;
    update public.shop_order_lines set reverted_quantity = reverted_quantity + taken where id = ln.id;
    refund := refund + taken * ln.final_price;
  end loop;
  if o.pays_stash then
    perform private.stash_gold(o.campaign_id, -refund, 'sold_back', revert_order.request_id, o.character_id,
      auth.uid(), true, jsonb_build_object('order_id', o.id));
  else
    perform private.move_gold(o.campaign_id, o.character_id, case when o.kind = 'purchase' then refund else -refund end,
      'revert', jsonb_build_object('order_id', o.id));
  end if;
  update public.shop_orders set status = 'reverted', refunded = refund, updated_at = now(),
    closed_by = auth.uid(), dm_note = case when coalesce(trim(note), '') = '' then dm_note
      else private.check_text(note, 500, true) end
    where id = o.id;
  return private.inventory_finish(request_id, payload, private.order_result(o.id));
end;
$fn$;

/** Sells to a shop. With to_stash the gold is for the stash, also when the DM approves it later. */
drop function if exists public.sell_to_shop(uuid, uuid, uuid, jsonb, text, uuid);
create or replace function public.sell_to_shop(target_campaign uuid, target_shop uuid, target_character uuid, order_lines jsonb, note text, request_id uuid, to_stash boolean default false)
  returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('sell', target_campaign, target_shop, target_character, order_lines, note);
  prior jsonb; shop public.shops; line jsonb; qty integer; offered numeric; target_definition uuid;
  new_order uuid;
begin
  perform private.shop_lock(target_campaign, false, target_character);
  to_stash := coalesce(to_stash, false);
  if to_stash then payload := payload || jsonb_build_array('to_stash'); end if;
  prior := private.shop_claim(request_id, payload);
  if prior is not null then return prior; end if;
  if to_stash then perform private.stash_character(target_campaign, target_character); end if;
  select * into shop from public.shops where id = target_shop and campaign_id = target_campaign;
  if shop.id is null or not private.shop_visible(shop.id, target_character) then
    raise exception 'Unavailable shop' using errcode = '42501'; end if;
  if not shop.is_open then raise exception 'Shop closed' using errcode = 'P0001'; end if;
  if shop.resale_percent = 0 then raise exception 'Shop does not buy' using errcode = 'P0001'; end if;
  if order_lines is null or jsonb_typeof(order_lines) <> 'array'
    or jsonb_array_length(order_lines) not between 1 and 50 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  insert into public.shop_orders(campaign_id, shop_id, character_id, actor_id, kind, status, player_note,
      pays_stash)
    values (target_campaign, shop.id, target_character, auth.uid(), 'sale', 'pending',
      private.check_text(note, 500, true), to_stash)
    returning id into new_order;
  for line in select * from jsonb_array_elements(order_lines) loop
    qty := (line->>'quantity')::integer;
    offered := private.money_value(case when line->>'offered_price' = '' then null else line->'offered_price' end,
      100000000);
    target_definition := (line->>'definition_id')::uuid;
    if qty is null or qty not between 1 and 999 then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    if coalesce((select sum(quantity) from public.inventory_items where campaign_id = target_campaign
        and character_id = target_character and definition_id = target_definition
        and source in ('dm', 'shop') and equipped_slot is null), 0) < qty then
      raise exception 'Insufficient items' using errcode = 'P0001'; end if;
    insert into public.shop_order_lines(campaign_id, order_id, definition_id, quantity, unit_price, offered_price)
      values (target_campaign, new_order, target_definition, qty, private.resale_price(shop.id, target_definition),
        case when shop.mode = 'approval' then offered end);
  end loop;
  update public.shop_orders set total = private.order_total(new_order) where id = new_order;
  if shop.mode = 'auto' then perform private.complete_order(new_order); end if;
  return private.inventory_finish(request_id, payload, private.order_result(new_order));
end;
$fn$;

create or replace function public.list_shop_orders(target_campaign uuid, target_character uuid)
  returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if target_character is null then
    if not private.is_campaign_dm(target_campaign) then raise exception 'Forbidden' using errcode = '42501'; end if;
  elsif not private.can_play_character(target_campaign, target_character) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(x.o order by x.created_at desc) from (
    select o.created_at, jsonb_build_object('id', o.id, 'kind', o.kind, 'status', o.status,
      'total', o.total, 'refunded', o.refunded, 'pays_stash', o.pays_stash, 'player_note', o.player_note, 'dm_note', o.dm_note,
      'created_at', o.created_at, 'updated_at', o.updated_at, 'closed_at', o.closed_at,
      'shop', jsonb_build_object('id', s.id, 'name', s.name, 'mode', s.mode, 'kind', s.kind),
      'character', jsonb_build_object('id', c.id, 'name', c.name),
      'lines', (select jsonb_agg(jsonb_build_object('id', ln.id, 'definition_id', ln.definition_id,
          'item_name', d.name, 'translations', d.translations, 'icon', d.icon, 'quantity', ln.quantity,
          'unit_price', ln.unit_price, 'offered_price', ln.offered_price, 'countered_price', ln.countered_price,
          'final_price', ln.final_price, 'reverted_quantity', ln.reverted_quantity) order by d.name)
        from public.shop_order_lines ln join public.item_definitions d on d.id = ln.definition_id
        where ln.order_id = o.id)) o
    from public.shop_orders o join public.shops s on s.id = o.shop_id
      join public.characters c on c.id = o.character_id
    where o.campaign_id = target_campaign
      and (target_character is null or o.character_id = target_character)
    order by o.created_at desc limit 200) x), '[]'::jsonb);
end;
$fn$;

revoke all on function private.stash_news(uuid, uuid, text), private.stash_merge(uuid, uuid, uuid),
  private.complete_order(uuid) from public, anon, authenticated;
revoke all on function public.distribute_loot(uuid, jsonb, text, uuid, jsonb),
  public.list_loot_batches(uuid, text, boolean), public.revert_order(uuid, uuid, text, uuid),
  public.sell_to_shop(uuid, uuid, uuid, jsonb, text, uuid, boolean), public.list_shop_orders(uuid, uuid)
  from public, anon;
grant execute on function public.distribute_loot(uuid, jsonb, text, uuid, jsonb),
  public.list_loot_batches(uuid, text, boolean), public.revert_order(uuid, uuid, text, uuid),
  public.sell_to_shop(uuid, uuid, uuid, jsonb, text, uuid, boolean), public.list_shop_orders(uuid, uuid)
  to authenticated;
$ddl$;
begin
  if to_regclass('private.stash_moves') is null or to_regprocedure('private.stash_character(uuid,uuid)') is null then
    raise exception 'Apply 20270302120000_stash.sql and 20270302125000_stash_rpcs.sql first'; end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.stash_moves') is null
        or to_regprocedure('pre_private.stash_character(uuid,uuid)') is null
        or to_regclass('pre_private.loot_batches') is null
        or to_regclass('pre.shop_orders') is null
        or to_regprocedure('pre_private.gold_lines(uuid,jsonb)') is null
        or to_regprocedure('pre_private.player_benched(uuid,uuid)') is null
        or to_regprocedure('pre_private.news_put(uuid,uuid,uuid,text,uuid,jsonb)') is null then
      raise exception 'Incomplete PRE prerequisites for loot and sales of the stash';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

do $patches$
declare env text; helper text; patch record; fn regprocedure; def text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    for patch in select * from (values
      (helper || '.gold_lines(uuid,jsonb)', '(c.is_active or c.absent)',
        'and c.id = this_id and c.is_active and c.archived_at is null',
        'and c.id = this_id and (c.is_active or c.absent) and c.archived_at is null'),
      (env || '.award_gold(uuid,jsonb,uuid)', '(c.is_active or c.absent)',
        'and c.is_active and c.archived_at is null) <> n',
        'and (c.is_active or c.absent) and c.archived_at is null) <> n'),
      (env || '.merge_item_definitions(uuid,uuid,uuid,bigint,bigint,uuid)', '.stash_merge(',
        'update ' || env || '.item_definitions set archived = true, revision = revision + 1',
        'perform ' || helper || '.stash_merge(target_campaign, source_definition, target_definition);' || chr(10)
          || '  update ' || env || '.item_definitions set archived = true, revision = revision + 1'),
      (env || '.item_definition_impact(uuid,uuid)', '''stash_units''',
        '''open_orders'', (select count(distinct o.id)',
        '''stash_units'', (select coalesce(sum(l.quantity), 0) from ' || helper || '.stash_lots l' || chr(10)
          || '      where l.campaign_id = target_campaign and l.definition_id = target_definition),' || chr(10)
          || '    ''open_orders'', (select count(distinct o.id)'),
      (env || '.storeroom_removal_impact(uuid,uuid[])', '''stash_units''',
        '''open_orders'', (select count(distinct o.id)',
        '''stash_units'', (select coalesce(sum(l.quantity), 0) from ' || helper || '.stash_lots l' || chr(10)
          || '         where l.campaign_id = target_campaign and l.definition_id = d.id),' || chr(10)
          || '      ''open_orders'', (select count(distinct o.id)'),
      (helper || '.can_read_item_image(uuid,uuid,text)', '.stash_lots',
        'or d.created_by = auth.uid()',
        'or d.created_by = auth.uid()' || chr(10)
          || '          -- RYT-265: also what already left the stash, since its moves show it.' || chr(10)
          || '          or exists (select 1 from ' || helper || '.stash_lots l' || chr(10)
          || '            where l.campaign_id = target_campaign and l.definition_id = d.id)'),
      (helper || '.mcp_picture_visible(text,uuid,text)', '.stash_lots',
        'and i.definition_id = d.id and i.quantity > 0)',
        'and i.definition_id = d.id and i.quantity > 0)' || chr(10)
          || '          or exists (select 1 from ' || helper || '.stash_lots s' || chr(10)
          || '            where s.campaign_id = target_campaign and s.definition_id = d.id)')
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
