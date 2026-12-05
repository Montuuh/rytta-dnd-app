-- RYT-212: the living market (docs/economy-design.md; ADR 064; owner answers of 3 December 2026).
--
-- What.
--   - public.market_events: an event the DM starts (a siege, a fair, a shortage) that changes the
--     price of listings of chosen item categories in chosen shops by a percent (-75..300, not 0),
--     with an optional line Players read in the affected shops (never the percent). Active until
--     the DM ends it; at most 20 active and 200 in all per campaign. listing_ids are the listings
--     it covers, fixed at its start: a listing added later is outside it.
--   - public.market_listing_state: per listing under events, the price without events
--     (base_price) and the price the last event write left (event_price).
--   - Price under events: private.market_price(base, percents) = base x product(1 + percent/100),
--     exact, rounded half up to the copper once (private.price_round), at most 100000000. Events on
--     one listing multiply (+50 % and +20 % = x1.8); they are the active events whose listing_ids
--     hold the listing. Its TypeScript twin is priceUnderEvents in
--     src/shared/lib/market-pricing.ts (parity tested).
--   - public.start_market_event: for every listing in scope (shop listed, not archived; item
--     category listed), the base is taken from the current price unless the listing still holds
--     the event price (price = event_price), then the price under every active event covering it is
--     written (revision + 1 when it changes).
--   - public.end_market_event: each listing the event covered goes back to its base under the
--     events still covering it; a listing whose price is no longer the event price (edited by hand
--     through save_listing or apply_economy_fix) keeps its price and leaves the event logic. Stock,
--     visibility and access writes (orders, sales, reverts, save_listing without a price change)
--     move the revision but not the price, so they are not hand edits.
--   - public.get_shop_market_notes: the Player lines of the active events of one shop.
--   - get_economy_snapshot (still version 1) adds market_events and market_state.
--
-- Intended effects on the rest of the economy. An approval order keeps the unit price fixed at
-- checkout, so a pending order placed before or during an event completes at the price it was
-- placed with. Resale (sell_to_shop) follows the listing price, so it follows the event price too.
--
-- Actor matrix.
--   anon: no table access, no function execution.
--   outsider, inactive member, DM of another campaign: no table access; every RPC raises
--     Forbidden (42501).
--   Player: get_shop_market_notes for a shop one of their characters can see (the Player lines of
--     its active events; never the DM's event name, percent, categories or other shops); every
--     other RPC raises Forbidden.
--   active DM of the campaign, and a super admin with open admin access (private.is_campaign_dm):
--     every RPC; a shop or event of another campaign is '… unavailable' (42501).
--
-- Writes take the campaign lock and check the DM after it (private.shop_lock), need a request id
-- and replay through private.campaign_requests; another payload or account with the same id is
-- Request mismatch (22023). A payload over 4096 bytes or an invalid value is Invalid request
-- (22023); the 21st active event or the 201st event of a campaign is Quota exceeded (P0001); ending with an old revision is Stale
-- revision (P0001); ending an ended event is Invalid state (P0001).
--
-- Data. Two new tables with no client grants, RLS on and no policies. No sequences, identity
-- columns, views, generated columns or custom types (PRE ETL). Account deletion clears
-- market_events.created_by and export_my_data lists the events the account started, in
-- production and PRE.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists; a PRE
-- missing a helper these functions call stops the migration instead of being skipped silently.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table if not exists public.market_events (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80 and name = btrim(name)),
  player_line text check (player_line is null
    or (char_length(player_line) between 1 and 160 and player_line = btrim(player_line))),
  percent integer not null check (percent between -75 and 300 and percent <> 0),
  categories text[] not null check (cardinality(categories) between 1 and 9
    and categories <@ array['weapon', 'armor', 'shield', 'gear', 'consumable', 'ammo', 'tool', 'treasure', 'quest']),
  shop_ids uuid[] not null check (cardinality(shop_ids) between 1 and 100),
  status text not null default 'active' check (status in ('active', 'ended')),
  listing_ids uuid[] not null default '{}' check (cardinality(listing_ids) <= 2000),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  unique (campaign_id, id)
);
create index if not exists market_events_campaign on public.market_events (campaign_id, status, started_at);
create index if not exists market_events_created_by on public.market_events (created_by);
alter table public.market_events enable row level security;
revoke all on public.market_events from public, anon, authenticated;
comment on table public.market_events is
  'RYT-212 market events (DM only). No client grants: start_market_event, end_market_event, get_economy_snapshot and get_shop_market_notes only.';

create table if not exists public.market_listing_state (
  listing_id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  base_price numeric(12,2) not null check (base_price between 0 and 100000000),
  event_price numeric(12,2) not null check (event_price between 0 and 100000000),
  foreign key (campaign_id, listing_id) references public.shop_listings(campaign_id, id) on delete cascade
);
create index if not exists market_listing_state_campaign on public.market_listing_state (campaign_id, listing_id);
alter table public.market_listing_state enable row level security;
revoke all on public.market_listing_state from public, anon, authenticated;
comment on table public.market_listing_state is
  'RYT-212 listing prices without market events (DM only). No client grants.';

/** base x product(1 + p/100), exact, rounded half up to the copper once; at most 100000000. */
create or replace function private.market_price(base numeric, percents integer[]) returns numeric
language plpgsql stable set search_path = '' as $fn$
declare factor numeric := 1; p integer;
begin
  foreach p in array coalesce(percents, '{}') loop
    factor := factor * (100 + p) * 0.01;
  end loop;
  return least(greatest(0, private.price_round(base * factor)), 100000000);
end;
$fn$;

/** The percents of the campaign's active events covering a listing (it is in their listing_ids). */
create or replace function private.market_percents(target_campaign uuid, target_listing uuid)
returns integer[]
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return coalesce((select array_agg(e.percent order by e.started_at, e.id) from public.market_events e
    where e.campaign_id = target_campaign and e.status = 'active'
      and target_listing = any(e.listing_ids)), '{}');
end;
$fn$;

create or replace function private.market_event_json(target_event uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('id', e.id, 'name', e.name, 'player_line', e.player_line,
      'percent', e.percent, 'categories', to_jsonb(e.categories), 'shop_ids', to_jsonb(e.shop_ids),
      'status', e.status, 'listing_ids', to_jsonb(e.listing_ids), 'started_at', e.started_at,
      'ended_at', e.ended_at, 'revision', e.revision)
    from public.market_events e where e.id = target_event);
end;
$fn$;

/**
 * Starts an event (DM): payload {name, player_line?, percent, categories, shop_ids}. Returns
 * {event, changed:[{listing_id, shop_id, definition_id, before, after}]}.
 */
create or replace function public.start_market_event(target_campaign uuid, target_event uuid, payload jsonb,
  request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  request jsonb;
  new_name text;
  new_line text;
  new_percent numeric;
  new_categories text[] := '{}';
  new_shops uuid[] := '{}';
  entry jsonb;
  l record;
  state public.market_listing_state;
  base numeric;
  next_price numeric;
  covered uuid[] := '{}';
  changed jsonb := '[]'::jsonb;
  result jsonb;
begin
  if viewer is null or target_campaign is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform private.shop_lock(target_campaign, true, null);
  -- CASE fixes the order: each check only runs once the earlier ones held.
  if (case
      when start_market_event.request_id is null or target_event is null then true
      when jsonb_typeof(payload) is distinct from 'object' then true
      when octet_length(payload::text) > 4096 then true
      when exists (select 1 from jsonb_object_keys(payload) k
        where k not in ('name', 'player_line', 'percent', 'categories', 'shop_ids')) then true
      when jsonb_typeof(payload -> 'name') is distinct from 'string' then true
      when coalesce(jsonb_typeof(payload -> 'player_line'), 'null') not in ('null', 'string') then true
      when jsonb_typeof(payload -> 'percent') is distinct from 'number' then true
      when jsonb_typeof(payload -> 'categories') is distinct from 'array' then true
      when jsonb_typeof(payload -> 'shop_ids') is distinct from 'array' then true
      when jsonb_array_length(payload -> 'categories') not between 1 and 9 then true
      when jsonb_array_length(payload -> 'shop_ids') not between 1 and 100 then true
      else false end) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_name := private.check_text(payload ->> 'name', 80, false);
  new_line := nullif(private.check_text(payload ->> 'player_line', 160, true), '');
  new_percent := (payload ->> 'percent')::numeric;
  if new_percent not between -75 and 300 or new_percent = 0 or new_percent <> trunc(new_percent) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  for entry in select value from jsonb_array_elements(payload -> 'categories') loop
    if (case when jsonb_typeof(entry) is distinct from 'string' then true
        when entry #>> '{}' not in ('weapon', 'armor', 'shield', 'gear', 'consumable', 'ammo', 'tool', 'treasure',
          'quest') then true
        else entry #>> '{}' = any(new_categories) end) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    new_categories := new_categories || (entry #>> '{}');
  end loop;
  for entry in select value from jsonb_array_elements(payload -> 'shop_ids') loop
    if (case when jsonb_typeof(entry) is distinct from 'string' then true
        when entry #>> '{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then true
        else (entry #>> '{}')::uuid = any(new_shops) end) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    new_shops := new_shops || (entry #>> '{}')::uuid;
  end loop;
  select coalesce(array_agg(x order by x), '{}') into new_categories from unnest(new_categories) x;
  select coalesce(array_agg(x order by x), '{}') into new_shops from unnest(new_shops) x;
  request := jsonb_build_array('market_event_start', target_campaign, target_event,
    jsonb_build_object('name', new_name, 'player_line', new_line, 'percent', new_percent::integer,
      'categories', to_jsonb(new_categories), 'shop_ids', to_jsonb(new_shops)));
  select * into prior from private.campaign_requests r where r.request_id = start_market_event.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.campaign_id <> target_campaign or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;

  if (select count(*) from public.shops s where s.campaign_id = target_campaign and s.id = any(new_shops)
      and not s.archived) <> cardinality(new_shops) then
    raise exception 'Shop unavailable' using errcode = '42501'; end if;
  -- A client id is used once, in one campaign.
  if exists (select 1 from public.market_events e where e.id = target_event) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if (select count(*) from public.market_events e
      where e.campaign_id = target_campaign and e.status = 'active') >= 20
     or (select count(*) from public.market_events e where e.campaign_id = target_campaign) >= 200 then
    raise exception 'Quota exceeded' using errcode = 'P0001'; end if;

  -- The listings in scope now; the event covers these and no later one.
  select coalesce(array_agg(y.id order by y.id), '{}') into covered
    from (select x.id from public.shop_listings x
            join public.shops s on s.id = x.shop_id and s.campaign_id = x.campaign_id
            join public.item_definitions d on d.id = x.definition_id and d.campaign_id = x.campaign_id
           where x.campaign_id = target_campaign and x.shop_id = any(new_shops) and not x.archived
             and not s.archived and d.category = any(new_categories)
           order by x.id limit 2001
           for update of x) y;
  if cardinality(covered) > 2000 then raise exception 'Invalid request' using errcode = '22023'; end if;
  insert into public.market_events (id, campaign_id, name, player_line, percent, categories, shop_ids,
      listing_ids, created_by)
    values (target_event, target_campaign, new_name, new_line, new_percent::integer, new_categories, new_shops,
      covered, viewer);

  for l in select x.id, x.shop_id, x.definition_id, x.price from public.shop_listings x
      where x.campaign_id = target_campaign and x.id = any(covered) order by x.id loop
    select * into state from public.market_listing_state m where m.listing_id = l.id for update;
    -- A price edited by hand since the last event write becomes the new base.
    if not found or state.event_price <> l.price then
      base := l.price;
    else
      base := state.base_price;
    end if;
    next_price := private.market_price(base, private.market_percents(target_campaign, l.id));
    insert into public.market_listing_state (listing_id, campaign_id, base_price, event_price)
      values (l.id, target_campaign, base, next_price)
      on conflict (listing_id) do update set base_price = excluded.base_price,
        event_price = excluded.event_price;
    if next_price <> l.price then
      update public.shop_listings x set price = next_price, revision = x.revision + 1 where x.id = l.id;
      changed := changed || jsonb_build_array(jsonb_build_object('listing_id', l.id, 'shop_id', l.shop_id,
        'definition_id', l.definition_id, 'before', l.price, 'after', next_price));
    end if;
  end loop;
  result := jsonb_build_object('event', private.market_event_json(target_event), 'changed', changed);
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (start_market_event.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

/**
 * Ends an event (DM). Returns {event, restored:[{listing_id, shop_id, definition_id, before,
 * after}], kept:[{listing_id, shop_id, definition_id, price}]} (kept: edited by hand since).
 */
create or replace function public.end_market_event(target_campaign uuid, target_event uuid,
  expected_revision bigint, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  request jsonb;
  ev public.market_events;
  l record;
  percents integer[];
  next_price numeric;
  restored jsonb := '[]'::jsonb;
  kept jsonb := '[]'::jsonb;
  result jsonb;
begin
  if viewer is null or target_campaign is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform private.shop_lock(target_campaign, true, null);
  if end_market_event.request_id is null or target_event is null or expected_revision is null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  request := jsonb_build_array('market_event_end', target_campaign, target_event, expected_revision);
  select * into prior from private.campaign_requests r where r.request_id = end_market_event.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.campaign_id <> target_campaign or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;
  select * into ev from public.market_events e
   where e.campaign_id = target_campaign and e.id = target_event for update;
  if not found then raise exception 'Event unavailable' using errcode = '42501'; end if;
  if ev.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if ev.status <> 'active' then raise exception 'Invalid state' using errcode = 'P0001'; end if;
  update public.market_events e set status = 'ended', ended_at = now(), revision = e.revision + 1
    where e.id = target_event;

  for l in select x.id, x.shop_id, x.definition_id, x.price, x.archived, m.base_price, m.event_price
      from public.shop_listings x
      join public.market_listing_state m on m.listing_id = x.id
     where x.campaign_id = target_campaign and x.id = any(ev.listing_ids)
     order by x.id
     for update of x, m loop
    if l.archived then
      delete from public.market_listing_state m where m.listing_id = l.id;
    elsif l.price <> l.event_price then
      -- Priced by hand since the last event write: the DM's price stays.
      delete from public.market_listing_state m where m.listing_id = l.id;
      kept := kept || jsonb_build_array(jsonb_build_object('listing_id', l.id, 'shop_id', l.shop_id,
        'definition_id', l.definition_id, 'price', l.price));
    else
      percents := private.market_percents(target_campaign, l.id);
      next_price := private.market_price(l.base_price, percents);
      if next_price <> l.price then
        update public.shop_listings x set price = next_price, revision = x.revision + 1 where x.id = l.id;
        restored := restored || jsonb_build_array(jsonb_build_object('listing_id', l.id, 'shop_id', l.shop_id,
          'definition_id', l.definition_id, 'before', l.price, 'after', next_price));
      end if;
      if cardinality(percents) = 0 then
        delete from public.market_listing_state m where m.listing_id = l.id;
      else
        update public.market_listing_state m set event_price = next_price where m.listing_id = l.id;
      end if;
    end if;
  end loop;
  result := jsonb_build_object('event', private.market_event_json(target_event), 'restored', restored,
    'kept', kept);
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (end_market_event.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

/**
 * The Player lines of the active events of a shop: [{line}], oldest event first. For the
 * campaign's DM, or a member with a character that can see the shop; never the DM's event name,
 * the percent or the categories.
 */
create or replace function public.get_shop_market_notes(target_campaign uuid, target_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid();
begin
  if viewer is null or target_campaign is null or target_shop is null
      or not exists (select 1 from public.shops s where s.id = target_shop and s.campaign_id = target_campaign)
      or not (private.is_campaign_dm(target_campaign) or exists (select 1 from public.characters c
        where c.campaign_id = target_campaign and c.user_id = viewer and c.archived_at is null
          and private.can_play_character(target_campaign, c.id) and private.shop_visible(target_shop, c.id))) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('line', e.player_line) order by e.started_at, e.id)
    from public.market_events e
    where e.campaign_id = target_campaign and e.status = 'active' and e.player_line is not null
      and target_shop = any(e.shop_ids)), '[]'::jsonb);
end;
$fn$;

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
    -- Active market events and the last 10 ended ones; the prices without events of the listings.
    'market_events', coalesce((select jsonb_agg(private.market_event_json(e.id)
        order by e.status, e.started_at, e.id)
      from (select x.id, x.status, x.started_at from public.market_events x
             where x.campaign_id = target_campaign and x.status = 'active'
            union all
            (select x.id, x.status, x.started_at from public.market_events x
              where x.campaign_id = target_campaign and x.status = 'ended'
              order by x.ended_at desc, x.id desc limit 10)) e), '[]'::jsonb),
    'market_state', coalesce((select jsonb_agg(jsonb_build_object('listing_id', m.listing_id,
        'base_price', m.base_price, 'event_price', m.event_price) order by m.listing_id)
      from public.market_listing_state m
      where m.campaign_id = target_campaign and m.listing_id = any(listing_ids)), '[]'::jsonb),
    'acknowledgements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'rule', a.rule,
        'subject', a.subject, 'fingerprint', a.fingerprint, 'rules_version', a.rules_version,
        'note', a.note, 'created_at', a.created_at) order by a.created_at, a.id)
      from public.economy_acknowledgements a where a.campaign_id = target_campaign), '[]'::jsonb));
end;
$fn$;

revoke all on function private.market_price(numeric, integer[]), private.market_percents(uuid, uuid),
  private.market_event_json(uuid) from public, anon, authenticated;
revoke all on function public.start_market_event(uuid, uuid, jsonb, uuid),
  public.end_market_event(uuid, uuid, bigint, uuid), public.get_shop_market_notes(uuid, uuid) from public, anon;
grant execute on function public.start_market_event(uuid, uuid, jsonb, uuid),
  public.end_market_event(uuid, uuid, bigint, uuid), public.get_shop_market_notes(uuid, uuid) to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.shop_lock(uuid,boolean,uuid)') is null
        or to_regprocedure('pre_private.check_text(text,integer,boolean)') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or to_regprocedure('pre_private.can_play_character(uuid,uuid)') is null
        or to_regprocedure('pre_private.shop_visible(uuid,uuid)') is null
        or to_regprocedure('pre_private.price_round(numeric)') is null
        or to_regprocedure('pre_private.economy_charter_json(uuid)') is null
        or to_regprocedure('pre_private.economy_pack_prices(uuid)') is null
        or to_regprocedure('pre.get_economy_snapshot(uuid,timestamptz)') is null
        or to_regclass('pre_private.campaign_requests') is null
        or to_regclass('pre.shops') is null
        or to_regclass('pre.shop_listings') is null
        or to_regclass('pre.item_definitions') is null
        or to_regclass('pre.economy_acknowledgements') is null
        or to_regclass('pre.gold_movements') is null
        or to_regclass('pre.reward_promises') is null then
      raise exception 'Incomplete PRE market prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account clears it as the one who started market events, in production and in
-- PRE (where the shared Auth user is not deleted).
do $deletion$
declare env text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.market_events') is null then continue; end if;
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null then raise exception 'delete_my_account missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.market_events set created_by') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.market_events set created_by = null where created_by = viewer; %2$s', env, anchor));
  end loop;
end;
$deletion$;

-- The account export lists the market events the account started, in production and in PRE.
do $export$
declare env text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.market_events') is null then continue; end if;
    fn := to_regprocedure(env || '.export_my_data()');
    if fn is null then raise exception 'export_my_data missing in %', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '''market_events'', coalesce(') > 0 then continue; end if;
    -- The last section (RYT-211), whatever line endings the body was created with.
    anchor := format('(from %s\.reward_promises p where p\.created_by = viewer\s+order by p\.created_at, p\.id '
      'limit cap \+ 1\) x\), ''\[\]''::jsonb\))\);', env);
    if def !~ anchor then
      raise exception 'export_my_data changed: reward_promises section not found in %', env; end if;
    execute regexp_replace(def, anchor, '\1,' || chr(10) || format(
      $sections$    'market_events', coalesce((select jsonb_agg(x.j order by x.k, x.id) from (
        select e.started_at k, e.id, jsonb_build_object('id', e.id, 'campaign_id', e.campaign_id,
          'name', e.name, 'player_line', e.player_line, 'percent', e.percent,
          'categories', to_jsonb(e.categories), 'status', e.status, 'started_at', e.started_at,
          'ended_at', e.ended_at) j
        from %1$s.market_events e where e.created_by = viewer
        order by e.started_at, e.id limit cap + 1) x), '[]'::jsonb));$sections$, env));
  end loop;
end;
$export$;
