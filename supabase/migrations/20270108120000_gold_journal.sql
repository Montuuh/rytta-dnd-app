-- RYT-211: the gold journal, awards, charges and reward promises (docs/economy-design.md
-- sections 9, 10 and 11; ADR 064).
--
-- What.
--   - public.gold_movements: one row per change of a character's gold, written in the same
--     transaction as the change: delta, balance after, the resource revision it produced, kind
--     (purchase, sale, revert, trade, manual, award, charge, loot, undo, opening, unattributed),
--     an optional reason, the batch it belongs to (group_id), the batch it reverses, references to
--     an order, trade, quest, encounter or promise, the actor and the time. "reconstructed" rows
--     were rebuilt from history by this migration.
--   - private.move_gold(campaign, character, delta, kind, ref) writes the change and its row; the
--     old three-argument form remains as a wrapper that records 'unattributed'. complete_order,
--     revert_order and trade_complete now pass their kind and order or trade.
--   - public.set_character_resources gains gold_reason (text, optional, at most 200); a gold change
--     records a 'manual' row. Its idempotency payload is unchanged when no reason is sent.
--   - A deferred constraint trigger on character_resources refuses, at commit, any gold change
--     without its journal row (same character, revision and balance).
--   - History: every past character_resources update that changed gold becomes a reconstructed
--     row (attributed to an order closed, an order reverted or a trade completed at the same
--     instant, else 'manual' without a reason), with an 'opening' row for the gold held before the
--     first recorded change, or for the current gold of a character without such history. Rerunning
--     adds nothing; the migration stops if the last balance of a character differs from its gold.
--   - public.award_gold (even split floored to the cent, remainder cents to the first characters by
--     name and id, or an amount each), public.charge_gold (any purse going negative refuses the
--     whole charge) and public.undo_gold (compensating 'undo' rows for an award, charge or loot
--     batch; once) for the DM, and public.list_gold_movements to read the journal by page.
--     Undoing a loot batch reverses its gold only, never its items, and skips characters deleted
--     since (their rows went with them); an archived character's purse is still reversed.
--   - public.distribute_loot gains gold jsonb ({lines:[{character_id, amount}], reason?}); its gold
--     is a 'loot' batch whose group is the request id, and a gold-only distribution is allowed.
--   - public.reward_promises (gold and/or items promised, by whom, for a quest or an encounter;
--     open, paid or void) with save_reward_promise, set_reward_promise_status and
--     list_reward_promises. An award naming an open promise marks it paid; undoing that award
--     reopens it. Every non-empty session pending_reward becomes an open promise once (its id is
--     md5('pending_reward:' || campaign)); the column and the argument of save_session_continuity
--     stay. get_session_continuity adds the open promises.
--   - get_economy_snapshot (still version 1) reads flows from the journal and adds journal,
--     promises, river and reward_moments_since_level.
--
-- Actor matrix.
--   anon: no table access, no function execution.
--   outsider, inactive member, Player, DM of another campaign: no table access; every new RPC
--     raises Forbidden (42501). Players never read the journal or the promises (the quest
--     projection for Players does not include them).
--   active DM of the campaign, and a super admin with open admin access (private.is_campaign_dm):
--     every RPC above for that campaign; a character, quest, encounter, promise or batch of
--     another campaign is '… unavailable' (42501) or 'Invalid request' (22023).
--
-- Writes take the campaign lock and check the DM after it, need a request id and replay through
-- private.campaign_requests (distribute_loot keeps its request table); another payload or account
-- with the same id is Request mismatch (22023). Amounts go through private.money_value (at most
-- 100000000 gp per line); Insufficient gold (P0001) and Gold limit (P0001) come from move_gold.
--
-- Data. Two new tables with no client grants, RLS on and no policies. No sequences, identity
-- columns, views, generated columns or custom types (PRE ETL). Account deletion clears the
-- account from gold_movements.actor_id and reward_promises.created_by in production and PRE;
-- export_my_data adds the movements the account made (without balances, which may be another
-- character's purse) and the promises it wrote.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists; a PRE
-- missing a helper these functions call stops the migration instead of being skipped silently.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table if not exists public.reward_promises (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  quest_id uuid,
  encounter_id uuid,
  gold numeric(12,2) check (gold is null or gold between 0.01 and 100000000),
  items_note text not null default '' check (char_length(items_note) <= 2000),
  promised_by text not null default '' check (char_length(promised_by) <= 80),
  status text not null default 'open' check (status in ('open', 'paid', 'void')),
  paid_group uuid,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (campaign_id, id),
  check (gold is not null or items_note <> ''),
  foreign key (campaign_id, quest_id) references public.quests(campaign_id, id) on delete cascade,
  foreign key (campaign_id, encounter_id) references public.encounters(campaign_id, id)
    on delete set null (encounter_id)
);
create index if not exists reward_promises_campaign on public.reward_promises (campaign_id, status, created_at);
create index if not exists reward_promises_quest on public.reward_promises (campaign_id, quest_id);
create index if not exists reward_promises_encounter on public.reward_promises (campaign_id, encounter_id);
create index if not exists reward_promises_created_by on public.reward_promises (created_by);
alter table public.reward_promises enable row level security;
revoke all on public.reward_promises from public, anon, authenticated;
comment on table public.reward_promises is
  'RYT-211 rewards promised to the party (DM only). No client grants: save_reward_promise, set_reward_promise_status and list_reward_promises only.';

create table if not exists public.gold_movements (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid not null,
  delta numeric(12,2) not null check (delta <> 0),
  balance_after numeric(12,2) not null check (balance_after >= 0),
  resource_revision bigint not null,
  kind text not null check (kind in ('purchase', 'sale', 'revert', 'trade', 'manual', 'award', 'charge',
    'loot', 'undo', 'opening', 'unattributed')),
  reason text check (reason is null or char_length(reason) between 1 and 200),
  group_id uuid,
  reverses_group uuid,
  order_id uuid,
  trade_id uuid,
  quest_id uuid,
  encounter_id uuid,
  promise_id uuid,
  reconstructed boolean not null default false,
  source_event_id uuid unique,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (character_id, resource_revision),
  -- One compensating row per character of a reversed batch.
  unique (campaign_id, reverses_group, character_id),
  foreign key (campaign_id, character_id) references public.characters(campaign_id, id) on delete cascade,
  foreign key (campaign_id, order_id) references public.shop_orders(campaign_id, id) on delete set null (order_id),
  foreign key (campaign_id, trade_id) references public.trades(campaign_id, id) on delete set null (trade_id),
  foreign key (campaign_id, quest_id) references public.quests(campaign_id, id) on delete set null (quest_id),
  foreign key (campaign_id, encounter_id) references public.encounters(campaign_id, id)
    on delete set null (encounter_id),
  foreign key (campaign_id, promise_id) references public.reward_promises(campaign_id, id)
    on delete set null (promise_id)
);
create index if not exists gold_movements_campaign on public.gold_movements (campaign_id, created_at);
create index if not exists gold_movements_character on public.gold_movements (campaign_id, character_id, created_at);
create index if not exists gold_movements_group on public.gold_movements (campaign_id, group_id);
-- Request ids are checked against batches of any campaign.
create index if not exists gold_movements_group_id on public.gold_movements (group_id);
create index if not exists gold_movements_order on public.gold_movements (campaign_id, order_id);
create index if not exists gold_movements_trade on public.gold_movements (campaign_id, trade_id);
create index if not exists gold_movements_quest on public.gold_movements (campaign_id, quest_id);
create index if not exists gold_movements_encounter on public.gold_movements (campaign_id, encounter_id);
create index if not exists gold_movements_promise on public.gold_movements (campaign_id, promise_id);
create index if not exists gold_movements_actor on public.gold_movements (actor_id);
alter table public.gold_movements enable row level security;
revoke all on public.gold_movements from public, anon, authenticated;
comment on table public.gold_movements is
  'RYT-211 gold journal (DM only): one row per gold change, written with it. No client grants: list_gold_movements and get_economy_snapshot only.';

/** Changes a purse by delta and journals it. Kinds and references: see the migration header. */
create or replace function private.move_gold(target_campaign uuid, target_character uuid, delta numeric,
  movement_kind text, ref jsonb) returns numeric
language plpgsql security definer set search_path = '' as $fn$
declare balance numeric; new_revision bigint;
begin
  if movement_kind is null or movement_kind not in ('purchase', 'sale', 'revert', 'trade', 'manual', 'award',
      'charge', 'loot', 'undo', 'unattributed') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  select gold into balance from public.character_resources
    where campaign_id = target_campaign and character_id = target_character for update;
  if balance is null then raise exception 'Character unavailable' using errcode = '42501'; end if;
  if balance + delta < 0 then raise exception 'Insufficient gold' using errcode = 'P0001'; end if;
  if balance + delta > 9999999999.99 then raise exception 'Gold limit' using errcode = 'P0001'; end if;
  if delta <> 0 then
    update public.character_resources set gold = gold + delta, revision = revision + 1
      where campaign_id = target_campaign and character_id = target_character
      returning revision into new_revision;
    insert into public.gold_movements (campaign_id, character_id, delta, balance_after, resource_revision,
        kind, reason, group_id, reverses_group, order_id, trade_id, quest_id, encounter_id, promise_id, actor_id)
      values (target_campaign, target_character, delta, balance + delta, new_revision, movement_kind,
        nullif(ref ->> 'reason', ''), (ref ->> 'group_id')::uuid, (ref ->> 'reverses_group')::uuid,
        (ref ->> 'order_id')::uuid, (ref ->> 'trade_id')::uuid, (ref ->> 'quest_id')::uuid,
        (ref ->> 'encounter_id')::uuid, (ref ->> 'promise_id')::uuid, auth.uid());
  end if;
  return balance + delta;
end;
$fn$;

/** Kept for callers that do not name a kind: the movement is journaled as 'unattributed'. */
create or replace function private.move_gold(target_campaign uuid, target_character uuid, delta numeric)
returns numeric
language plpgsql security definer set search_path = '' as $fn$
begin
  return private.move_gold(target_campaign, target_character, delta, 'unattributed', null);
end;
$fn$;

/** At commit: a gold change needs a new revision and its journal row (same character, revision, balance). */
create or replace function private.gold_journal_guard() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if new.revision <= old.revision or not exists (select 1 from public.gold_movements g
      where g.character_id = new.character_id and g.resource_revision = new.revision
        and g.balance_after = new.gold) then
    raise exception 'Gold change without journal' using errcode = 'P0001';
  end if;
  return null;
end;
$fn$;
drop trigger if exists gold_journal_guard on public.character_resources;
create constraint trigger gold_journal_guard after update on public.character_resources
  deferrable initially deferred for each row
  when (old.gold is distinct from new.gold)
  execute function private.gold_journal_guard();

-- Shop and trade internals, unchanged except the kind and reference passed to move_gold.
create or replace function private.complete_order(target_order uuid) returns void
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
  perform private.move_gold(o.campaign_id, o.character_id,
    case when o.kind = 'purchase' then -sum_total else sum_total end, o.kind,
    jsonb_build_object('order_id', o.id));
  update public.shop_orders set status = 'completed', total = sum_total, closed_at = now(),
    closed_by = auth.uid(), updated_at = now() where id = o.id;
end;
$fn$;

create or replace function public.revert_order(target_campaign uuid, target_order uuid, note text, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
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
  perform private.move_gold(o.campaign_id, o.character_id, case when o.kind = 'purchase' then refund else -refund end,
    'revert', jsonb_build_object('order_id', o.id));
  update public.shop_orders set status = 'reverted', refunded = refund, updated_at = now(),
    closed_by = auth.uid(), dm_note = case when coalesce(trim(note), '') = '' then dm_note
      else private.check_text(note, 500, true) end
    where id = o.id;
  return private.inventory_finish(request_id, payload, private.order_result(o.id));
end;
$fn$;

create or replace function private.trade_complete(target_trade uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare t public.trades; o record; giver uuid; receiver uuid; stack public.inventory_items;
  target public.inventory_items; before jsonb; definition public.item_definitions;
  gave_initiator jsonb := '[]'::jsonb; gave_partner jsonb := '[]'::jsonb; result_summary jsonb;
  initiator_name text; partner_name text;
begin
  select * into t from public.trades where id = target_trade for update;
  select c.name into initiator_name from public.characters c
    where c.id = t.initiator_character and c.user_id is not null;
  select c.name into partner_name from public.characters c
    where c.id = t.partner_character and c.user_id is not null;
  if initiator_name is null or partner_name is null then
    raise exception 'Character unavailable' using errcode = '42501'; end if;
  perform 1 from public.character_resources r
    where r.campaign_id = t.campaign_id and r.character_id in (t.initiator_character, t.partner_character)
    order by r.character_id for update;
  if coalesce((select r.gold from public.character_resources r
        where r.character_id = t.initiator_character), 0) < t.initiator_gold
      or coalesce((select r.gold from public.character_resources r
        where r.character_id = t.partner_character), 0) < t.partner_gold then
    raise exception 'Insufficient gold' using errcode = 'P0001'; end if;
  for o in select * from public.trade_offer_items where trade_id = t.id order by side, item_id loop
    giver := case when o.side = 'initiator' then t.initiator_character else t.partner_character end;
    receiver := case when o.side = 'initiator' then t.partner_character else t.initiator_character end;
    select * into stack from public.inventory_items
      where campaign_id = t.campaign_id and id = o.item_id and character_id = giver for update;
    if stack.id is null or stack.quantity < o.quantity then
      raise exception 'Insufficient quantity' using errcode = 'P0001'; end if;
    if stack.equipped_slot is not null then raise exception 'Item equipped' using errcode = 'P0001'; end if;
    select * into definition from public.item_definitions
      where campaign_id = t.campaign_id and id = stack.definition_id;
    before := private.item_snapshot(stack);
    update public.inventory_items set quantity = quantity - o.quantity, revision = revision + 1
      where id = stack.id returning * into stack;
    insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
      before_value, after_value, request_id)
      values (t.campaign_id, giver, stack.id, auth.uid(), 'trade_out', -o.quantity, before,
        private.item_snapshot(stack) || jsonb_build_object('trade_id', t.id, 'counterpart', receiver),
        gen_random_uuid());
    -- The receiver's loose stack of the same definition and source absorbs the units.
    select * into target from public.inventory_items
      where campaign_id = t.campaign_id and character_id = receiver and definition_id = stack.definition_id
        and source = stack.source and equipped_slot is null
      order by created_at, id limit 1 for update;
    if target.id is null then
      insert into public.inventory_items(campaign_id, character_id, definition_id, quantity, source, notes)
        values (t.campaign_id, receiver, stack.definition_id, o.quantity, stack.source, stack.notes)
        returning * into target;
      before := jsonb_build_object('quantity', 0, 'equipped_slot', null, 'revision', -1,
        'definition_id', stack.definition_id);
    else
      before := private.item_snapshot(target);
      update public.inventory_items set quantity = quantity + o.quantity, revision = revision + 1
        where id = target.id returning * into target;
    end if;
    insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
      before_value, after_value, request_id)
      values (t.campaign_id, receiver, target.id, auth.uid(), 'trade_in', o.quantity, before,
        private.item_snapshot(target) || jsonb_build_object('trade_id', t.id, 'counterpart', giver),
        gen_random_uuid());
    if o.side = 'initiator' then
      gave_initiator := gave_initiator || jsonb_build_object('name', definition.name, 'icon', definition.icon,
        'rarity', definition.rarity, 'quantity', o.quantity);
    else
      gave_partner := gave_partner || jsonb_build_object('name', definition.name, 'icon', definition.icon,
        'rarity', definition.rarity, 'quantity', o.quantity);
    end if;
  end loop;
  -- Net gold per character; the balances were checked against each side's full offer above.
  perform private.move_gold(t.campaign_id, t.initiator_character, t.partner_gold - t.initiator_gold, 'trade',
    jsonb_build_object('trade_id', t.id));
  perform private.move_gold(t.campaign_id, t.partner_character, t.initiator_gold - t.partner_gold, 'trade',
    jsonb_build_object('trade_id', t.id));
  result_summary := jsonb_build_object(
    'initiator', jsonb_build_object('name', initiator_name, 'gold', t.initiator_gold, 'items', gave_initiator),
    'partner', jsonb_build_object('name', partner_name, 'gold', t.partner_gold, 'items', gave_partner));
  insert into public.character_events(campaign_id, character_id, actor_id, kind, before_value, after_value)
    values (t.campaign_id, t.initiator_character, auth.uid(), 'trade_completed', null,
        jsonb_build_object('trade_id', t.id, 'partner', partner_name, 'gave', result_summary -> 'initiator',
          'received', result_summary -> 'partner')),
      (t.campaign_id, t.partner_character, auth.uid(), 'trade_completed', null,
        jsonb_build_object('trade_id', t.id, 'partner', initiator_name, 'gave', result_summary -> 'partner',
          'received', result_summary -> 'initiator'));
  update public.trades set status = 'completed', summary = result_summary, completed_at = now(),
      revision = revision + 1, updated_at = now()
    where id = t.id;
  return result_summary;
end;
$fn$;

drop function if exists public.set_character_resources(uuid, uuid, bigint, numeric, integer, integer, integer, uuid);
create or replace function public.set_character_resources(target_campaign uuid, target_character uuid,
  expected_revision bigint, new_gold numeric, new_water integer, new_rations integer, new_exhaustion integer,
  request_id uuid, gold_reason text default null)
returns bigint language plpgsql security definer set search_path = '' as $fn$
declare current public.character_resources; reason_text text; prior private.resource_requests;
  payload jsonb := jsonb_build_array(target_campaign, target_character, expected_revision, new_gold, new_water,
    new_rations, new_exhaustion);
begin
  perform 1 from public.campaigns where id = target_campaign for update;
  if not private.is_campaign_dm(target_campaign) then raise exception 'Forbidden' using errcode = '42501'; end if;
  if request_id is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  reason_text := nullif(private.check_text(gold_reason, 200, true), '');
  -- Without a reason the payload is the one of the previous signature, so retries still replay.
  if reason_text is not null then payload := payload || jsonb_build_array(reason_text); end if;
  select * into prior from private.resource_requests r where r.request_id = set_character_resources.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> auth.uid() or prior.payload <> payload then raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result_revision;
  end if;
  if new_gold is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  perform private.money_arg(new_gold, 9999999999.99);
  select * into current from public.character_resources
    where campaign_id = target_campaign and character_id = target_character for update;
  if not found then raise exception 'Character unavailable' using errcode = '42501'; end if;
  if current.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  update public.character_resources set gold = new_gold, water_units = new_water,
    rations = new_rations, exhaustion = new_exhaustion, revision = revision + 1
    where campaign_id = target_campaign and character_id = target_character;
  if new_gold <> current.gold then
    insert into public.gold_movements (campaign_id, character_id, delta, balance_after, resource_revision, kind,
        reason, actor_id)
      values (target_campaign, target_character, new_gold - current.gold, new_gold, current.revision + 1, 'manual',
        reason_text, auth.uid());
  end if;
  insert into private.resource_requests values (request_id, auth.uid(), target_character, payload, current.revision + 1);
  return current.revision + 1;
end;
$fn$;

/**
 * Validated gold lines [{character_id, amount}] (1..100, distinct, amount > 0 up to 100000000) of
 * active, unarchived characters of the campaign.
 */
create or replace function private.gold_lines(target_campaign uuid, lines jsonb)
returns table(line_character uuid, line_name text, line_amount numeric)
language plpgsql stable security definer set search_path = '' as $fn$
declare entry jsonb; seen uuid[] := '{}'; this_id uuid; this_amount numeric; this_name text;
begin
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) not between 1 and 100 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  for entry in select value from jsonb_array_elements(lines) loop
    if jsonb_typeof(entry) is distinct from 'object'
        or exists (select 1 from jsonb_object_keys(entry) k where k not in ('character_id', 'amount'))
        or jsonb_typeof(entry -> 'character_id') is distinct from 'string'
        or entry ->> 'character_id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or jsonb_typeof(entry -> 'amount') is distinct from 'number' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    this_id := (entry ->> 'character_id')::uuid;
    if this_id = any(seen) then raise exception 'Invalid request' using errcode = '22023'; end if;
    seen := seen || this_id;
    this_amount := private.money_value(entry -> 'amount', 100000000);
    if this_amount <= 0 then raise exception 'Invalid request' using errcode = '22023'; end if;
    select c.name into this_name from public.characters c
     where c.campaign_id = target_campaign and c.id = this_id and c.is_active and c.archived_at is null;
    if not found then raise exception 'Character unavailable' using errcode = '42501'; end if;
    line_character := this_id; line_name := this_name; line_amount := this_amount;
    return next;
  end loop;
end;
$fn$;

create or replace function private.gold_group_json(target_campaign uuid, target_group uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'character_id', g.character_id,
      'delta', g.delta, 'balance_after', g.balance_after) order by c.name, c.id)
    from public.gold_movements g join public.characters c on c.id = g.character_id
    where g.campaign_id = target_campaign and g.group_id = target_group), '[]'::jsonb);
end;
$fn$;

create or replace function private.reward_promise_json(target_promise uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('id', p.id, 'quest_id', p.quest_id, 'quest_title', q.title,
      'quest_status', q.status, 'encounter_id', p.encounter_id, 'gold', p.gold, 'items_note', p.items_note,
      'promised_by', p.promised_by, 'status', p.status, 'paid_group', p.paid_group, 'revision', p.revision,
      'created_at', p.created_at, 'updated_at', p.updated_at, 'settled_at', p.settled_at)
    from public.reward_promises p
    left join public.quests q on q.campaign_id = p.campaign_id and q.id = p.quest_id
    where p.id = target_promise);
end;
$fn$;

/** Optional quest, encounter and promise of a payload, checked against the campaign. */
create or replace function private.gold_refs(target_campaign uuid, payload jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare key text; result jsonb := '{}'::jsonb;
begin
  foreach key in array array['quest_id', 'encounter_id', 'promise_id'] loop
    if coalesce(jsonb_typeof(payload -> key), 'null') = 'null' then continue; end if;
    if jsonb_typeof(payload -> key) <> 'string'
        or payload ->> key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    result := result || jsonb_build_object(key, payload ->> key);
  end loop;
  if result ? 'quest_id' and not exists (select 1 from public.quests q
      where q.campaign_id = target_campaign and q.id = (result ->> 'quest_id')::uuid) then
    raise exception 'Quest unavailable' using errcode = '42501'; end if;
  if result ? 'encounter_id' and not exists (select 1 from public.encounters e
      where e.campaign_id = target_campaign and e.id = (result ->> 'encounter_id')::uuid) then
    raise exception 'Encounter unavailable' using errcode = '42501'; end if;
  if result ? 'promise_id' and not exists (select 1 from public.reward_promises p
      where p.campaign_id = target_campaign and p.id = (result ->> 'promise_id')::uuid) then
    raise exception 'Promise unavailable' using errcode = '42501'; end if;
  return result;
end;
$fn$;

/**
 * Gives gold (DM): {split:'even', total, characters:[id]} or {split:'each', lines:[{character_id,
 * amount}]}, a reason (1..200) and optionally quest_id, encounter_id and an open promise_id, which
 * is marked paid. The batch's group is the request id.
 */
create or replace function public.award_gold(target_campaign uuid, payload jsonb, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  request jsonb;
  reason_text text;
  refs jsonb;
  ids uuid[] := '{}';
  entry jsonb;
  total_cents numeric;
  share numeric;
  remainder integer;
  n integer;
  i integer := 0;
  lines jsonb := '[]'::jsonb;
  line record;
  promise public.reward_promises;
  result jsonb;
begin
  if viewer is null or target_campaign is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform private.shop_lock(target_campaign, true, null);
  if award_gold.request_id is null or jsonb_typeof(payload) is distinct from 'object'
      or octet_length(payload::text) > 16000 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  request := jsonb_build_array('award_gold', target_campaign,
    encode(sha256(convert_to(payload::text, 'UTF8')), 'hex'));
  select * into prior from private.campaign_requests r where r.request_id = award_gold.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.campaign_id <> target_campaign or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;
  if exists (select 1 from public.gold_movements g where g.group_id = award_gold.request_id) then
    raise exception 'Request mismatch' using errcode = '22023'; end if;

  if exists (select 1 from jsonb_object_keys(payload) k where k not in ('split', 'total', 'characters', 'lines',
        'reason', 'quest_id', 'encounter_id', 'promise_id'))
      or jsonb_typeof(payload -> 'reason') is distinct from 'string'
      or payload ->> 'split' is null or payload ->> 'split' not in ('even', 'each')
      or (payload ->> 'split' = 'even' and (payload ? 'lines' or not payload ? 'total' or not payload ? 'characters'))
      or (payload ->> 'split' = 'each' and (payload ? 'total' or payload ? 'characters' or not payload ? 'lines')) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  reason_text := private.check_text(payload ->> 'reason', 200, false);
  refs := private.gold_refs(target_campaign, payload);

  if payload ->> 'split' = 'even' then
    if jsonb_typeof(payload -> 'total') is distinct from 'number'
        or jsonb_typeof(payload -> 'characters') is distinct from 'array'
        or jsonb_array_length(payload -> 'characters') not between 1 and 100 then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    total_cents := private.money_value(payload -> 'total', 100000000) * 100;
    if total_cents <= 0 then raise exception 'Invalid request' using errcode = '22023'; end if;
    for entry in select value from jsonb_array_elements(payload -> 'characters') loop
      if jsonb_typeof(entry) is distinct from 'string'
          or entry #>> '{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or (entry #>> '{}')::uuid = any(ids) then
        raise exception 'Invalid request' using errcode = '22023'; end if;
      ids := ids || (entry #>> '{}')::uuid;
    end loop;
    n := cardinality(ids);
    if (select count(*) from public.characters c where c.campaign_id = target_campaign and c.id = any(ids)
        and c.is_active and c.archived_at is null) <> n then
      raise exception 'Character unavailable' using errcode = '42501'; end if;
    share := floor(total_cents / n);
    remainder := (total_cents - share * n)::integer;
    -- Whole cents each; the cents left over go to the first characters by name and id.
    for line in select c.id from public.characters c where c.id = any(ids) order by c.name, c.id loop
      i := i + 1;
      if (share + case when i <= remainder then 1 else 0 end) > 0 then
        lines := lines || jsonb_build_array(jsonb_build_object('character_id', line.id,
          'amount', (share + case when i <= remainder then 1 else 0 end) / 100));
      end if;
    end loop;
  else
    select coalesce(jsonb_agg(jsonb_build_object('character_id', x.line_character, 'amount', x.line_amount)), '[]')
      into lines from private.gold_lines(target_campaign, payload -> 'lines') x;
  end if;

  if refs ? 'promise_id' then
    select * into promise from public.reward_promises p
     where p.campaign_id = target_campaign and p.id = (refs ->> 'promise_id')::uuid for update;
    if promise.status <> 'open' then raise exception 'Invalid state' using errcode = 'P0001'; end if;
    if not refs ? 'quest_id' and promise.quest_id is not null then
      refs := refs || jsonb_build_object('quest_id', promise.quest_id); end if;
  end if;
  for line in select (x ->> 'character_id')::uuid character_id, (x ->> 'amount')::numeric amount
      from jsonb_array_elements(lines) x order by 1 loop
    perform private.move_gold(target_campaign, line.character_id, line.amount, 'award',
      refs || jsonb_build_object('group_id', award_gold.request_id, 'reason', reason_text));
  end loop;
  if promise.id is not null then
    update public.reward_promises p set status = 'paid', paid_group = award_gold.request_id,
        settled_at = now(), updated_at = now(), revision = p.revision + 1
      where p.id = promise.id;
  end if;
  result := jsonb_build_object('group_id', award_gold.request_id, 'kind', 'award', 'reason', reason_text,
    'movements', private.gold_group_json(target_campaign, award_gold.request_id),
    'promise', case when promise.id is not null then private.reward_promise_json(promise.id) end);
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (award_gold.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

/** Charges gold (DM): {lines:[{character_id, amount}], reason, quest_id?, encounter_id?}; all or nothing. */
create or replace function public.charge_gold(target_campaign uuid, payload jsonb, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  request jsonb;
  reason_text text;
  refs jsonb;
  line record;
  result jsonb;
begin
  if viewer is null or target_campaign is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform private.shop_lock(target_campaign, true, null);
  if charge_gold.request_id is null or jsonb_typeof(payload) is distinct from 'object'
      or octet_length(payload::text) > 16000 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  request := jsonb_build_array('charge_gold', target_campaign,
    encode(sha256(convert_to(payload::text, 'UTF8')), 'hex'));
  select * into prior from private.campaign_requests r where r.request_id = charge_gold.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.campaign_id <> target_campaign or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;
  if exists (select 1 from public.gold_movements g where g.group_id = charge_gold.request_id) then
    raise exception 'Request mismatch' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_object_keys(payload) k where k not in ('lines', 'reason', 'quest_id', 'encounter_id'))
      or jsonb_typeof(payload -> 'reason') is distinct from 'string' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  reason_text := private.check_text(payload ->> 'reason', 200, false);
  refs := private.gold_refs(target_campaign, payload);
  for line in select * from private.gold_lines(target_campaign, payload -> 'lines') x order by x.line_character loop
    perform private.move_gold(target_campaign, line.line_character, -line.line_amount, 'charge',
      refs || jsonb_build_object('group_id', charge_gold.request_id, 'reason', reason_text));
  end loop;
  result := jsonb_build_object('group_id', charge_gold.request_id, 'kind', 'charge', 'reason', reason_text,
    'movements', private.gold_group_json(target_campaign, charge_gold.request_id), 'promise', null);
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (charge_gold.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

/**
 * Reverses an award, charge or loot batch (DM) with one 'undo' row per character; once. A promise
 * paid by that award is open again.
 */
create or replace function public.undo_gold(target_campaign uuid, target_group uuid, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  request jsonb;
  m public.gold_movements;
  paid_promise uuid;
  result jsonb;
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
  if exists (select 1 from public.gold_movements g where g.group_id = undo_gold.request_id) then
    raise exception 'Request mismatch' using errcode = '22023'; end if;
  if not exists (select 1 from public.gold_movements g
      where g.campaign_id = target_campaign and g.group_id = target_group) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if exists (select 1 from public.gold_movements g where g.campaign_id = target_campaign
      and g.group_id = target_group and (g.reconstructed or g.kind not in ('award', 'charge', 'loot'))) then
    raise exception 'Invalid state' using errcode = 'P0001'; end if;
  if exists (select 1 from public.gold_movements g
      where g.campaign_id = target_campaign and g.reverses_group = target_group) then
    raise exception 'Already undone' using errcode = 'P0001'; end if;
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

/**
 * The journal (DM), newest first: max_rows (1..200) rows before before_at, plus any row sharing the
 * oldest returned instant so a batch is never split. next_before continues the list.
 */
create or replace function public.list_gold_movements(target_campaign uuid, target_character uuid default null,
  before_at timestamptz default null, max_rows integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare oldest timestamptz; n integer;
begin
  if (select auth.uid()) is null or target_campaign is null or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if max_rows is null or max_rows not between 1 and 200 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  select min(x.created_at), count(*) into oldest, n from (select g.created_at from public.gold_movements g
     where g.campaign_id = target_campaign
       and (target_character is null or g.character_id = target_character)
       and (before_at is null or g.created_at < before_at)
     order by g.created_at desc, g.id desc limit max_rows) x;
  return jsonb_build_object(
    'movements', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'character_id', g.character_id,
        'character_name', c.name, 'delta', g.delta, 'balance_after', g.balance_after, 'kind', g.kind,
        'reason', g.reason, 'group_id', g.group_id, 'reverses_group', g.reverses_group, 'order_id', g.order_id,
        'trade_id', g.trade_id, 'quest_id', g.quest_id, 'encounter_id', g.encounter_id,
        'promise_id', g.promise_id, 'reconstructed', g.reconstructed, 'actor_id', g.actor_id,
        'created_at', g.created_at,
        'undone', g.group_id is not null and exists (select 1 from public.gold_movements u
          where u.campaign_id = target_campaign and u.reverses_group = g.group_id))
        order by g.created_at desc, c.name, g.id)
      from public.gold_movements g join public.characters c on c.id = g.character_id
      where g.campaign_id = target_campaign
        and (target_character is null or g.character_id = target_character)
        and (before_at is null or g.created_at < before_at)
        and g.created_at >= oldest), '[]'::jsonb),
    'next_before', case when n = max_rows and exists (select 1 from public.gold_movements g
        where g.campaign_id = target_campaign
          and (target_character is null or g.character_id = target_character) and g.created_at < oldest)
      then oldest end);
end;
$fn$;

drop function if exists public.distribute_loot(uuid, jsonb, text, uuid);
create or replace function public.distribute_loot(target_campaign uuid, allocations jsonb, batch_name text,
  request_id uuid, gold jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  payload jsonb; prior jsonb; allocation record; definition public.item_definitions;
  saved_name text; batch_id uuid; receipt jsonb := '[]'::jsonb;
  recipe jsonb := '[]'::jsonb; grant_result jsonb; entry jsonb;
  gold_reason text; gold_lines jsonb; line record; result jsonb;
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
      or not gold ? 'lines'
      or exists (select 1 from jsonb_object_keys(gold) k where k not in ('lines', 'reason'))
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
    select jsonb_agg(jsonb_build_object('character_id', x.line_character, 'amount', x.line_amount))
      into gold_lines from private.gold_lines(target_campaign, gold -> 'lines') x;
  end if;

  if saved_name is not null and (select count(*) from private.loot_batches where campaign_id = target_campaign)
      >= private.quota_limit('loot_batches_per_campaign') then
    raise exception 'Batch limit reached' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(allocations) a where jsonb_typeof(a) <> 'object'
    or a - array['character_id','definition_id','quantity','revision'] <> '{}'::jsonb
    or jsonb_typeof(a->'quantity') is distinct from 'number' or jsonb_typeof(a->'revision') is distinct from 'number'
    or jsonb_typeof(a->'character_id') is distinct from 'string' or jsonb_typeof(a->'definition_id') is distinct from 'string') then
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
    perform 1 from public.characters c where c.campaign_id = target_campaign
      and c.id = allocation.character_id and c.is_active and c.archived_at is null for share;
    if not found then
      raise exception 'Character unavailable' using errcode = '42501';
    end if;
    select * into definition from public.item_definitions d where d.campaign_id = target_campaign
      and d.id = allocation.definition_id and not d.archived for share;
    if not found then raise exception 'Item unavailable' using errcode = '42501'; end if;
    if definition.revision is distinct from allocation.revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    grant_result := private.grant_units(target_campaign, allocation.character_id, definition.id, allocation.quantity, 'dm', gen_random_uuid());
    entry := jsonb_build_object('character_id', allocation.character_id, 'definition_id', definition.id, 'quantity', allocation.quantity);
    recipe := recipe || jsonb_build_array(entry);
    receipt := receipt || jsonb_build_array(entry || jsonb_build_object('event_id',grant_result->'event_id'));
  end loop;
  if gold is not null then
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
      'reason', gold_reason, 'movements', private.gold_group_json(target_campaign, distribute_loot.request_id)));
  end if;
  return private.inventory_finish(request_id, payload, result);
end;
$fn$;

/** Creates (expected revision 0) or edits an open promise (DM). At most 200 open per campaign. */
create or replace function public.save_reward_promise(target_campaign uuid, target_promise uuid,
  expected_revision bigint, payload jsonb, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  current public.reward_promises;
  refs jsonb;
  new_gold numeric;
  new_items text;
  new_by text;
  request jsonb;
  result jsonb;
begin
  if viewer is null or target_campaign is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform private.shop_lock(target_campaign, true, null);
  if save_reward_promise.request_id is null or target_promise is null or expected_revision is null
      or expected_revision < 0 or jsonb_typeof(payload) is distinct from 'object'
      or octet_length(payload::text) > 8000
      or exists (select 1 from jsonb_object_keys(payload) k
        where k not in ('quest_id', 'encounter_id', 'gold', 'items_note', 'promised_by'))
      or coalesce(jsonb_typeof(payload -> 'gold'), 'null') not in ('null', 'number')
      or coalesce(jsonb_typeof(payload -> 'items_note'), 'null') not in ('null', 'string')
      or coalesce(jsonb_typeof(payload -> 'promised_by'), 'null') not in ('null', 'string') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_gold := private.money_value(payload -> 'gold', 100000000);
  new_items := private.check_text(payload ->> 'items_note', 2000, true);
  new_by := private.check_text(payload ->> 'promised_by', 80, true);
  if new_gold = 0 or (new_gold is null and new_items = '') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  refs := private.gold_refs(target_campaign, payload - 'gold' - 'items_note' - 'promised_by');
  request := jsonb_build_array('reward_promise', target_campaign, target_promise, expected_revision,
    jsonb_build_object('quest_id', refs -> 'quest_id', 'encounter_id', refs -> 'encounter_id', 'gold', new_gold,
      'items_note', new_items, 'promised_by', new_by));
  select * into prior from private.campaign_requests r where r.request_id = save_reward_promise.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.campaign_id <> target_campaign or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;

  -- A client id taken in another campaign is a collision.
  select * into current from public.reward_promises p where p.id = target_promise for update;
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if expected_revision = 0 then
    if found then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.reward_promises p
        where p.campaign_id = target_campaign and p.status = 'open') >= 200 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.reward_promises (id, campaign_id, quest_id, encounter_id, gold, items_note, promised_by,
        created_by)
      values (target_promise, target_campaign, (refs ->> 'quest_id')::uuid, (refs ->> 'encounter_id')::uuid,
        new_gold, new_items, new_by, viewer);
  else
    if not found then raise exception 'Promise unavailable' using errcode = '42501'; end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if current.status <> 'open' then raise exception 'Invalid state' using errcode = 'P0001'; end if;
    update public.reward_promises p set quest_id = (refs ->> 'quest_id')::uuid,
        encounter_id = (refs ->> 'encounter_id')::uuid, gold = new_gold, items_note = new_items,
        promised_by = new_by, revision = p.revision + 1, updated_at = now()
      where p.id = target_promise;
  end if;
  result := private.reward_promise_json(target_promise);
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (save_reward_promise.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

/**
 * Settles or reopens a promise (DM): open to paid or void, void to open, and paid to open only when
 * no gold paid it (an award is reversed with undo_gold instead).
 */
create or replace function public.set_reward_promise_status(target_campaign uuid, target_promise uuid,
  expected_revision bigint, new_status text, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  current public.reward_promises;
  request jsonb;
  result jsonb;
begin
  if viewer is null or target_campaign is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform private.shop_lock(target_campaign, true, null);
  if set_reward_promise_status.request_id is null or target_promise is null or expected_revision is null
      or new_status is null or new_status not in ('open', 'paid', 'void') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  request := jsonb_build_array('reward_promise_status', target_campaign, target_promise, expected_revision,
    new_status);
  select * into prior from private.campaign_requests r where r.request_id = set_reward_promise_status.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.campaign_id <> target_campaign or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;
  select * into current from public.reward_promises p
   where p.campaign_id = target_campaign and p.id = target_promise for update;
  if not found then raise exception 'Promise unavailable' using errcode = '42501'; end if;
  if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if not ((current.status = 'open' and new_status in ('paid', 'void'))
      or (current.status = 'void' and new_status = 'open')
      or (current.status = 'paid' and new_status = 'open' and current.paid_group is null)) then
    raise exception 'Invalid state' using errcode = 'P0001'; end if;
  if new_status = 'open' and (select count(*) from public.reward_promises p
      where p.campaign_id = target_campaign and p.status = 'open') >= 200 then
    raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
  update public.reward_promises p set status = new_status,
      settled_at = case when new_status = 'open' then null else now() end,
      revision = p.revision + 1, updated_at = now()
    where p.id = target_promise;
  result := private.reward_promise_json(target_promise);
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (set_reward_promise_status.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

/** The campaign's promises (DM): open first, then the newest; at most 300. */
create or replace function public.list_reward_promises(target_campaign uuid, target_quest uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if (select auth.uid()) is null or target_campaign is null or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(private.reward_promise_json(x.id) order by x.open desc, x.created_at desc, x.id)
    from (select p.id, p.status = 'open' open, p.created_at from public.reward_promises p
           where p.campaign_id = target_campaign and (target_quest is null or p.quest_id = target_quest)
           order by p.status = 'open' desc, p.created_at desc, p.id limit 300) x), '[]'::jsonb);
end;
$fn$;

-- The session close lists the open promises next to the handoff (body otherwise unchanged).
create or replace function public.get_session_continuity(target_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare h private.session_handoffs; recent public.encounters; scene_name text; reward_text text;
begin
  perform private.combat_require_dm(target_campaign);
  select * into h from private.session_handoffs where campaign_id=target_campaign;
  if h.campaign_id is null then
    select * into recent from public.encounters where campaign_id=target_campaign and status='ended' order by ended_at desc nulls last,id limit 1;
    select p.reward into reward_text from private.encounter_plans p where p.encounter_id=recent.id;
    select s.name into scene_name from public.encounters e join private.encounter_plans p on p.encounter_id=e.id
      join public.tabletop_scenes s on s.campaign_id=e.campaign_id and s.id=p.scene_id
      where e.campaign_id=target_campaign and e.status='draft' order by e.updated_at desc,e.id limit 1;
  else
    select * into recent from public.encounters where id=h.encounter_id and campaign_id=target_campaign;
  end if;
  return jsonb_build_object('lastEncounter',case when recent.id is not null then jsonb_build_object('id',recent.id,'name',recent.name) end,
    'privateNote',coalesce(h.private_note,''),'nextScene',coalesce(h.next_scene,scene_name,''),'pendingReward',coalesce(h.pending_reward,reward_text,''),
    'sharedRecap',public.get_shared_session_recap(target_campaign),'revision',coalesce(h.revision,0),
    'promises',coalesce((select jsonb_agg(private.reward_promise_json(p.id) order by p.created_at,p.id)
      from public.reward_promises p where p.campaign_id=target_campaign and p.status='open'),'[]'::jsonb));
end;
$fn$;

-- The Treasury snapshot reads the journal (RYT-208 body with flows from gold_movements and the
-- optional journal, promises, river and reward_moments_since_level; still version 1).
create or replace function public.get_economy_snapshot(target_campaign uuid, since timestamptz default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare
  now_at timestamptz := now();
  oldest timestamptz := now() - interval '365 days';
  last_level timestamptz;
  from_at timestamptz;
  level_from timestamptz;
  partial text[] := '{}';
  char_ids uuid[];
  shop_ids uuid[];
  listing_ids uuid[];
  def_ids uuid[];
  n integer;
  packs jsonb;
  prices jsonb;
  holdings jsonb;
  bases jsonb;
  wanted text[] := array['attackBonus', 'damageBonus', 'acBonus', 'base', 'armorType', 'dice',
    'damageType', 'rations', 'water'];
begin
  if target_campaign is null or (select auth.uid()) is null
      or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;

  select max(e.created_at) into last_level from public.campaign_events e
   where e.campaign_id = target_campaign and e.kind = 'party_level';
  from_at := least(coalesce(get_economy_snapshot.since, last_level, now_at - interval '90 days'), now_at);
  if from_at < oldest then
    from_at := oldest;
    partial := partial || 'history'::text;
  end if;

  -- The current level: since the last level-up, else 90 days, never past a year.
  level_from := greatest(coalesce(last_level, now_at - interval '90 days'), oldest);

  -- Characters in play: not archived, not a Player's inactive character (absent ones are inactive).
  select coalesce(array_agg(x.id order by x.name, x.id), '{}') into char_ids
    from (select c.id, c.name from public.characters c
           where c.campaign_id = target_campaign and c.archived_at is null and (c.is_active or c.absent)
           order by c.name, c.id limit 301) x;
  if cardinality(char_ids) > 300 then
    char_ids := char_ids[1:300];
    partial := partial || 'characters'::text;
  end if;

  select count(*) into n from (select 1 from public.inventory_items i
     where i.campaign_id = target_campaign and i.character_id = any(char_ids) and i.quantity > 0
     group by i.character_id, i.definition_id, i.source limit 5001) x;
  if n > 5000 then partial := partial || 'holdings'::text; end if;
  select coalesce(jsonb_agg(jsonb_build_object('character_id', h.character_id,
      'definition_id', h.definition_id, 'source', h.source, 'quantity', h.quantity)
      order by h.character_id, h.definition_id, h.source), '[]'::jsonb) into holdings
    from (select i.character_id, i.definition_id, i.source, sum(i.quantity)::integer quantity
            from public.inventory_items i
           where i.campaign_id = target_campaign and i.character_id = any(char_ids) and i.quantity > 0
           group by i.character_id, i.definition_id, i.source
           order by i.character_id, i.definition_id, i.source limit 5000) h;

  select coalesce(array_agg(x.id order by x.name, x.id), '{}') into shop_ids
    from (select s.id, s.name from public.shops s
           where s.campaign_id = target_campaign and not s.archived
           order by s.name, s.id limit 101) x;
  if cardinality(shop_ids) > 100 then
    shop_ids := shop_ids[1:100];
    partial := partial || 'listings'::text;
  end if;
  select coalesce(array_agg(x.id order by x.shop_id, x.id), '{}') into listing_ids
    from (select l.id, l.shop_id from public.shop_listings l
           where l.campaign_id = target_campaign and l.shop_id = any(shop_ids) and not l.archived
           order by l.shop_id, l.id limit 2001) x;
  if cardinality(listing_ids) > 2000 then
    listing_ids := listing_ids[1:2000];
    partial := partial || 'listings'::text;
  end if;

  -- Held or listed first, then the rest that carry a DM value.
  with held as (select distinct i.definition_id id from public.inventory_items i
                 where i.campaign_id = target_campaign and i.character_id = any(char_ids) and i.quantity > 0),
       listed as (select distinct l.definition_id id from public.shop_listings l where l.id = any(listing_ids))
  select coalesce(array_agg(x.id order by x.rank, x.id), '{}') into def_ids
    from (select d.id, case when d.id in (select id from held) or d.id in (select id from listed)
                   then 0 else 1 end rank
            from public.item_definitions d
           where d.campaign_id = target_campaign
             and (d.id in (select id from held) or d.id in (select id from listed)
               or (d.value_gp is not null and not d.archived))
           order by rank, d.id limit 2001) x;
  if cardinality(def_ids) > 2000 then
    def_ids := def_ids[1:2000];
    partial := partial || 'definitions'::text;
  end if;

  -- The priced items of the enabled packs, read once.
  select coalesce(jsonb_agg(to_jsonb(p) order by p.key), '[]'::jsonb) into packs
    from private.economy_pack_prices(target_campaign) p where p.cost_cp > 0;
  select coalesce(jsonb_object_agg(p ->> 'key', jsonb_build_object(
      'cost_gp', round((p ->> 'cost_cp')::numeric / 100, 2),
      'lot_quantity', case when p ->> 'lot_quantity' is not null and coalesce((p ->> 'lot_cp')::numeric, 0) > 0
        then (p ->> 'lot_quantity')::integer end,
      'lot_gp', case when p ->> 'lot_quantity' is not null and coalesce((p ->> 'lot_cp')::numeric, 0) > 0
        then round((p ->> 'lot_cp')::numeric / 100, 2) end)), '{}'::jsonb) into prices
    from jsonb_array_elements(packs) p;

  select count(*) into n from jsonb_array_elements(packs) p
   where p ->> 'category' in ('weapon', 'armor', 'shield') and p ->> 'rarity' = 'common';
  if n > 300 then partial := partial || 'definitions'::text; end if;
  select coalesce(jsonb_agg(jsonb_build_object('key', b.p ->> 'key', 'category', b.p ->> 'category',
      'cost_gp', round((b.p ->> 'cost_cp')::numeric / 100, 2),
      'properties', (select coalesce(jsonb_object_agg(e.k, e.v), '{}'::jsonb)
        from jsonb_each(b.p -> 'properties') e(k, v) where e.k = any(wanted))) order by b.p ->> 'key'), '[]'::jsonb)
    into bases
    from (select p from jsonb_array_elements(packs) p
           where p ->> 'category' in ('weapon', 'armor', 'shield') and p ->> 'rarity' = 'common'
           order by p ->> 'key' limit 300) b;

  return jsonb_build_object(
    'version', 1,
    'generated_at', now_at,
    'since', from_at,
    'partial', to_jsonb(array(select distinct x from unnest(partial) x order by x)),
    'campaign', (select jsonb_build_object('party_level', c.party_level, 'level_since', last_level,
        'suggested_level', (select max(s.level) from public.character_sheets s
          join public.characters ch on ch.id = s.character_id
          where s.character_id = any(char_ids) and s.status = 'complete' and not ch.absent))
      from public.campaigns c where c.id = target_campaign),
    'charter', private.economy_charter_json(target_campaign),
    'characters', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'status', case when c.absent then 'absent' else 'active' end,
        'level', (select s.level from public.character_sheets s
          where s.character_id = c.id and s.status = 'complete'),
        'gold', coalesce(r.gold, 0)) order by c.name, c.id)
      from public.characters c left join public.character_resources r on r.character_id = c.id
     where c.id = any(char_ids)), '[]'::jsonb),
    'holdings', holdings,
    'definitions', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name,
        'translations', d.translations, 'category', d.category, 'rarity', d.rarity,
        'value_gp', d.value_gp, 'basic_key', d.basic_key, 'origin', d.origin,
        'is_template', d.is_template, 'archived', d.archived, 'revision', d.revision,
        'properties', (select coalesce(jsonb_object_agg(e.k, e.v), '{}'::jsonb)
          from jsonb_each(d.properties) e(k, v) where e.k = any(wanted)),
        'pack', case when d.basic_key is not null then prices -> d.basic_key end)
        order by array_position(def_ids, d.id))
      from public.item_definitions d where d.id = any(def_ids)), '[]'::jsonb),
    'pack_bases', bases,
    'shops', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind,
        'visibility', s.visibility, 'mode', s.mode, 'resale_percent', s.resale_percent,
        'is_open', s.is_open, 'revision', s.revision,
        'access', to_jsonb(array(select a.character_id from public.shop_access a
          where a.shop_id = s.id order by a.character_id)),
        'modifiers', coalesce((select jsonb_agg(jsonb_build_object('character_id', m.character_id,
            'percent', m.percent) order by m.character_id)
          from public.shop_modifiers m where m.shop_id = s.id), '[]'::jsonb))
        order by s.name, s.id)
      from public.shops s where s.id = any(shop_ids)), '[]'::jsonb),
    'listings', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'shop_id', l.shop_id,
        'definition_id', l.definition_id, 'price', l.price, 'stock', l.stock,
        'visibility', l.visibility, 'revision', l.revision,
        'access', to_jsonb(array(select a.character_id from public.listing_access a
          where a.listing_id = l.id order by a.character_id)))
        order by l.shop_id, l.id)
      from public.shop_listings l where l.id = any(listing_ids)), '[]'::jsonb),
    -- From the journal. Version 1 names five kinds: award, charge, loot, undo and unattributed
    -- movements count as 'manual' (gold the DM moved); openings are not flows.
    'flows', coalesce((select jsonb_agg(jsonb_build_object('character_id', f.character_id,
        'kind', f.kind, 'gold_in', f.gold_in, 'gold_out', f.gold_out, 'count', f.n)
        order by f.character_id, array_position(array['purchase', 'sale', 'revert', 'trade', 'manual'], f.kind))
      from (select g.character_id,
              case when g.kind in ('purchase', 'sale', 'revert', 'trade') then g.kind else 'manual' end kind,
              sum(greatest(g.delta, 0)) gold_in, sum(greatest(-g.delta, 0)) gold_out, count(*)::integer n
            from public.gold_movements g
           where g.campaign_id = target_campaign and g.character_id = any(char_ids)
             and g.created_at >= from_at and g.kind <> 'opening'
           group by 1, 2) f), '[]'::jsonb),
    'level_history', coalesce((select jsonb_agg(jsonb_build_object('level', h.party_level, 'at', h.happened,
        'purses', coalesce((select jsonb_agg(jsonb_build_object('character_id', ch.id,
            'gold', (select (ev.after_value ->> 'gold')::numeric from public.character_events ev
              where ev.campaign_id = target_campaign and ev.character_id = ch.id
                and ev.kind in ('character_resources:INSERT', 'character_resources:UPDATE')
                and ev.created_at <= h.happened
              order by ev.created_at desc, ev.id desc limit 1),
            'purchases', (select count(*)::integer from public.shop_orders o
              where o.campaign_id = target_campaign and o.character_id = ch.id and o.kind = 'purchase'
                and o.status = 'completed' and o.closed_at <= h.happened
                and (h.prev_at is null or o.closed_at > h.prev_at))) order by ch.id)
          from unnest(char_ids) ch(id)), '[]'::jsonb))
        order by h.happened, h.id)
      from (select * from (select l.party_level, l.happened, l.id,
                lag(l.happened) over (order by l.happened, l.id) as prev_at
              from (select (e.after_value ->> 'party_level')::integer as party_level, e.created_at as happened, e.id
                      from public.campaign_events e
                     where e.campaign_id = target_campaign and e.kind = 'party_level'
                       and jsonb_typeof(e.after_value -> 'party_level') = 'number') l) a
             order by a.happened desc, a.id desc limit 6) h), '[]'::jsonb),
    'quests', (select jsonb_build_object(
        'rumour', count(*) filter (where q.status = 'rumour'),
        'active', count(*) filter (where q.status = 'active'),
        'completed', count(*) filter (where q.status = 'completed'),
        'failed', count(*) filter (where q.status = 'failed'))
      from public.quests q where q.campaign_id = target_campaign),
    -- RYT-211 (optional in version 1). Manual adjustments of the current level per character:
    -- unreasoned ones exclude reconstructed history, which predates reasons.
    'journal', jsonb_build_object(
      'reconstructed_until', (select max(g.created_at) from public.gold_movements g
        where g.campaign_id = target_campaign and g.reconstructed),
      'manual', coalesce((select jsonb_agg(jsonb_build_object('character_id', m.character_id, 'count', m.n,
          'unreasoned_count', m.unreasoned, 'unreasoned_net', m.net, 'last_at', m.last_at)
          order by m.character_id)
        from (select g.character_id, count(*)::integer n,
                count(*) filter (where g.reason is null and not g.reconstructed)::integer unreasoned,
                coalesce(sum(g.delta) filter (where g.reason is null and not g.reconstructed), 0) net,
                max(g.created_at) last_at
              from public.gold_movements g
             where g.campaign_id = target_campaign and g.character_id = any(char_ids)
               and g.kind = 'manual' and g.created_at >= level_from
             group by g.character_id) m), '[]'::jsonb)),
    -- Open promises and those settled since `since`.
    'promises', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'quest_id', p.quest_id,
        'quest_status', q.status, 'gold', p.gold, 'status', p.status, 'created_at', p.created_at)
        order by p.created_at, p.id)
      from (select x.id, x.campaign_id, x.quest_id, x.gold, x.status, x.created_at
              from public.reward_promises x
             where x.campaign_id = target_campaign and (x.status = 'open' or x.settled_at >= from_at)
             order by x.status = 'open' desc, x.created_at desc, x.id limit 300) p
      left join public.quests q on q.campaign_id = p.campaign_id and q.id = p.quest_id), '[]'::jsonb),
    -- Where gold came from and went per level (the last six level-ups; the current level when there
    -- is none). Reverts and undos net against what they reverse.
    'river', coalesce((select jsonb_agg(jsonb_build_object('level', s.level, 'from', s.from_at, 'to', s.to_at,
        'sources', jsonb_build_object('award', s.award, 'loot', s.loot, 'sale', s.sale, 'manual_in', s.manual_in),
        'sinks', jsonb_build_object('purchase', s.purchase, 'charge', s.charge, 'manual_out', s.manual_out),
        'transfers', s.transfers) order by s.from_at nulls first)
      from (select l.level, l.from_at, l.to_at,
              coalesce(sum(m.delta) filter (where m.k = 'award'), 0) award,
              coalesce(sum(m.delta) filter (where m.k = 'loot'), 0) loot,
              coalesce(sum(m.delta) filter (where m.k = 'sale'), 0) sale,
              coalesce(sum(m.delta) filter (where m.k = 'manual' and m.delta > 0), 0) manual_in,
              coalesce(-sum(m.delta) filter (where m.k = 'purchase'), 0) purchase,
              coalesce(-sum(m.delta) filter (where m.k = 'charge'), 0) charge,
              coalesce(-sum(m.delta) filter (where m.k = 'manual' and m.delta < 0), 0) manual_out,
              coalesce(sum(m.delta) filter (where m.k = 'trade' and m.delta > 0), 0) transfers
            from (select * from (select (e.after_value ->> 'party_level')::integer level, e.created_at from_at,
                      lead(e.created_at) over (order by e.created_at, e.id) to_at, e.id
                    from public.campaign_events e
                   where e.campaign_id = target_campaign and e.kind = 'party_level'
                     and jsonb_typeof(e.after_value -> 'party_level') = 'number') a
                  order by a.from_at desc, a.id desc limit 6) l
            left join lateral (select g.delta,
                case when g.kind = 'undo' then coalesce((select o.kind from public.gold_movements o
                         where o.campaign_id = target_campaign and o.group_id = g.reverses_group
                           and o.kind <> 'undo' limit 1), 'manual')
                     when g.kind = 'revert' then case when g.delta > 0 then 'purchase' else 'sale' end
                     when g.kind = 'unattributed' then 'manual' else g.kind end k
                from public.gold_movements g
               where g.campaign_id = target_campaign and g.character_id = any(char_ids) and g.kind <> 'opening'
                 and g.created_at >= greatest(l.from_at, oldest) and (l.to_at is null or g.created_at < l.to_at)) m on true
           group by l.level, l.from_at, l.to_at
          union all
          select c.party_level, null, null,
              coalesce(sum(m.delta) filter (where m.k = 'award'), 0),
              coalesce(sum(m.delta) filter (where m.k = 'loot'), 0),
              coalesce(sum(m.delta) filter (where m.k = 'sale'), 0),
              coalesce(sum(m.delta) filter (where m.k = 'manual' and m.delta > 0), 0),
              coalesce(-sum(m.delta) filter (where m.k = 'purchase'), 0),
              coalesce(-sum(m.delta) filter (where m.k = 'charge'), 0),
              coalesce(-sum(m.delta) filter (where m.k = 'manual' and m.delta < 0), 0),
              coalesce(sum(m.delta) filter (where m.k = 'trade' and m.delta > 0), 0)
            from public.campaigns c
            left join lateral (select g.delta,
                case when g.kind = 'undo' then coalesce((select o.kind from public.gold_movements o
                         where o.campaign_id = target_campaign and o.group_id = g.reverses_group
                           and o.kind <> 'undo' limit 1), 'manual')
                     when g.kind = 'revert' then case when g.delta > 0 then 'purchase' else 'sale' end
                     when g.kind = 'unattributed' then 'manual' else g.kind end k
                from public.gold_movements g
               where g.campaign_id = target_campaign and g.character_id = any(char_ids) and g.kind <> 'opening'
                 and g.created_at >= oldest) m on true
           where c.id = target_campaign and last_level is null
           group by c.party_level) s), '[]'::jsonb),
    -- Award and loot batches of the current level that were not undone.
    'reward_moments_since_level', (select count(distinct g.group_id)::integer from public.gold_movements g
      where g.campaign_id = target_campaign and g.kind in ('award', 'loot') and g.group_id is not null
        and g.created_at >= level_from
        and not exists (select 1 from public.gold_movements u
          where u.campaign_id = target_campaign and u.reverses_group = g.group_id)),
    'acknowledgements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'rule', a.rule,
        'subject', a.subject, 'fingerprint', a.fingerprint, 'rules_version', a.rules_version,
        'note', a.note, 'created_at', a.created_at) order by a.created_at, a.id)
      from public.economy_acknowledgements a where a.campaign_id = target_campaign), '[]'::jsonb));
end;
$fn$;

-- History: past gold changes from the resource audit, then openings, then the balance check.
insert into public.gold_movements (campaign_id, character_id, delta, balance_after, resource_revision, kind,
    order_id, trade_id, reconstructed, source_event_id, actor_id, created_at)
select e.campaign_id, e.character_id, e.after_gold - e.before_gold, e.after_gold, e.after_revision,
    case when o.id is not null then o.kind when rv.id is not null then 'revert'
      when t.id is not null then 'trade' else 'manual' end,
    coalesce(o.id, rv.id), t.id, true, e.id, e.actor_id, e.created_at
  from (select ev.id, ev.campaign_id, ev.character_id, ev.actor_id, ev.created_at,
          (ev.before_value ->> 'gold')::numeric before_gold, (ev.after_value ->> 'gold')::numeric after_gold,
          (ev.after_value ->> 'revision')::bigint after_revision
        from public.character_events ev
        join public.character_resources r on r.character_id = ev.character_id and r.campaign_id = ev.campaign_id
       where ev.kind = 'character_resources:UPDATE'
         and jsonb_typeof(ev.before_value -> 'gold') = 'number' and jsonb_typeof(ev.after_value -> 'gold') = 'number'
         and jsonb_typeof(ev.after_value -> 'revision') = 'number'
         and (ev.before_value ->> 'gold')::numeric <> (ev.after_value ->> 'gold')::numeric) e
  left join lateral (select x.id, x.kind from public.shop_orders x
      where x.campaign_id = e.campaign_id and x.character_id = e.character_id
        and x.status in ('completed', 'reverted') and x.closed_at = e.created_at
      order by x.id limit 1) o on true
  left join lateral (select x.id from public.shop_orders x
      where x.campaign_id = e.campaign_id and x.character_id = e.character_id
        and x.status = 'reverted' and x.updated_at = e.created_at
      order by x.id limit 1) rv on true
  left join lateral (select x.id from public.trades x
      where x.campaign_id = e.campaign_id and x.status = 'completed' and x.completed_at = e.created_at
        and e.character_id in (x.initiator_character, x.partner_character)
      order by x.id limit 1) t on true
 order by e.created_at, e.id
on conflict do nothing;

insert into public.gold_movements (campaign_id, character_id, delta, balance_after, resource_revision, kind,
    reconstructed, created_at)
select f.campaign_id, f.character_id, f.before_gold, f.before_gold, f.before_revision, 'opening', true, f.created_at
  from (select distinct on (ev.character_id) ev.campaign_id, ev.character_id, ev.created_at,
          (ev.before_value ->> 'gold')::numeric before_gold, (ev.before_value ->> 'revision')::bigint before_revision
        from public.character_events ev
        join public.character_resources r on r.character_id = ev.character_id and r.campaign_id = ev.campaign_id
       where ev.kind = 'character_resources:UPDATE'
         and jsonb_typeof(ev.before_value -> 'gold') = 'number' and jsonb_typeof(ev.after_value -> 'gold') = 'number'
         and jsonb_typeof(ev.before_value -> 'revision') = 'number'
         and (ev.before_value ->> 'gold')::numeric <> (ev.after_value ->> 'gold')::numeric
       order by ev.character_id, ev.created_at, ev.id) f
 where f.before_gold > 0
on conflict do nothing;

insert into public.gold_movements (campaign_id, character_id, delta, balance_after, resource_revision, kind,
    reconstructed)
select r.campaign_id, r.character_id, r.gold, r.gold, r.revision, 'opening', true
  from public.character_resources r
 where r.gold > 0 and not exists (select 1 from public.gold_movements g where g.character_id = r.character_id)
on conflict do nothing;

do $check$
declare n integer;
begin
  select count(*) into n from public.character_resources r
   where r.gold <> coalesce((select g.balance_after from public.gold_movements g
     where g.character_id = r.character_id order by g.resource_revision desc limit 1), 0);
  if n > 0 then
    raise exception 'Gold journal reconstruction mismatch' using detail = n || ' characters';
  end if;
end;
$check$;

-- Every pending reward written at a session close becomes an open promise, once.
insert into public.reward_promises (id, campaign_id, encounter_id, items_note)
select md5('pending_reward:' || h.campaign_id::text)::uuid, h.campaign_id, h.encounter_id, btrim(h.pending_reward)
  from private.session_handoffs h
 where btrim(h.pending_reward) <> ''
on conflict (id) do nothing;

revoke all on function private.move_gold(uuid, uuid, numeric, text, jsonb), private.move_gold(uuid, uuid, numeric),
  private.gold_journal_guard(), private.gold_lines(uuid, jsonb), private.gold_group_json(uuid, uuid),
  private.reward_promise_json(uuid), private.gold_refs(uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.set_character_resources(uuid, uuid, bigint, numeric, integer, integer, integer, uuid, text),
  public.award_gold(uuid, jsonb, uuid), public.charge_gold(uuid, jsonb, uuid), public.undo_gold(uuid, uuid, uuid),
  public.list_gold_movements(uuid, uuid, timestamptz, integer),
  public.distribute_loot(uuid, jsonb, text, uuid, jsonb),
  public.save_reward_promise(uuid, uuid, bigint, jsonb, uuid),
  public.set_reward_promise_status(uuid, uuid, bigint, text, uuid),
  public.list_reward_promises(uuid, uuid) from public, anon;
grant execute on function public.set_character_resources(uuid, uuid, bigint, numeric, integer, integer, integer, uuid, text),
  public.award_gold(uuid, jsonb, uuid), public.charge_gold(uuid, jsonb, uuid), public.undo_gold(uuid, uuid, uuid),
  public.list_gold_movements(uuid, uuid, timestamptz, integer),
  public.distribute_loot(uuid, jsonb, text, uuid, jsonb),
  public.save_reward_promise(uuid, uuid, bigint, jsonb, uuid),
  public.set_reward_promise_status(uuid, uuid, bigint, text, uuid),
  public.list_reward_promises(uuid, uuid) to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.move_gold(uuid,uuid,numeric)') is null
        or to_regprocedure('pre_private.shop_lock(uuid,boolean,uuid)') is null
        or to_regprocedure('pre_private.shop_claim(uuid,jsonb)') is null
        or to_regprocedure('pre_private.inventory_finish(uuid,jsonb,jsonb)') is null
        or to_regprocedure('pre_private.grant_units(uuid,uuid,uuid,integer,text,uuid)') is null
        or to_regprocedure('pre_private.check_text(text,integer,boolean)') is null
        or to_regprocedure('pre_private.money_value(jsonb,numeric)') is null
        or to_regprocedure('pre_private.money_arg(numeric,numeric)') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or to_regprocedure('pre_private.quota_limit(text)') is null
        or to_regprocedure('pre_private.combat_require_dm(uuid)') is null
        or to_regprocedure('pre_private.shop_add_units(uuid,uuid,uuid,integer,text)') is null
        or to_regprocedure('pre_private.shop_take_units(uuid,uuid,uuid,integer,boolean,text)') is null
        or to_regprocedure('pre_private.item_snapshot(pre.inventory_items)') is null
        or to_regprocedure('pre_private.order_result(uuid)') is null
        or to_regprocedure('pre_private.economy_charter_json(uuid)') is null
        or to_regprocedure('pre_private.economy_pack_prices(uuid)') is null
        or to_regprocedure('pre.get_economy_snapshot(uuid,timestamptz)') is null
        or to_regclass('pre.economy_acknowledgements') is null
        or to_regprocedure('pre.get_shared_session_recap(uuid)') is null
        or to_regclass('pre_private.campaign_requests') is null
        or to_regclass('pre_private.resource_requests') is null
        or to_regclass('pre_private.loot_batches') is null
        or to_regclass('pre_private.session_handoffs') is null
        or to_regclass('pre_private.encounter_plans') is null
        or to_regclass('pre.quests') is null
        or to_regclass('pre.economy_charters') is null
        or to_regclass('pre.encounters') is null
        or to_regclass('pre.trades') is null
        or to_regclass('pre.shop_orders') is null then
      raise exception 'Incomplete PRE gold journal prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account also clears it as the actor of gold movements and the author of reward
-- promises, in production and in PRE (where the shared Auth user is not deleted).
do $deletion$
declare env text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.gold_movements') is null then continue; end if;
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null then raise exception 'delete_my_account missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.gold_movements set actor_id') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.gold_movements set actor_id = null where actor_id = viewer; '
      'update %1$s.reward_promises set created_by = null where created_by = viewer; %2$s', env, anchor));
  end loop;
end;
$deletion$;

-- The account export adds the gold movements the account made (no balance: a trade moves the
-- other character's purse too) and the promises it wrote, in production and in PRE.
do $export$
declare env text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.gold_movements') is null then continue; end if;
    fn := to_regprocedure(env || '.export_my_data()');
    if fn is null then raise exception 'export_my_data missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '''gold_movements'', coalesce(') > 0 then continue; end if;
    -- The last section, whatever line endings the body was created with.
    anchor := format('(from %s\.campaign_events e where e\.actor_id = viewer\s+order by e\.created_at, e\.id '
      'limit cap \+ 1\) x\), ''\[\]''::jsonb\))\);', env);
    if def !~ anchor then
      raise exception 'export_my_data changed: campaign_events section not found in %', env; end if;
    execute regexp_replace(def, anchor, '\1,' || chr(10) || format(
      $sections$    'gold_movements', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select g.created_at k, g.id, jsonb_build_object('id', g.id, 'campaign_id', g.campaign_id,
          'character_id', g.character_id, 'kind', g.kind, 'delta', g.delta, 'reason', g.reason,
          'group_id', g.group_id, 'created_at', g.created_at) j
        from %1$s.gold_movements g where g.actor_id = viewer
        order by g.created_at, g.id limit cap + 1) x), '[]'::jsonb),
    'reward_promises', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select p.created_at k, p.id, jsonb_build_object('id', p.id, 'campaign_id', p.campaign_id,
          'quest_id', p.quest_id, 'gold', p.gold, 'items_note', p.items_note, 'promised_by', p.promised_by,
          'status', p.status, 'created_at', p.created_at) j
        from %1$s.reward_promises p where p.created_by = viewer
        order by p.created_at, p.id limit cap + 1) x), '[]'::jsonb));$sections$, env));
  end loop;
end;
$export$;
