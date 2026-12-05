-- RYT-209: Treasury fixes in one atomic batch (docs/economy-design.md section 7.5; ADR 064).
--
-- What.
--   - public.apply_economy_fix(campaign, request id, actions): applies 1..50 typed fixes at once,
--     every one with the revision the DM saw, and returns what changed and the inverse actions
--     (Undo sends them back with a new request id). Kinds:
--       {kind:'listing', listing_id, revision, price?, stock?}     stock null = unlimited
--       {kind:'shop', shop_id, revision, resale_percent?, mode?}
--       {kind:'item', definition_id, revision, value_gp?, rarity?}  value_gp null = no value
--       {kind:'modifier', shop_id, character_id, expected_percent, percent}  0 = no modifier
--     Only the named columns change (the existing save_* RPCs replace whole records, so they are
--     not called); each changed row gets revision + 1. A modifier has no revision: the current
--     percent (0 when there is no row) must equal expected_percent.
--   - Merging look-alike items stays merge_item_definitions; it has no Undo.
--
-- Actor matrix.
--   anon: no execute.
--   outsider, inactive member, Player, DM of another campaign: Forbidden (42501), nothing written.
--   active DM of the campaign, and a super admin with open admin access (private.is_campaign_dm
--     through private.shop_lock): applies fixes to rows of that campaign only; a row of another
--     campaign, an archived shop, listing, item or character is '… unavailable' (42501).
--
-- Order of work. Campaign lock and DM check (shop_lock), idempotency through
-- private.campaign_requests (same id and payload replays; another payload or account is Request
-- mismatch, 22023), validation of every action before any write (unknown kind or key, missing
-- field, a target named twice, more than 50 actions or 32000 bytes: Invalid request, 22023;
-- amounts through private.money_value up to 100000000 gp), then the rows are locked in a stable
-- order (shops, listings, definitions, modifiers by id) and every revision is checked before the
-- first update: one old revision raises Stale revision (P0001) and nothing changes.
--
-- Data. No new tables. No sequences, identity columns, views, generated columns or custom types.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists; a PRE
-- missing a helper this function calls stops the migration instead of being skipped silently.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create or replace function public.apply_economy_fix(target_campaign uuid, request_id uuid, actions jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  request jsonb;
  action jsonb;
  kind text;
  allowed text[];
  required text[];
  target_key text;
  targets text[] := '{}';
  amount numeric;
  number_value numeric;
  shop_ids uuid[] := '{}';
  listing_ids uuid[] := '{}';
  definition_ids uuid[] := '{}';
  checked jsonb := '[]'::jsonb;
  l public.shop_listings;
  s public.shops;
  d public.item_definitions;
  current_percent integer;
  before jsonb;
  after jsonb;
  inverse jsonb;
  applied jsonb := '[]'::jsonb;
  undo jsonb := '[]'::jsonb;
  result jsonb;
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if viewer is null or target_campaign is null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  perform private.shop_lock(target_campaign, true, null);
  if apply_economy_fix.request_id is null or jsonb_typeof(actions) is distinct from 'array'
      or jsonb_array_length(actions) not between 1 and 50 or octet_length(actions::text) > 32000 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  request := jsonb_build_array('economy_fix', target_campaign,
    encode(sha256(convert_to(actions::text, 'UTF8')), 'hex'));
  select * into prior from private.campaign_requests r where r.request_id = apply_economy_fix.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.campaign_id <> target_campaign or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;

  -- 1. Shapes and values, before anything is read for update.
  for action in select value from jsonb_array_elements(actions) loop
    if jsonb_typeof(action) is distinct from 'object' or jsonb_typeof(action -> 'kind') is distinct from 'string' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    kind := action ->> 'kind';
    case kind
      when 'listing' then allowed := array['kind', 'listing_id', 'revision', 'price', 'stock'];
        required := array['listing_id', 'revision'];
      when 'shop' then allowed := array['kind', 'shop_id', 'revision', 'resale_percent', 'mode'];
        required := array['shop_id', 'revision'];
      when 'item' then allowed := array['kind', 'definition_id', 'revision', 'value_gp', 'rarity'];
        required := array['definition_id', 'revision'];
      when 'modifier' then allowed := array['kind', 'shop_id', 'character_id', 'expected_percent', 'percent'];
        required := array['shop_id', 'character_id', 'expected_percent', 'percent'];
      else raise exception 'Invalid request' using errcode = '22023';
    end case;
    if exists (select 1 from jsonb_object_keys(action) k where k <> all(allowed))
        or not action ?& required
        -- A fix changes something: a listing, shop or item action names at least one field.
        or (kind <> 'modifier' and not exists (select 1 from jsonb_object_keys(action) k
          where k <> all(required) and k <> 'kind')) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    -- Ids are uuid strings; revisions whole numbers from 0.
    if exists (select 1 from unnest(array['listing_id', 'shop_id', 'definition_id', 'character_id']) k
        where action ? k and (jsonb_typeof(action -> k) is distinct from 'string' or action ->> k !~ uuid_pattern)) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    if action ? 'revision' then
      if jsonb_typeof(action -> 'revision') is distinct from 'number' then
        raise exception 'Invalid request' using errcode = '22023'; end if;
      number_value := (action ->> 'revision')::numeric;
      if number_value < 0 or number_value > 9007199254740991 or number_value <> trunc(number_value) then
        raise exception 'Invalid request' using errcode = '22023'; end if;
    end if;
    if action ? 'price' then
      amount := private.money_value(action -> 'price', 100000000);
      if amount is null then raise exception 'Invalid request' using errcode = '22023'; end if;
    end if;
    if action ? 'stock' and jsonb_typeof(action -> 'stock') <> 'null' then
      if jsonb_typeof(action -> 'stock') <> 'number' then
        raise exception 'Invalid request' using errcode = '22023'; end if;
      number_value := (action ->> 'stock')::numeric;
      if number_value not between 0 and 9999 or number_value <> trunc(number_value) then
        raise exception 'Invalid request' using errcode = '22023'; end if;
    end if;
    if action ? 'resale_percent' then
      if jsonb_typeof(action -> 'resale_percent') is distinct from 'number' then
        raise exception 'Invalid request' using errcode = '22023'; end if;
      number_value := (action ->> 'resale_percent')::numeric;
      if number_value not between 0 and 100 or number_value <> trunc(number_value) then
        raise exception 'Invalid request' using errcode = '22023'; end if;
    end if;
    if action ? 'mode' and (jsonb_typeof(action -> 'mode') is distinct from 'string'
        or action ->> 'mode' not in ('auto', 'approval')) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    if action ? 'value_gp' then perform private.money_value(action -> 'value_gp', 100000000); end if;
    if action ? 'rarity' and (jsonb_typeof(action -> 'rarity') is distinct from 'string'
        or action ->> 'rarity' not in ('common', 'uncommon', 'rare', 'very_rare', 'legendary', 'artifact')) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    if kind = 'modifier' then
      if jsonb_typeof(action -> 'percent') is distinct from 'number'
          or jsonb_typeof(action -> 'expected_percent') is distinct from 'number' then
        raise exception 'Invalid request' using errcode = '22023'; end if;
      foreach number_value in array array[(action ->> 'percent')::numeric, (action ->> 'expected_percent')::numeric] loop
        if number_value not between -100 and 100 or number_value <> trunc(number_value) then
          raise exception 'Invalid request' using errcode = '22023'; end if;
      end loop;
    end if;
    -- One action per target.
    target_key := kind || ':' || case kind
      when 'listing' then action ->> 'listing_id'
      when 'shop' then action ->> 'shop_id'
      when 'item' then action ->> 'definition_id'
      else (action ->> 'shop_id') || ':' || (action ->> 'character_id') end;
    if target_key = any(targets) then raise exception 'Invalid request' using errcode = '22023'; end if;
    targets := targets || target_key;
    case kind
      when 'listing' then listing_ids := listing_ids || (action ->> 'listing_id')::uuid;
      when 'shop' then shop_ids := shop_ids || (action ->> 'shop_id')::uuid;
      when 'item' then definition_ids := definition_ids || (action ->> 'definition_id')::uuid;
      else shop_ids := shop_ids || (action ->> 'shop_id')::uuid;
    end case;
  end loop;

  -- 2. Rows of this campaign only, locked in a stable order: shops, listings, definitions.
  perform 1 from public.shops x where x.campaign_id = target_campaign and x.id = any(shop_ids)
    order by x.id for update;
  perform 1 from public.shop_listings x where x.campaign_id = target_campaign and x.id = any(listing_ids)
    order by x.id for update;
  perform 1 from public.item_definitions x
    where x.campaign_id = target_campaign and x.id = any(definition_ids) order by x.id for update;
  perform 1 from public.shop_modifiers m
    where m.campaign_id = target_campaign and m.shop_id = any(shop_ids)
    order by m.shop_id, m.character_id for update;

  -- 3. Every target exists here and every revision holds, before the first write.
  for action in select value from jsonb_array_elements(actions) loop
    kind := action ->> 'kind';
    if kind = 'listing' then
      select x.* into l from public.shop_listings x
        join public.shops sh on sh.id = x.shop_id and sh.campaign_id = x.campaign_id
       where x.id = (action ->> 'listing_id')::uuid and x.campaign_id = target_campaign
         and not x.archived and not sh.archived;
      if not found then raise exception 'Listing unavailable' using errcode = '42501'; end if;
      if l.revision <> (action ->> 'revision')::numeric::bigint then
        raise exception 'Stale revision' using errcode = 'P0001'; end if;
    elsif kind = 'shop' then
      select * into s from public.shops x
       where x.id = (action ->> 'shop_id')::uuid and x.campaign_id = target_campaign and not x.archived;
      if not found then raise exception 'Shop unavailable' using errcode = '42501'; end if;
      if s.revision <> (action ->> 'revision')::numeric::bigint then
        raise exception 'Stale revision' using errcode = 'P0001'; end if;
    elsif kind = 'item' then
      select * into d from public.item_definitions x
       where x.id = (action ->> 'definition_id')::uuid and x.campaign_id = target_campaign and not x.archived;
      if not found then raise exception 'Item unavailable' using errcode = '42501'; end if;
      if d.revision <> (action ->> 'revision')::numeric::bigint then
        raise exception 'Stale revision' using errcode = 'P0001'; end if;
    else
      if not exists (select 1 from public.shops x where x.id = (action ->> 'shop_id')::uuid
          and x.campaign_id = target_campaign and not x.archived) then
        raise exception 'Shop unavailable' using errcode = '42501'; end if;
      if not exists (select 1 from public.characters c where c.id = (action ->> 'character_id')::uuid
          and c.campaign_id = target_campaign and c.archived_at is null) then
        raise exception 'Character unavailable' using errcode = '42501'; end if;
      select coalesce((select m.percent from public.shop_modifiers m
          where m.campaign_id = target_campaign and m.shop_id = (action ->> 'shop_id')::uuid
            and m.character_id = (action ->> 'character_id')::uuid), 0) into current_percent;
      if current_percent <> (action ->> 'expected_percent')::numeric::integer then
        raise exception 'Stale revision' using errcode = 'P0001'; end if;
    end if;
  end loop;

  -- 4. Targeted updates, in the order given; before and after name only the fields sent.
  for action in select value from jsonb_array_elements(actions) loop
    kind := action ->> 'kind';
    if kind = 'listing' then
      select * into l from public.shop_listings x where x.id = (action ->> 'listing_id')::uuid;
      before := jsonb_build_object('revision', l.revision);
      if action ? 'price' then before := before || jsonb_build_object('price', l.price); end if;
      if action ? 'stock' then before := before || jsonb_build_object('stock', l.stock); end if;
      update public.shop_listings x set
          price = case when action ? 'price' then private.money_value(action -> 'price', 100000000) else x.price end,
          stock = case when action ? 'stock' then (action ->> 'stock')::numeric::integer else x.stock end,
          revision = x.revision + 1
        where x.id = l.id returning * into l;
      after := jsonb_build_object('revision', l.revision);
      if action ? 'price' then after := after || jsonb_build_object('price', l.price); end if;
      if action ? 'stock' then after := after || jsonb_build_object('stock', l.stock); end if;
      inverse := (before - 'revision') || jsonb_build_object('kind', 'listing', 'listing_id', l.id,
        'revision', l.revision);
      applied := applied || jsonb_build_array(jsonb_build_object('kind', 'listing', 'id', l.id,
        'before', before, 'after', after));
    elsif kind = 'shop' then
      select * into s from public.shops x where x.id = (action ->> 'shop_id')::uuid;
      before := jsonb_build_object('revision', s.revision);
      if action ? 'resale_percent' then before := before || jsonb_build_object('resale_percent', s.resale_percent); end if;
      if action ? 'mode' then before := before || jsonb_build_object('mode', s.mode); end if;
      update public.shops x set
          resale_percent = case when action ? 'resale_percent' then (action ->> 'resale_percent')::numeric::integer
            else x.resale_percent end,
          mode = case when action ? 'mode' then action ->> 'mode' else x.mode end,
          revision = x.revision + 1
        where x.id = s.id returning * into s;
      after := jsonb_build_object('revision', s.revision);
      if action ? 'resale_percent' then after := after || jsonb_build_object('resale_percent', s.resale_percent); end if;
      if action ? 'mode' then after := after || jsonb_build_object('mode', s.mode); end if;
      inverse := (before - 'revision') || jsonb_build_object('kind', 'shop', 'shop_id', s.id,
        'revision', s.revision);
      applied := applied || jsonb_build_array(jsonb_build_object('kind', 'shop', 'id', s.id,
        'before', before, 'after', after));
    elsif kind = 'item' then
      select * into d from public.item_definitions x where x.id = (action ->> 'definition_id')::uuid;
      before := jsonb_build_object('revision', d.revision);
      if action ? 'value_gp' then before := before || jsonb_build_object('value_gp', d.value_gp); end if;
      if action ? 'rarity' then before := before || jsonb_build_object('rarity', d.rarity); end if;
      update public.item_definitions x set
          value_gp = case when action ? 'value_gp' then private.money_value(action -> 'value_gp', 100000000)
            else x.value_gp end,
          rarity = case when action ? 'rarity' then action ->> 'rarity' else x.rarity end,
          revision = x.revision + 1
        where x.id = d.id returning * into d;
      after := jsonb_build_object('revision', d.revision);
      if action ? 'value_gp' then after := after || jsonb_build_object('value_gp', d.value_gp); end if;
      if action ? 'rarity' then after := after || jsonb_build_object('rarity', d.rarity); end if;
      inverse := (before - 'revision') || jsonb_build_object('kind', 'item', 'definition_id', d.id,
        'revision', d.revision);
      applied := applied || jsonb_build_array(jsonb_build_object('kind', 'item', 'id', d.id,
        'before', before, 'after', after));
    else
      current_percent := (action ->> 'expected_percent')::numeric::integer;
      if (action ->> 'percent')::numeric::integer = 0 then
        delete from public.shop_modifiers m
         where m.campaign_id = target_campaign and m.shop_id = (action ->> 'shop_id')::uuid
           and m.character_id = (action ->> 'character_id')::uuid;
      else
        insert into public.shop_modifiers (shop_id, campaign_id, character_id, percent)
          values ((action ->> 'shop_id')::uuid, target_campaign, (action ->> 'character_id')::uuid,
            (action ->> 'percent')::numeric::integer)
          on conflict (shop_id, character_id) do update set percent = excluded.percent
            where public.shop_modifiers.campaign_id = excluded.campaign_id;
      end if;
      inverse := jsonb_build_object('kind', 'modifier', 'shop_id', action -> 'shop_id',
        'character_id', action -> 'character_id', 'expected_percent', (action ->> 'percent')::numeric::integer,
        'percent', current_percent);
      applied := applied || jsonb_build_array(jsonb_build_object('kind', 'modifier',
        'id', action -> 'shop_id', 'character_id', action -> 'character_id',
        'before', jsonb_build_object('percent', current_percent),
        'after', jsonb_build_object('percent', (action ->> 'percent')::numeric::integer)));
    end if;
    undo := undo || jsonb_build_array(inverse);
  end loop;

  result := jsonb_build_object('applied', applied, 'undo', undo);
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (apply_economy_fix.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

revoke all on function public.apply_economy_fix(uuid, uuid, jsonb) from public, anon;
grant execute on function public.apply_economy_fix(uuid, uuid, jsonb) to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.shop_lock(uuid,boolean,uuid)') is null
        or to_regprocedure('pre_private.money_value(jsonb,numeric)') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or to_regclass('pre_private.campaign_requests') is null
        or to_regclass('pre.shop_modifiers') is null
        or to_regclass('pre.shop_listings') is null
        or to_regclass('pre.item_definitions') is null then
      raise exception 'Incomplete PRE economy fix prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
