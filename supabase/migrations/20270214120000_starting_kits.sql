-- RYT-247: a quick character is ready to play: its starting equipment and gold (owner decisions S1-S9
-- and L1-L7 of 20 December 2026; ADR 013 decision 3 amended: a Player receives gold only through
-- this once-per-character kit the server computes).
--
-- What.
--   - public.starting_kits: one row per kit given (id = the claim's request id): campaign,
--     character (set null when the character is deleted, so the row keeps counting), owner (the
--     character's account when it was given), the class and background keys read from the sheet,
--     the choice, what was given (items), what could not be (missing), the gold, and the state
--     (granted, or undone with who, when and what came back). RLS on, no client grant.
--   - inventory_events.kit_id: the kit an event belongs to (its grants, equips and undo), so the
--     ledger labels them "Equipo inicial".
--   - gold_movements.kind gains 'starting' (private.move_gold accepts it). get_economy_snapshot
--     leaves 'starting' rows, and the 'undo' rows that reverse them, out of flows and the river, as
--     it does with 'opening'. undo_gold keeps refusing them (Invalid state): undo_starting_kit is
--     their undo. list_gold_movements gains with_starting (default false): without it a 'starting'
--     row reads 'manual', so web clients released before this kind keep parsing the journal; the
--     current client passes true. The snapshot exposes no kind 'starting' (flows exclude it).
--   - private.pack_item_definition(campaign, reference): the storeroom item of a pack reference,
--     brought in from the campaign's enabled item packs as take_pack_item does when it is not there
--     yet; null when it is archived or no pack offers it (common, not hidden, valid draft).
--     take_pack_item calls it; its answers are unchanged.
--   - private.equip_stack(campaign, item, slot, event_request): the equip of equip_item without
--     its request ledger, revision check or Armour Class recompute; it returns {error} instead of
--     raising, so the kit skips a slot it cannot fill. equip_item calls it; its answers are
--     unchanged.
--   - The kit is read from the index of the class and background entries of the base pack only
--     (private.content_srd_pack, slug srd-5-2-1), at the version the campaign pins for the classes
--     category, when that category is enabled and the entry is not hidden: index.start.options[]
--     of {id A|B|C, gold, items: [{id, ref, qty, equip?} | {id, choose, default, qty}]}
--     (src/features/characters/domain/starting-kit.ts). Other packs never give a kit, so a custom
--     class cannot mint gold. Per option: gold 0..1000 (cents), at most 40 lines, quantities
--     1..100, at most 40 refs per choice; otherwise Invalid kit.
--   - public.preview_starting_kit(campaign, class_key, background_key) -> {class, background}:
--     each null without a kit, else {options: [{id, gold, items}]}; a line adds `available` (its
--     ref, or a choice's default, would be given) and a choice line `available_refs`. Options
--     over the caps are left out.
--   - public.claim_starting_kit(campaign, character, choice, request_id) with choice
--     {class_option, background_option, picks: {class: {lineId: ref}, background: {lineId: ref}}}:
--     never items or gold. Class and background come from the saved sheet. A line whose item is
--     archived or offered by no item pack is skipped and listed in missing. Items arrive as
--     source 'player' stacks (never sold, never feed rations or water); the lines marked body,
--     off hand and main hand are equipped in that order where the slot is free, and Armour Class
--     is recomputed. The gold is one 'starting' movement whose group is the kit id.
--     Returns {kit_id, character_id, status, class_option, background_option, items: [{side,
--     line, ref, qty, definition_id, item_id, equip, equipped}], missing: [{side, line, ref,
--     qty}], gold, armor_class}.
--   - public.undo_starting_kit(campaign, character, request_id): the DM takes back, for each
--     granted line, up to its quantity still held in the kit's own 'player' stacks (those its
--     events filled or wore, and those its worn units were unequipped into), unequipping when
--     needed, and least(kit gold, purse) as an 'undo' movement reversing the kit's group. Units
--     within one stack are interchangeable, and a unit the Player equipped out of a stack of
--     several leaves the kit's stacks (equip_item does not record where it came from).
--     Returns {kit_id, items_back: [{definition_id, qty}], items_gone: [...], gold_back,
--     gold_short}. After it only a DM can give that character a kit again.
--   - save_character_sheet and apply_level_up (patched in place) refuse a Player's change of
--     build.classKey or build.backgroundKey while a granted kit exists for the character:
--     Starting kit granted (P0001). The DM may change them; after a DM undo the Player may too.
--   - export_my_data gains 'starting_kits': the kits the account owns, gave or undid (capped).
--
-- Errors (claim), in this order: Forbidden (42501: signed out, cannot play the character);
-- Character unavailable (42501: not in this campaign, archived); Sheet incomplete (P0001);
-- Invalid request (22023: no request id) and Request mismatch (22023: the id was used with another
-- payload, account or campaign); Already granted (P0001: a granted kit, or for a Player any kit
-- of that character, undone included); Not a new character (P0001, Player: any inventory event or
-- gold movement); Starting kit limit (P0001, Player: four kits of that account in the campaign,
-- deleted and archived characters included); No starting kit (P0001); Invalid request (22023: the
-- choice's shape, an option the kit lacks, a pick outside its line); Invalid kit (P0001: data over
-- the caps). Undo: Forbidden (42501: not the campaign's DM), Invalid request, Request mismatch,
-- Already undone (P0001).
--
-- Actor matrix.
--   anon: no execution of any function here; no access to starting_kits.
--   outsider, inactive member, DM of another campaign: Forbidden on the three RPCs.
--   Player: preview; claim for their own characters, once each, with the guards above; never undo.
--   active DM of the campaign (also through admin access): preview, claim for any character of
--     the campaign without the Player guards, undo.
--
-- Idempotency and races. Claim and undo take the campaign row lock, replay through
-- private.campaign_requests (same account, campaign and payload) and refuse an id already used as
-- a kit or a gold group. Their inventory events carry ids derived from the request id.
--
-- Account deletion. starting_kits.owner_id, granted_by and undone_by are set null when the Auth user
-- is deleted. delete_my_account clears granted_by and undone_by in production and in PRE, but keeps
-- owner_id, so a PRE account deletion (whose shared Auth user survives) does not reset the four-kit
-- cap, as the join code limits do. The rows go with their campaign.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists; a PRE
-- missing a helper these functions call stops the migration.
--
-- Recovery. Nothing existing is deleted; no row is rewritten. To undo: drop the three RPCs, the
-- helpers and starting_kits (and inventory_events.kit_id), restore the gold_movements kind check
-- without 'starting' (only if no such row exists), and apply again move_gold from
-- 20270108120000_gold_journal.sql, take_pack_item from 20270211120000_campaign_ready_to_play.sql,
-- equip_item from 20261031120000_inventory_equipment.sql and get_economy_snapshot from
-- 20270109120000_market_events.sql, list_gold_movements from 20270108120000_gold_journal.sql (drop
-- the five-argument form) and save_character_sheet and apply_level_up without the added guard;
-- remove the starting_kits statements from delete_my_account and the section from export_my_data.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table if not exists public.starting_kits (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid,
  owner_id uuid references auth.users(id) on delete set null,
  class_key text check (class_key is null or char_length(class_key) <= 100),
  background_key text check (background_key is null or char_length(background_key) <= 100),
  choice jsonb not null check (jsonb_typeof(choice) = 'object' and octet_length(choice::text) <= 4096),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 80),
  missing jsonb not null default '[]'::jsonb
    check (jsonb_typeof(missing) = 'array' and jsonb_array_length(missing) <= 80),
  gold numeric(12,2) not null default 0 check (gold between 0 and 2000),
  status text not null default 'granted' check (status in ('granted', 'undone')),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  undone_by uuid references auth.users(id) on delete set null,
  undone_at timestamptz,
  undo jsonb check (undo is null or jsonb_typeof(undo) = 'object'),
  unique (campaign_id, id),
  check ((status = 'undone') = (undone_at is not null)),
  foreign key (campaign_id, character_id) references public.characters(campaign_id, id)
    on delete set null (character_id)
);
-- One kit in force per character; undone ones stay to count and to explain.
create unique index if not exists starting_kits_granted on public.starting_kits (character_id)
  where status = 'granted';
create index if not exists starting_kits_character on public.starting_kits (campaign_id, character_id);
create index if not exists starting_kits_owner on public.starting_kits (campaign_id, owner_id);
create index if not exists starting_kits_owner_id on public.starting_kits (owner_id);
create index if not exists starting_kits_granted_by on public.starting_kits (granted_by);
create index if not exists starting_kits_undone_by on public.starting_kits (undone_by);
alter table public.starting_kits enable row level security;
revoke all on public.starting_kits from public, anon, authenticated;
comment on table public.starting_kits is
  'RYT-247 starting kits given to characters. No client grants: preview_starting_kit, claim_starting_kit and undo_starting_kit only.';

alter table public.inventory_events add column if not exists kit_id uuid;
alter table public.inventory_events drop constraint if exists inventory_events_kit_fkey;
alter table public.inventory_events add constraint inventory_events_kit_fkey foreign key (campaign_id, kit_id)
  references public.starting_kits(campaign_id, id) on delete set null (kit_id);
create index if not exists inventory_events_kit on public.inventory_events (campaign_id, kit_id);

do $kinds$
declare con record;
begin
  for con in select c.conname from pg_constraint c
      where c.conrelid = 'public.gold_movements'::regclass and c.contype = 'c'
        and pg_get_constraintdef(c.oid) like '%unattributed%' loop
    execute format('alter table public.gold_movements drop constraint %I', con.conname);
  end loop;
end;
$kinds$;
alter table public.gold_movements add constraint gold_movements_kind_check check (kind in ('purchase', 'sale',
  'revert', 'trade', 'manual', 'award', 'charge', 'loot', 'undo', 'opening', 'unattributed', 'starting'));

/** Changes a purse by delta and journals it. Replaces 20270108120000_gold_journal.sql: adds 'starting'. */
create or replace function private.move_gold(target_campaign uuid, target_character uuid, delta numeric,
  movement_kind text, ref jsonb) returns numeric
language plpgsql security definer set search_path = '' as $fn$
declare balance numeric; new_revision bigint;
begin
  if movement_kind is null or movement_kind not in ('purchase', 'sale', 'revert', 'trade', 'manual', 'award',
      'charge', 'loot', 'undo', 'unattributed', 'starting') then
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

/** The journal (DM), newest first, as in 20270108120000_gold_journal.sql. A 'starting' row reads as
 * 'manual' unless the caller passes with_starting, so clients that know only the older kinds keep
 * parsing it. */
drop function if exists public.list_gold_movements(uuid, uuid, timestamptz, integer);
create or replace function public.list_gold_movements(target_campaign uuid, target_character uuid default null,
  before_at timestamptz default null, max_rows integer default 50, with_starting boolean default false) returns jsonb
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
        'character_name', c.name, 'delta', g.delta, 'balance_after', g.balance_after,
        'kind', case when g.kind = 'starting' and not coalesce(with_starting, false) then 'manual' else g.kind end,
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

/** The storeroom item of a pack reference, brought in from the campaign's item packs when it is not
 * there yet ({definition_id, created}); null when it is archived or no pack offers it. */
create or replace function private.pack_item_definition(target_campaign uuid, target_reference text)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare definition public.item_definitions; entry record; draft jsonb;
begin
  select * into definition from public.item_definitions d
    where d.campaign_id = target_campaign and d.basic_key = target_reference for update;
  if definition.id is not null then
    if definition.archived then return null; end if;
    return jsonb_build_object('definition_id', definition.id, 'created', false);
  end if;
  select * into entry from private.takeable_pack_items(target_campaign) t where t.reference = target_reference;
  if entry.reference is null then return null; end if;
  begin
    draft := private.pack_entry_draft(entry.name_en, entry.name_es, entry.data, 'es');
  exception when invalid_parameter_value then
    return null;
  end;
  insert into public.item_definitions(campaign_id, name, category, icon, rarity, weight_lb, value_gp,
    description, translations, slot_kind, properties, origin, basic_key, created_by)
  values (target_campaign, draft ->> 'name', draft ->> 'category', draft ->> 'icon', draft ->> 'rarity',
    (draft ->> 'weight_lb')::numeric, (draft ->> 'value_gp')::numeric, draft ->> 'description',
    draft -> 'translations', draft ->> 'slot_kind', draft -> 'properties', 'srd', entry.reference, auth.uid())
  returning * into definition;
  return jsonb_build_object('definition_id', definition.id, 'created', true);
end;
$fn$;

/** Players take common pack items (RYT-222); the storeroom item now comes from
 * private.pack_item_definition. Replaces 20270211120000_campaign_ready_to_play.sql. */
create or replace function public.take_pack_item(target_campaign uuid, target_character uuid,
  target_pack uuid, entry_key text, amount integer, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('take_pack_item', target_campaign, target_character, target_pack,
    entry_key, amount);
  replay jsonb; entry record; found jsonb; granted jsonb;
begin
  perform 1 from public.campaigns where id = target_campaign for update;
  if target_character is null or not private.can_play_character(target_campaign, target_character)
      or not private.take_allowed(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  replay := private.inventory_begin(target_campaign, target_character, request_id, payload);
  if replay is not null then return replay; end if;
  if amount is null or amount not between 1 and 1000 then
    raise exception 'Invalid quantity' using errcode = '22023'; end if;
  if not exists (select 1 from public.characters c where c.campaign_id = target_campaign
      and c.id = target_character and c.archived_at is null) then
    raise exception 'Character unavailable' using errcode = '42501'; end if;
  select * into entry from private.takeable_pack_items(target_campaign) t
    where t.pack_id = target_pack and t.entry_key = take_pack_item.entry_key;
  if entry.reference is null then raise exception 'Item unavailable' using errcode = '42501'; end if;
  found := private.pack_item_definition(target_campaign, entry.reference);
  if found is null then raise exception 'Item unavailable' using errcode = '42501'; end if;
  granted := private.grant_units(target_campaign, target_character, (found ->> 'definition_id')::uuid, amount,
    case when private.is_campaign_dm(target_campaign) then 'dm' else 'player' end, request_id);
  return private.inventory_finish(request_id, payload, jsonb_build_object(
    'definition_id', (found ->> 'definition_id')::uuid, 'created', (found ->> 'created')::boolean,
    'item_id', granted ->> 'item_id', 'event_id', granted ->> 'event_id', 'quantity', amount));
end;
$fn$;

/** Equips one unit of a stack in a slot and records the event: {item_id, event_id, revision}, or
 * {error} (Not equippable, Wrong slot, Slot occupied) without a change. No AC recompute. */
create or replace function private.equip_stack(target_campaign uuid, target_item uuid, target_slot text,
  event_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare stack public.inventory_items; equipped public.inventory_items; kind text; before jsonb;
  allowed boolean; event_id uuid;
begin
  select * into stack from public.inventory_items i
    where i.campaign_id = target_campaign and i.id = target_item for update;
  if stack.id is null or stack.quantity < 1 or stack.equipped_slot is not null then
    return jsonb_build_object('error', 'Not equippable'); end if;
  select d.slot_kind into kind from public.item_definitions d
    where d.campaign_id = stack.campaign_id and d.id = stack.definition_id;
  allowed := case kind
    when 'ring' then target_slot in ('ring_1', 'ring_2')
    when 'one_hand' then target_slot in ('main_hand', 'off_hand')
    when 'two_hands' then target_slot = 'main_hand'
    when 'shield' then target_slot = 'off_hand'
    when 'none' then false
    else target_slot = kind end;
  if not coalesce(allowed, false) then return jsonb_build_object('error', 'Wrong slot'); end if;
  if exists (select 1 from public.inventory_items i
      where i.character_id = stack.character_id and i.equipped_slot = target_slot) then
    return jsonb_build_object('error', 'Slot occupied'); end if;
  -- A two-handed weapon needs a free off hand; nothing goes in the off hand beside one.
  if kind = 'two_hands' and exists (select 1 from public.inventory_items i
      where i.character_id = stack.character_id and i.equipped_slot = 'off_hand') then
    return jsonb_build_object('error', 'Slot occupied'); end if;
  if target_slot = 'off_hand' and exists (select 1 from public.inventory_items i join public.item_definitions d
      on d.campaign_id = i.campaign_id and d.id = i.definition_id
      where i.character_id = stack.character_id and i.equipped_slot = 'main_hand' and d.slot_kind = 'two_hands') then
    return jsonb_build_object('error', 'Slot occupied'); end if;
  before := private.item_snapshot(stack);
  if stack.quantity = 1 then
    update public.inventory_items set equipped_slot = target_slot, revision = revision + 1
      where id = stack.id returning * into equipped;
  else
    update public.inventory_items set quantity = quantity - 1, revision = revision + 1 where id = stack.id;
    insert into public.inventory_items(campaign_id, character_id, definition_id, quantity, equipped_slot, source, notes)
      values (stack.campaign_id, stack.character_id, stack.definition_id, 1, target_slot, stack.source, stack.notes)
      returning * into equipped;
  end if;
  insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
    before_value, after_value, request_id)
    values (stack.campaign_id, stack.character_id, equipped.id, auth.uid(), 'equip', 0,
      before, private.item_snapshot(equipped), event_request) returning id into event_id;
  return jsonb_build_object('item_id', equipped.id, 'event_id', event_id, 'revision', equipped.revision);
end;
$fn$;

/** Equipping takes one unit into its own stack row. Replaces 20261031120000_inventory_equipment.sql;
 * the equip itself is private.equip_stack. */
create or replace function public.equip_item(target_campaign uuid, target_item uuid, expected_revision bigint,
  target_slot text, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('equip', target_campaign, target_item, expected_revision, target_slot);
  replay jsonb; stack public.inventory_items; result jsonb;
begin
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item;
  replay := private.inventory_begin(target_campaign, stack.character_id, request_id, payload);
  if replay is not null then return replay; end if;
  select * into stack from public.inventory_items where id = target_item for update;
  if stack.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  result := private.equip_stack(stack.campaign_id, stack.id, target_slot, request_id);
  if result ? 'error' then
    raise exception using message = result ->> 'error',
      errcode = case result ->> 'error' when 'Slot occupied' then 'P0001' else '22023' end;
  end if;
  perform private.recompute_armor_class(stack.campaign_id, stack.character_id);
  return private.inventory_finish(request_id, payload, result);
end;
$fn$;

/** The entry of an SRD class or background at the campaign's pinned version, when the classes
 * category is enabled and the entry is not hidden: {name_en, name_es, start}; null otherwise. */
create or replace function private.starting_kit_entry(target_campaign uuid, entry_kind text, entry_key text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare srd uuid := private.content_srd_pack(); pinned integer; found jsonb;
begin
  if srd is null or entry_key is null or entry_key = '' or entry_kind not in ('class', 'background') then
    return null; end if;
  select c.version into pinned from public.campaign_content c
   where c.campaign_id = target_campaign and c.pack_id = srd and c.category = 'classes' and c.enabled;
  if pinned is null or exists (select 1 from public.campaign_content_hidden h
      where h.campaign_id = target_campaign and h.pack_id = srd and h.category = 'classes'
        and h.kind = entry_kind and h.key = entry_key) then
    return null; end if;
  select jsonb_build_object('name_en', a.name_en, 'name_es', a.name_es, 'start', a.data #> '{index,start}')
    into found
    from private.content_at(srd, 'classes', pinned) a where a.kind = entry_kind and a.key = entry_key;
  if found is null or jsonb_typeof(found -> 'start') is distinct from 'object' then return null; end if;
  return found;
end;
$fn$;

/** One option of a kit with the picks ({lineId: ref}; a missing pick is the default):
 * {option, gold, items: [{line, ref, qty, equip}]}. Invalid request (22023) for an option the kit
 * lacks or a bad pick; Invalid kit (P0001) for data outside the shape or the caps. */
create or replace function private.starting_kit_option(start jsonb, option_id text, picks jsonb)
returns jsonb
language plpgsql immutable set search_path = '' as $fn$
declare opt jsonb; line jsonb; lines jsonb := '[]'::jsonb; pick text; amount numeric; qty numeric;
  ids text[] := '{}';
begin
  if picks is null or jsonb_typeof(picks) = 'null' then picks := '{}'::jsonb; end if;
  if jsonb_typeof(picks) <> 'object' then raise exception 'Invalid request' using errcode = '22023'; end if;
  if jsonb_typeof(start -> 'options') is distinct from 'array' or jsonb_array_length(start -> 'options') > 3
      or exists (select 1 from jsonb_array_elements(start -> 'options') o
        where jsonb_typeof(o) <> 'object' or coalesce(o ->> 'id', '') not in ('A', 'B', 'C'))
      or (select count(distinct o ->> 'id') from jsonb_array_elements(start -> 'options') o)
        <> jsonb_array_length(start -> 'options') then
    raise exception 'Invalid kit' using errcode = 'P0001'; end if;
  select o into opt from jsonb_array_elements(start -> 'options') o where o ->> 'id' = option_id;
  if opt is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  if jsonb_typeof(opt -> 'gold') is distinct from 'number' or jsonb_typeof(opt -> 'items') is distinct from 'array'
      or jsonb_array_length(opt -> 'items') > 40 then
    raise exception 'Invalid kit' using errcode = 'P0001'; end if;
  amount := (opt ->> 'gold')::numeric;
  if amount not between 0 and 1000 or amount <> round(amount, 2) then
    raise exception 'Invalid kit' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_each(picks) p
      where jsonb_typeof(p.value) <> 'string' or not exists (select 1 from jsonb_array_elements(opt -> 'items') l
        where jsonb_typeof(l) = 'object' and l ->> 'id' = p.key and jsonb_typeof(l -> 'choose') = 'array')) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  for line in select l from jsonb_array_elements(opt -> 'items') l loop
    if jsonb_typeof(line) <> 'object' or jsonb_typeof(line -> 'id') is distinct from 'string'
        or char_length(line ->> 'id') not between 1 and 40 or line ->> 'id' = any(ids)
        or jsonb_typeof(line -> 'qty') is distinct from 'number' then
      raise exception 'Invalid kit' using errcode = 'P0001'; end if;
    qty := (line ->> 'qty')::numeric;
    if qty not between 1 and 100 or qty <> trunc(qty) then
      raise exception 'Invalid kit' using errcode = 'P0001'; end if;
    ids := ids || (line ->> 'id');
    if jsonb_typeof(line -> 'choose') = 'array' then
      if jsonb_array_length(line -> 'choose') not between 1 and 40
          or exists (select 1 from jsonb_array_elements(line -> 'choose') r
            where jsonb_typeof(r) <> 'string' or char_length(r #>> '{}') not between 1 and 100)
          or jsonb_typeof(line -> 'default') is distinct from 'string'
          or not (line -> 'choose') ? (line ->> 'default') then
        raise exception 'Invalid kit' using errcode = 'P0001'; end if;
      pick := coalesce(picks ->> (line ->> 'id'), line ->> 'default');
      if not (line -> 'choose') ? pick then raise exception 'Invalid request' using errcode = '22023'; end if;
      lines := lines || jsonb_build_array(jsonb_build_object('line', line ->> 'id', 'ref', pick,
        'qty', qty::integer, 'equip', null));
    elsif jsonb_typeof(line -> 'ref') = 'string' and char_length(line ->> 'ref') between 1 and 100
        and (not line ? 'equip' or coalesce(line ->> 'equip', '') in ('body', 'main_hand', 'off_hand')) then
      lines := lines || jsonb_build_array(jsonb_build_object('line', line ->> 'id', 'ref', line ->> 'ref',
        'qty', qty::integer, 'equip', line ->> 'equip'));
    else
      raise exception 'Invalid kit' using errcode = 'P0001';
    end if;
  end loop;
  return jsonb_build_object('option', option_id, 'gold', amount, 'items', lines);
end;
$fn$;

/** Of these references, those a kit would give: in the storeroom and not archived, or not there yet
 * and brought in by private.pack_item_definition. */
create or replace function private.starting_kit_ready(target_campaign uuid, refs text[]) returns text[]
language plpgsql stable security definer set search_path = '' as $fn$
declare ready text[];
begin
  with wanted as (select distinct r from unnest(refs) r where r ~ '^[a-z][A-Za-z0-9_-]{0,79}$'),
       stored as (select d.basic_key, d.archived from public.item_definitions d
                   where d.campaign_id = target_campaign and d.basic_key in (select r from wanted)),
       offered as materialized (select t.reference from private.takeable_pack_items(target_campaign) t
                   where t.reference in (select r from wanted)
                     and private.pack_entry_valid(t.name_en, t.name_es, t.data))
  select coalesce(array_agg(w.r order by w.r), '{}') into ready from wanted w
   where exists (select 1 from stored s where s.basic_key = w.r and not s.archived)
      or (not exists (select 1 from stored s where s.basic_key = w.r)
        and exists (select 1 from offered o where o.reference = w.r));
  return ready;
end;
$fn$;

/** A kit as the preview shows it: its valid options, each line with `available`. */
create or replace function private.starting_kit_view(start jsonb, ready text[]) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
declare opt jsonb; options jsonb := '[]'::jsonb;
begin
  if start is null then return null; end if;
  for opt in select o from jsonb_array_elements(case when jsonb_typeof(start -> 'options') = 'array'
      then start -> 'options' else '[]'::jsonb end) o loop
    begin
      perform private.starting_kit_option(start, opt ->> 'id', '{}'::jsonb);
    exception when invalid_parameter_value or raise_exception then
      continue;
    end;
    options := options || jsonb_build_array(jsonb_build_object('id', opt ->> 'id',
      'gold', (opt ->> 'gold')::numeric,
      'items', (select coalesce(jsonb_agg(case when jsonb_typeof(y.l -> 'choose') = 'array'
          then y.l || jsonb_build_object('available', (y.l ->> 'default') = any(ready),
            'available_refs', (select coalesce(jsonb_agg(x.r order by x.n), '[]'::jsonb)
              from jsonb_array_elements_text(y.l -> 'choose') with ordinality x(r, n) where x.r = any(ready)))
          else y.l || jsonb_build_object('available', (y.l ->> 'ref') = any(ready)) end order by y.n), '[]'::jsonb)
        from jsonb_array_elements(opt -> 'items') with ordinality y(l, n))));
  end loop;
  if jsonb_array_length(options) = 0 then return null; end if;
  return jsonb_build_object('options', options);
end;
$fn$;

/** The starting kits of a class and a background in this campaign, for the creation screens. */
create or replace function public.preview_starting_kit(target_campaign uuid, class_key text, background_key text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare class_entry jsonb; background_entry jsonb; refs text[];
begin
  if auth.uid() is null or target_campaign is null or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if char_length(class_key) > 100 or char_length(background_key) > 100 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  class_entry := private.starting_kit_entry(target_campaign, 'class', class_key);
  background_entry := private.starting_kit_entry(target_campaign, 'background', background_key);
  -- Every reference a line names, as a ref or among its choices.
  select coalesce(array_agg(distinct x.r), '{}') into refs
    from (values (class_entry -> 'start'), (background_entry -> 'start')) v(s)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(v.s -> 'options') = 'array'
      then v.s -> 'options' else '[]'::jsonb end) o
    cross join lateral jsonb_array_elements(case when jsonb_typeof(o -> 'items') = 'array'
      then o -> 'items' else '[]'::jsonb end) l
    cross join lateral (select l ->> 'ref' where jsonb_typeof(l -> 'ref') = 'string'
      union all
      select c from jsonb_array_elements_text(case when jsonb_typeof(l -> 'choose') = 'array'
        then l -> 'choose' else '[]'::jsonb end) c) x(r)
   where x.r is not null;
  refs := private.starting_kit_ready(target_campaign, refs);
  return jsonb_build_object('class', private.starting_kit_view(class_entry -> 'start', refs),
    'background', private.starting_kit_view(background_entry -> 'start', refs));
end;
$fn$;

/** Gives a character its starting kit, once (see the header for the checks and the result). */
create or replace function public.claim_starting_kit(target_campaign uuid, target_character uuid, choice jsonb,
  request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); dm boolean; payload jsonb; prior private.campaign_requests;
  ch public.characters; sheet public.character_sheets; build_class text; build_background text;
  class_entry jsonb; background_entry jsonb; class_kit jsonb; background_kit jsonb; picks jsonb;
  side text; line jsonb; found jsonb; granted jsonb; given jsonb := '[]'::jsonb; absent jsonb := '[]'::jsonb;
  worn text[] := '{}'; slot text; equip_result jsonb; kit_gold numeric := 0; kit_reason text;
  n integer := 0; result jsonb;
begin
  if viewer is null or target_campaign is null or target_character is null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.can_play_character(target_campaign, target_character) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  dm := private.is_campaign_dm(target_campaign);
  select * into ch from public.characters c where c.campaign_id = target_campaign and c.id = target_character;
  if ch.id is null or ch.archived_at is not null then
    raise exception 'Character unavailable' using errcode = '42501'; end if;
  select * into sheet from public.character_sheets s
    where s.campaign_id = target_campaign and s.character_id = target_character for update;
  if sheet.status is distinct from 'complete' then
    raise exception 'Sheet incomplete' using errcode = 'P0001'; end if;

  if claim_starting_kit.request_id is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  payload := jsonb_build_array('claim_starting_kit', target_campaign, target_character, choice);
  select * into prior from private.campaign_requests r where r.request_id = claim_starting_kit.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.campaign_id <> target_campaign or prior.payload <> payload then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;
  if exists (select 1 from public.starting_kits k where k.id = claim_starting_kit.request_id)
      or exists (select 1 from public.gold_movements g where g.group_id = claim_starting_kit.request_id) then
    raise exception 'Request mismatch' using errcode = '22023'; end if;

  if exists (select 1 from public.starting_kits k where k.campaign_id = target_campaign
      and k.character_id = target_character and (k.status = 'granted' or not dm)) then
    raise exception 'Already granted' using errcode = 'P0001'; end if;
  if not dm and (exists (select 1 from public.inventory_events e
        where e.campaign_id = target_campaign and e.character_id = target_character)
      or exists (select 1 from public.gold_movements g
        where g.campaign_id = target_campaign and g.character_id = target_character)) then
    raise exception 'Not a new character' using errcode = 'P0001'; end if;
  if not dm and (select count(*) from public.starting_kits k
      where k.campaign_id = target_campaign and k.owner_id = ch.user_id) >= 4 then
    raise exception 'Starting kit limit' using errcode = 'P0001'; end if;

  build_class := case when jsonb_typeof(sheet.build -> 'classKey') = 'string' then sheet.build ->> 'classKey' end;
  build_background := case when jsonb_typeof(sheet.build -> 'backgroundKey') = 'string'
    then sheet.build ->> 'backgroundKey' end;
  class_entry := private.starting_kit_entry(target_campaign, 'class', build_class);
  background_entry := private.starting_kit_entry(target_campaign, 'background', build_background);
  if class_entry is null and background_entry is null then
    raise exception 'No starting kit' using errcode = 'P0001'; end if;

  if jsonb_typeof(choice) is distinct from 'object' or octet_length(choice::text) > 4096
      or exists (select 1 from jsonb_object_keys(choice) k where k not in ('class_option', 'background_option', 'picks'))
      or coalesce(jsonb_typeof(choice -> 'class_option'), 'null') not in ('null', 'string')
      or coalesce(jsonb_typeof(choice -> 'background_option'), 'null') not in ('null', 'string')
      or coalesce(jsonb_typeof(choice -> 'picks'), 'null') not in ('null', 'object') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  picks := case when jsonb_typeof(choice -> 'picks') = 'object' then choice -> 'picks' else '{}'::jsonb end;
  if exists (select 1 from jsonb_object_keys(picks) k where k not in ('class', 'background'))
      or coalesce(jsonb_typeof(picks -> 'class'), 'null') not in ('null', 'object')
      or coalesce(jsonb_typeof(picks -> 'background'), 'null') not in ('null', 'object') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  -- A side without a kit takes no option and no pick; a side with one needs its option.
  if (class_entry is null and (choice ->> 'class_option' is not null
        or jsonb_typeof(picks -> 'class') = 'object' and picks -> 'class' <> '{}'::jsonb))
      or (background_entry is null and (choice ->> 'background_option' is not null
        or jsonb_typeof(picks -> 'background') = 'object' and picks -> 'background' <> '{}'::jsonb)) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if class_entry is not null then
    class_kit := private.starting_kit_option(class_entry -> 'start', choice ->> 'class_option', picks -> 'class');
  end if;
  if background_entry is not null then
    background_kit := private.starting_kit_option(background_entry -> 'start', choice ->> 'background_option',
      picks -> 'background');
  end if;

  insert into public.starting_kits (id, campaign_id, character_id, owner_id, class_key, background_key, choice,
      granted_by)
    values (claim_starting_kit.request_id, target_campaign, target_character, ch.user_id, build_class,
      build_background, choice, viewer);
  for side, line in select s.side, l from (values ('class', class_kit, 1), ('background', background_kit, 2))
        s(side, kit, o)
      cross join lateral jsonb_array_elements(coalesce(s.kit -> 'items', '[]'::jsonb)) with ordinality x(l, p)
      order by s.o, x.p loop
    n := n + 1;
    -- item_definitions_basic_key_check refuses other references: the line cannot be given.
    found := case when line ->> 'ref' ~ '^[a-z][A-Za-z0-9_-]{0,79}$'
      then private.pack_item_definition(target_campaign, line ->> 'ref') end;
    if found is null then
      absent := absent || jsonb_build_array(jsonb_build_object('side', side, 'line', line ->> 'line',
        'ref', line ->> 'ref', 'qty', (line ->> 'qty')::integer));
      continue;
    end if;
    granted := private.grant_units(target_campaign, target_character, (found ->> 'definition_id')::uuid,
      (line ->> 'qty')::integer, 'player', md5(claim_starting_kit.request_id::text || ':' || n)::uuid);
    update public.inventory_events e set kit_id = claim_starting_kit.request_id
      where e.id = (granted ->> 'event_id')::uuid;
    given := given || jsonb_build_array(jsonb_build_object('side', side, 'line', line ->> 'line',
      'ref', line ->> 'ref', 'qty', (line ->> 'qty')::integer, 'definition_id', found ->> 'definition_id',
      'item_id', granted ->> 'item_id', 'equip', line ->> 'equip', 'grant_event', granted ->> 'event_id'));
  end loop;

  -- Armour first, then the shield, then the weapon: a two-handed weapon beside a shield stays packed.
  foreach slot in array array['body', 'off_hand', 'main_hand'] loop
    select g into line from jsonb_array_elements(given) with ordinality x(g, p)
      where g ->> 'equip' = slot order by p limit 1;
    if line is null then continue; end if;
    n := n + 1;
    equip_result := private.equip_stack(target_campaign, (line ->> 'item_id')::uuid, slot,
      md5(claim_starting_kit.request_id::text || ':' || n)::uuid);
    if not equip_result ? 'error' then
      update public.inventory_events e set kit_id = claim_starting_kit.request_id
        where e.id = (equip_result ->> 'event_id')::uuid;
      worn := worn || ((line ->> 'side') || ':' || (line ->> 'line'));
    end if;
    line := null;
  end loop;
  perform private.recompute_armor_class(target_campaign, target_character);

  kit_gold := coalesce((class_kit ->> 'gold')::numeric, 0) + coalesce((background_kit ->> 'gold')::numeric, 0);
  kit_reason := left(concat_ws(' · ',
    coalesce(nullif(class_entry ->> 'name_es', ''), class_entry ->> 'name_en'),
    coalesce(nullif(background_entry ->> 'name_es', ''), background_entry ->> 'name_en')), 200);
  if kit_gold > 0 then
    perform private.move_gold(target_campaign, target_character, kit_gold, 'starting',
      jsonb_build_object('group_id', claim_starting_kit.request_id, 'reason', kit_reason));
  end if;

  select coalesce(jsonb_agg((g - 'grant_event')
      || jsonb_build_object('equipped', (g ->> 'side') || ':' || (g ->> 'line') = any(worn)) order by p), '[]'::jsonb)
    into given from jsonb_array_elements(given) with ordinality x(g, p);
  update public.starting_kits k set items = given, missing = absent, gold = kit_gold
    where k.id = claim_starting_kit.request_id;
  result := jsonb_build_object('kit_id', claim_starting_kit.request_id, 'character_id', target_character,
    'status', 'granted', 'class_option', class_kit ->> 'option', 'background_option', background_kit ->> 'option',
    'items', given, 'missing', absent, 'gold', kit_gold,
    'armor_class', (select s.armor_class from public.character_sheets s
      where s.campaign_id = target_campaign and s.character_id = target_character));
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (claim_starting_kit.request_id, target_campaign, viewer, payload, result);
  return result;
end;
$fn$;

/** The DM takes back a character's starting kit: what is left of its items and gold (see the header). */
create or replace function public.undo_starting_kit(target_campaign uuid, target_character uuid, request_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); payload jsonb; prior private.campaign_requests; kit public.starting_kits;
  ev public.inventory_events; stack public.inventory_items; merged public.inventory_items; def uuid;
  need integer; loose integer; took integer; part integer; first_take boolean; before jsonb; event_id uuid;
  back jsonb := '[]'::jsonb; gone jsonb := '[]'::jsonb; balance numeric; gold_back numeric := 0;
  n integer := 0; result jsonb; kit_stacks uuid[];
begin
  if viewer is null or target_campaign is null or target_character is null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.is_campaign_dm(target_campaign) then raise exception 'Forbidden' using errcode = '42501'; end if;
  if undo_starting_kit.request_id is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  payload := jsonb_build_array('undo_starting_kit', target_campaign, target_character);
  select * into prior from private.campaign_requests r where r.request_id = undo_starting_kit.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.campaign_id <> target_campaign or prior.payload <> payload then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;
  if exists (select 1 from public.starting_kits k where k.id = undo_starting_kit.request_id)
      or exists (select 1 from public.gold_movements g where g.group_id = undo_starting_kit.request_id) then
    raise exception 'Request mismatch' using errcode = '22023'; end if;
  select * into kit from public.starting_kits k
    where k.campaign_id = target_campaign and k.character_id = target_character and k.status = 'granted' for update;
  if kit.id is null then
    if exists (select 1 from public.starting_kits k
        where k.campaign_id = target_campaign and k.character_id = target_character) then
      raise exception 'Already undone' using errcode = 'P0001'; end if;
    raise exception 'Invalid request' using errcode = '22023';
  end if;

  -- Only the stacks the kit filled or wore, and those its worn units were unequipped into, are the
  -- kit's: other 'player' stacks of the same item stay. Units within one stack are interchangeable.
  select coalesce(array_agg(distinct e.item_id), '{}') into kit_stacks from public.inventory_events e
    where e.campaign_id = target_campaign and e.kit_id = kit.id and e.kind in ('grant', 'equip');
  kit_stacks := kit_stacks || coalesce((select array_agg(distinct (u.after_value ->> 'merged_into')::uuid)
    from public.inventory_events u
    where u.campaign_id = target_campaign and u.character_id = target_character and u.kind = 'unequip'
      and u.item_id = any(kit_stacks) and u.after_value ? 'merged_into'), '{}');

  -- Each grant of the kit not undone already: loose units first, then what is worn.
  for ev in select * from public.inventory_events e
      where e.campaign_id = target_campaign and e.character_id = target_character and e.kit_id = kit.id
        and e.kind = 'grant' and e.undone_by is null
      order by e.created_at, e.id for update loop
    def := (ev.after_value ->> 'definition_id')::uuid;
    need := ev.quantity_delta;
    select coalesce(sum(i.quantity), 0) into loose from public.inventory_items i
      where i.campaign_id = target_campaign and i.character_id = target_character and i.definition_id = def
        and i.source = 'player' and i.equipped_slot is null and i.id = any(kit_stacks);
    for stack in select * from public.inventory_items i
        where i.campaign_id = target_campaign and i.character_id = target_character and i.definition_id = def
          and i.source = 'player' and i.equipped_slot is not null and i.id = any(kit_stacks)
        order by i.created_at desc, i.id for update loop
      exit when loose >= need;
      before := private.item_snapshot(stack);
      merged := null;
      select * into merged from public.inventory_items i
        where i.character_id = stack.character_id and i.definition_id = stack.definition_id and i.source = 'player'
          and i.equipped_slot is null and i.id <> stack.id
        order by (i.id = any(kit_stacks)) desc, i.created_at limit 1 for update;
      if merged.id is null then
        update public.inventory_items set equipped_slot = null, revision = revision + 1
          where id = stack.id returning * into merged;
      else
        update public.inventory_items set quantity = quantity + 1, revision = revision + 1
          where id = merged.id returning * into merged;
        update public.inventory_items set quantity = 0, equipped_slot = null, revision = revision + 1
          where id = stack.id;
      end if;
      n := n + 1;
      insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
        before_value, after_value, request_id, kit_id)
        values (target_campaign, target_character, stack.id, viewer, 'unequip', 0, before,
          jsonb_build_object('merged_into', merged.id) || private.item_snapshot(merged),
          md5(undo_starting_kit.request_id::text || ':' || n)::uuid, kit.id);
      kit_stacks := kit_stacks || merged.id;
      loose := loose + 1;
    end loop;
    took := 0;
    first_take := true;
    for stack in select * from public.inventory_items i
        where i.campaign_id = target_campaign and i.character_id = target_character and i.definition_id = def
          and i.source = 'player' and i.equipped_slot is null and i.quantity > 0 and i.id = any(kit_stacks)
        order by i.created_at, i.id for update loop
      exit when took >= need;
      part := least(stack.quantity, need - took);
      before := private.item_snapshot(stack);
      update public.inventory_items set quantity = quantity - part, revision = revision + 1
        where id = stack.id returning * into stack;
      n := n + 1;
      insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
        before_value, after_value, request_id, undo_of, kit_id)
        values (target_campaign, target_character, stack.id, viewer, 'undo', -part, before,
          private.item_snapshot(stack), md5(undo_starting_kit.request_id::text || ':' || n)::uuid,
          case when first_take then ev.id end, kit.id)
        returning id into event_id;
      if first_take then
        update public.inventory_events set undone_by = event_id where id = ev.id;
        first_take := false;
      end if;
      took := took + part;
    end loop;
    if took > 0 then
      back := back || jsonb_build_array(jsonb_build_object('definition_id', def, 'qty', took)); end if;
    if need > took then
      gone := gone || jsonb_build_array(jsonb_build_object('definition_id', def, 'qty', need - took)); end if;
  end loop;
  perform private.recompute_armor_class(target_campaign, target_character);

  select r.gold into balance from public.character_resources r
    where r.campaign_id = target_campaign and r.character_id = target_character for update;
  gold_back := least(kit.gold, coalesce(balance, 0));
  if gold_back > 0 then
    perform private.move_gold(target_campaign, target_character, -gold_back, 'undo',
      jsonb_build_object('group_id', undo_starting_kit.request_id, 'reverses_group', kit.id,
        'reason', (select g.reason from public.gold_movements g
          where g.campaign_id = target_campaign and g.group_id = kit.id limit 1)));
  end if;

  result := jsonb_build_object('kit_id', kit.id, 'items_back', back, 'items_gone', gone,
    'gold_back', gold_back, 'gold_short', kit.gold - gold_back);
  update public.starting_kits k set status = 'undone', undone_by = viewer, undone_at = now(), undo = result
    where k.id = kit.id;
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (undo_starting_kit.request_id, target_campaign, viewer, payload, result);
  return result;
end;
$fn$;

revoke all on function private.pack_item_definition(uuid, text),
  private.equip_stack(uuid, uuid, text, uuid), private.starting_kit_entry(uuid, text, text),
  private.starting_kit_option(jsonb, text, jsonb), private.starting_kit_ready(uuid, text[]),
  private.starting_kit_view(jsonb, text[]) from public, anon, authenticated;
revoke all on function private.move_gold(uuid, uuid, numeric, text, jsonb) from public, anon, authenticated;
revoke all on function public.list_gold_movements(uuid, uuid, timestamptz, integer, boolean) from public, anon;
grant execute on function public.list_gold_movements(uuid, uuid, timestamptz, integer, boolean) to authenticated;
revoke all on function public.preview_starting_kit(uuid, text, text),
  public.claim_starting_kit(uuid, uuid, jsonb, uuid), public.undo_starting_kit(uuid, uuid, uuid),
  public.take_pack_item(uuid, uuid, uuid, text, integer, uuid),
  public.equip_item(uuid, uuid, bigint, text, uuid) from public, anon;
grant execute on function public.preview_starting_kit(uuid, text, text),
  public.claim_starting_kit(uuid, uuid, jsonb, uuid), public.undo_starting_kit(uuid, uuid, uuid),
  public.take_pack_item(uuid, uuid, uuid, text, integer, uuid),
  public.equip_item(uuid, uuid, bigint, text, uuid) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.characters') is null
        or to_regclass('pre.character_sheets') is null
        or to_regclass('pre.character_resources') is null
        or to_regclass('pre.inventory_items') is null
        or to_regclass('pre.inventory_events') is null
        or to_regclass('pre.item_definitions') is null
        or to_regclass('pre.gold_movements') is null
        or to_regclass('pre.campaign_content') is null
        or to_regclass('pre.campaign_content_hidden') is null
        or to_regclass('pre_private.campaign_requests') is null
        or to_regprocedure('pre.take_pack_item(uuid,uuid,uuid,text,integer,uuid)') is null
        or to_regprocedure('pre.equip_item(uuid,uuid,bigint,text,uuid)') is null
        or to_regprocedure('pre_private.can_play_character(uuid,uuid)') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or to_regprocedure('pre_private.is_campaign_member(uuid)') is null
        or to_regprocedure('pre_private.take_allowed(uuid)') is null
        or to_regprocedure('pre_private.inventory_begin(uuid,uuid,uuid,jsonb)') is null
        or to_regprocedure('pre_private.inventory_finish(uuid,jsonb,jsonb)') is null
        or to_regprocedure('pre_private.item_snapshot(pre.inventory_items)') is null
        or to_regprocedure('pre_private.grant_units(uuid,uuid,uuid,integer,text,uuid)') is null
        or to_regprocedure('pre_private.recompute_armor_class(uuid,uuid)') is null
        or to_regprocedure('pre_private.content_at(uuid,text,integer)') is null
        or to_regprocedure('pre_private.content_srd_pack()') is null
        or to_regprocedure('pre_private.takeable_pack_items(uuid)') is null
        or to_regprocedure('pre_private.pack_entry_draft(text,text,jsonb,text)') is null
        or to_regprocedure('pre_private.pack_entry_valid(text,text,jsonb)') is null then
      raise exception 'Incomplete PRE starting kit prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- The economy snapshot leaves starting kits, and their undo, out of flows and the river, as it does
-- with openings, in production and in PRE.
do $snapshot$
declare env text; fn regprocedure; def text; anchor text := 'g.kind <> ''opening''';
begin
  foreach env in array array['public', 'pre'] loop
    fn := to_regprocedure(env || '.get_economy_snapshot(uuid,timestamptz)');
    if fn is null then
      if env = 'public' then raise exception 'get_economy_snapshot missing'; end if;
      continue;
    end if;
    def := pg_get_functiondef(fn);
    if strpos(def, 'g.kind <> ''starting''') > 0 then continue; end if;
    if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 3 then
      raise exception 'get_economy_snapshot changed in %: three % expected', env, anchor; end if;
    execute replace(def, anchor, format('g.kind <> ''opening'' and g.kind <> ''starting'' and not (g.kind = '
      '''undo'' and exists (select 1 from %s.gold_movements s where s.campaign_id = g.campaign_id '
      'and s.group_id = g.reverses_group and s.kind = ''starting''))', env));
  end loop;
end;
$snapshot$;

-- A Player cannot change the class or background a granted kit was read from; the DM can, and so can
-- the Player again once the DM undoes the kit. save_character_sheet and apply_level_up are patched in
-- place, production and PRE.
do $sheet$
declare env text; priv text; fn regprocedure; def text; anchor text; guard text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.starting_kits') is null then continue; end if;
    priv := case env when 'public' then 'private' else 'pre_private' end;
    anchor := 'update ' || env || '.character_sheets set level = new_level';
    guard := format('if not %1$s.is_campaign_dm(target_campaign) and exists (select 1 from %2$s.starting_kits k '
      'where k.campaign_id = target_campaign and k.character_id = target_character and k.status = ''granted'') '
      'and ((new_build -> ''classKey'') is distinct from (current.build -> ''classKey'') '
      'or (new_build -> ''backgroundKey'') is distinct from (current.build -> ''backgroundKey'')) then '
      'raise exception ''Starting kit granted'' using errcode = ''P0001''; end if;', priv, env)
      || chr(10) || '  ';
    foreach fn in array array[
        to_regprocedure(env || '.save_character_sheet(uuid,uuid,bigint,integer,integer,integer,jsonb,boolean,uuid)'),
        to_regprocedure(env || '.apply_level_up(uuid,uuid,bigint,integer,integer,jsonb,uuid)')] loop
      if fn is null then raise exception 'save_character_sheet or apply_level_up missing in %', env; end if;
      def := pg_get_functiondef(fn);
      if strpos(def, 'Starting kit granted') > 0 then continue; end if;
      if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
        raise exception '% changed: one % expected', fn, anchor; end if;
      execute replace(def, anchor, guard || anchor);
    end loop;
  end loop;
end;
$sheet$;

-- Deleting one's account clears it as the giver or undoer of starting kits, in production and in PRE.
-- owner_id stays: the four-kit cap must survive a PRE account deletion, whose shared Auth user is not
-- deleted; a real Auth deletion sets it null through the foreign key.
do $deletion$
declare env text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.starting_kits') is null then continue; end if;
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null then raise exception 'delete_my_account missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.starting_kits set granted_by') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.starting_kits set granted_by = null where granted_by = viewer; '
      'update %1$s.starting_kits set undone_by = null where undone_by = viewer; %2$s', env, anchor));
  end loop;
end;
$deletion$;

-- The account export lists the starting kits the account owns, gave or undid, production and PRE.
do $export$
declare env text; fn regprocedure; def text; anchor text := 'sections := jsonb_build_object(';
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.starting_kits') is null then continue; end if;
    fn := to_regprocedure(env || '.export_my_data()');
    if fn is null then raise exception 'export_my_data missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '''starting_kits'', coalesce(') > 0 then continue; end if;
    if strpos(def, anchor) = 0 then
      raise exception 'export_my_data changed: % not found in %', anchor, env; end if;
    execute replace(def, anchor, anchor || chr(10) || format(
      $section$    'starting_kits', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select s.granted_at k, s.id, jsonb_build_object('id', s.id, 'campaign_id', s.campaign_id,
          'character_id', s.character_id, 'class_key', s.class_key, 'background_key', s.background_key,
          'gold', s.gold, 'status', s.status, 'granted_at', s.granted_at, 'undone_at', s.undone_at,
          'owner', s.owner_id is not distinct from viewer,
          'granted_by_you', s.granted_by is not distinct from viewer,
          'undone_by_you', s.undone_by is not distinct from viewer) j
        from %1$s.starting_kits s
        where s.owner_id = viewer or s.granted_by = viewer or s.undone_by = viewer
        order by s.granted_at, s.id limit cap + 1) x), '[]'::jsonb),$section$, env));
  end loop;
end;
$export$;
