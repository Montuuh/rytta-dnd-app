-- RYT-222: Players take common items of the campaign's packs when the DM allows it (owner answers
-- of 3 December 2026: P5 C, P6 A with "el default es off").
--
-- What.
--   - public.campaigns.players_take_pack_items (default false): the DM's switch. Off, Players take
--     only what the storeroom holds (grant_item of items with basic_key, as before).
--   - set_players_take_pack_items: the DM turns it on or off.
--   - list_takeable_pack_items: whether the switch is on and, when it is (or for the DM), the
--     common items of the campaign's enabled item packs at their pinned version, offered to the campaign, not hidden by
--     the DM and not yet in the storeroom, matched by name in either language (at most 60).
--   - take_pack_item: with the switch on, the Player of a character takes such an item: the server
--     reads the entry, brings it into the storeroom exactly as the storeroom import does (origin srd,
--     basic_key the pack reference the app uses: the legacy key for the SRD and the Rytta basics,
--     the entry key for the SRD, '<ref>--<key>' otherwise) unless it is already there, and grants
--     the amount to the character (source player). An item already in the storeroom but archived is
--     refused. Uncommon and rarer items, hidden entries and packs not offered are refused.
--
-- Actor matrix.
--   anon: no execution.
--   outsider, inactive member, DM of another campaign: Forbidden (42501).
--   Player: reads the switch; lists items and takes only with it on, and take only for their own active characters.
--   active DM: every function, switch or not.
--
-- take_pack_item is idempotent by request id (inventory request ledger, campaign lock) and bounded
-- by the amount (1..1000). No table is added; one column with a default.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.campaigns add column if not exists players_take_pack_items boolean not null default false;

create or replace function public.set_players_take_pack_items(target_campaign uuid, enabled boolean)
returns boolean language plpgsql security definer set search_path = '' as $fn$
begin
  if not private.is_campaign_dm(target_campaign) or enabled is null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  update public.campaigns set players_take_pack_items = enabled where id = target_campaign;
  return enabled;
end;
$fn$;

/** The common, visible items of the campaign's enabled item packs, with their storeroom reference. */
create or replace function private.takeable_pack_items(target_campaign uuid)
returns table (pack_id uuid, entry_key text, reference text, name_en text, name_es text, data jsonb)
language plpgsql stable security definer set search_path = '' as $fn$
declare srd uuid := private.content_srd_pack();
begin
  return query
    select x.pack_id, x.key, x.reference, x.name_en, x.name_es, x.data
      from (select distinct on (r.reference) r.* from (
        select c.pack_id, a.key, a.name_en, a.name_es, a.data, c.position,
          case when a.data #>> '{index,key}' is not null and (p.id = srd or p.slug = 'rytta-basics')
                 then a.data #>> '{index,key}'
               when p.id = srd then a.key
               else private.content_pack_ref(p.id) || '--' || a.key end reference
          from (select cc.*, row_number() over (order by (cc.pack_id = srd) desc, pp.title_en, pp.id) position
                  from public.campaign_content cc join public.content_packs pp on pp.id = cc.pack_id
                 where cc.campaign_id = target_campaign and cc.category = 'items' and cc.enabled
                   and private.content_offered(cc.pack_id, target_campaign)) c
          join public.content_packs p on p.id = c.pack_id
          cross join lateral private.content_at(c.pack_id, 'items', c.version) a
         where a.kind = 'item' and jsonb_typeof(a.data -> 'index') = 'object'
           and coalesce(a.data #>> '{index,rarity}', 'common') = 'common'
           and not exists (select 1 from public.campaign_content_hidden h
             where h.campaign_id = target_campaign and h.pack_id = c.pack_id and h.category = 'items'
               and h.kind = 'item' and h.key = a.key)) r
        order by r.reference, r.position) x;
end;
$fn$;
revoke all on function private.takeable_pack_items(uuid) from public, anon, authenticated;

create or replace function private.take_allowed(target_campaign uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return private.is_campaign_dm(target_campaign) or (private.is_campaign_member(target_campaign)
    and coalesce((select c.players_take_pack_items from public.campaigns c where c.id = target_campaign), false));
end;
$fn$;
revoke all on function private.take_allowed(uuid) from public, anon, authenticated;

create or replace function public.list_takeable_pack_items(target_campaign uuid, search_query text,
  max_results integer default 60)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare needle text := lower(trim(coalesce(search_query, '')));
  lim integer := least(greatest(coalesce(max_results, 60), 1), 60);
  enabled boolean;
begin
  if auth.uid() is null or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if char_length(needle) > 100 then raise exception 'Invalid request' using errcode = '22023'; end if;
  enabled := coalesce((select c.players_take_pack_items from public.campaigns c where c.id = target_campaign), false);
  if not private.take_allowed(target_campaign) then
    return jsonb_build_object('enabled', enabled, 'items', '[]'::jsonb); end if;
  return jsonb_build_object('enabled', enabled, 'items', coalesce((select jsonb_agg(jsonb_build_object(
      'pack_id', t.pack_id, 'key', t.entry_key,
      'reference', t.reference, 'name_en', t.name_en, 'name_es', t.name_es,
      'category', t.data #>> '{index,category}', 'icon', t.data #>> '{index,icon}',
      'weight_lb', t.data #> '{index,weightLb}') order by lower(t.name_es), t.reference)
    from (select * from private.takeable_pack_items(target_campaign) t0
          where (needle = '' or strpos(lower(t0.name_en), needle) > 0 or strpos(lower(t0.name_es), needle) > 0)
            and not exists (select 1 from public.item_definitions d where d.campaign_id = target_campaign
              and d.basic_key = t0.reference)
          order by lower(t0.name_es), t0.reference limit lim) t), '[]'::jsonb));
end;
$fn$;

create or replace function public.take_pack_item(target_campaign uuid, target_character uuid,
  target_pack uuid, entry_key text, amount integer, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('take_pack_item', target_campaign, target_character, target_pack,
    entry_key, amount);
  replay jsonb; entry record; item jsonb; draft jsonb; price numeric; definition public.item_definitions;
  category text; granted jsonb; created boolean := false;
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
  select * into definition from public.item_definitions
    where campaign_id = target_campaign and basic_key = entry.reference for update;
  if definition.id is not null and definition.archived then
    raise exception 'Item unavailable' using errcode = '42501'; end if;
  if definition.id is null then
    category := entry.data #>> '{index,category}';
    item := jsonb_build_object(
      'name', left(coalesce(nullif(trim(entry.name_es), ''), trim(entry.name_en)), 100),
      'description', coalesce(nullif(entry.data #>> '{es,description}', ''), entry.data #>> '{en,description}', ''),
      'translations', jsonb_build_object(
        'en', jsonb_build_object('name', left(coalesce(nullif(trim(entry.name_en), ''), trim(entry.name_es)), 100),
          'description', coalesce(nullif(entry.data #>> '{en,description}', ''), entry.data #>> '{es,description}', '')),
        'es', jsonb_build_object('name', left(coalesce(nullif(trim(entry.name_es), ''), trim(entry.name_en)), 100),
          'description', coalesce(nullif(entry.data #>> '{es,description}', ''), entry.data #>> '{en,description}', ''))),
      'category', category,
      'icon', coalesce(entry.data #>> '{index,icon}', case category when 'weapon' then 'sword'
        when 'armor' then 'shirt' when 'shield' then 'shield' when 'gear' then 'backpack'
        when 'consumable' then 'flask-conical' when 'ammo' then 'feather' when 'tool' then 'wrench'
        when 'treasure' then 'gem' when 'quest' then 'scroll' else 'package' end),
      'slot_kind', coalesce(entry.data #>> '{index,slot_kind}', 'none'),
      'rarity', 'common',
      'properties', coalesce(entry.data #> '{index,properties}', '{}'::jsonb),
      'weight_lb', coalesce(entry.data #> '{index,weightLb}', '0'::jsonb));
    begin
      draft := private.item_draft(item);
    exception when invalid_parameter_value then
      raise exception 'Item unavailable' using errcode = '42501';
    end;
    price := case when jsonb_typeof(entry.data #> '{index,costCp}') = 'number'
      then private.money_value(to_jsonb(round((entry.data #>> '{index,costCp}')::numeric / 100, 2)), 100000000) end;
    insert into public.item_definitions(campaign_id, name, category, icon, rarity, weight_lb, value_gp,
      description, translations, slot_kind, properties, origin, basic_key, created_by)
    values (target_campaign, draft ->> 'name', draft ->> 'category', draft ->> 'icon', draft ->> 'rarity',
      (draft ->> 'weight_lb')::numeric, price, draft ->> 'description', draft -> 'translations',
      draft ->> 'slot_kind', draft -> 'properties', 'srd', entry.reference, auth.uid())
    returning * into definition;
    created := true;
  end if;
  granted := private.grant_units(target_campaign, target_character, definition.id, amount,
    case when private.is_campaign_dm(target_campaign) then 'dm' else 'player' end, request_id);
  return private.inventory_finish(request_id, payload, jsonb_build_object('definition_id', definition.id,
    'created', created, 'item_id', granted ->> 'item_id', 'event_id', granted ->> 'event_id',
    'quantity', amount));
end;
$fn$;

revoke all on function public.set_players_take_pack_items(uuid, boolean),
  public.list_takeable_pack_items(uuid, text, integer),
  public.take_pack_item(uuid, uuid, uuid, text, integer, uuid) from public, anon;
grant execute on function public.set_players_take_pack_items(uuid, boolean),
  public.list_takeable_pack_items(uuid, text, integer),
  public.take_pack_item(uuid, uuid, uuid, text, integer, uuid) to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.campaign_content') is null
        or to_regclass('pre.campaign_content_hidden') is null
        or to_regprocedure('pre_private.content_at(uuid,text,integer)') is null
        or to_regprocedure('pre_private.content_offered(uuid,uuid)') is null
        or to_regprocedure('pre_private.content_pack_ref(uuid)') is null
        or to_regprocedure('pre_private.content_srd_pack()') is null
        or to_regprocedure('pre_private.grant_units(uuid,uuid,uuid,integer,text,uuid)') is null
        or to_regprocedure('pre_private.item_draft(jsonb)') is null then
      raise exception 'Incomplete PRE pack take prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
