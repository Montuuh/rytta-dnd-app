-- RYT-228: the storeroom's "In the packs" view brings pack items in and takes them out in bulk
-- (owner answers of 16 December 2026: P2 A mirror list, P4 A removal names what it touches,
-- P6 A additions with Undo).
--
-- What.
--   - storeroom_removal_impact: for up to 500 storeroom items, the roster characters carrying each,
--     the live shops that list it and its open orders, so the confirmation can name them.
--   - set_items_archived: archives (takes out) or restores (brings back) up to 500 storeroom items
--     in one transaction. Archiving does what archive_item_definition does for one item: the live
--     shop listings of each item are archived too, character holdings never change, and an item
--     with an open order (pending or countered) refuses the whole request. Restoring un-archives
--     the item with its own price, picture and notes; its shop listings stay archived. Items
--     already in the asked state are counted as unchanged, so Undo after a partial retry is safe.
--     No revision check: the DM applies a list of states, open orders are checked again under the
--     campaign lock, and the result reports how many shop listings were archived.
--
-- Actor matrix.
--   anon: no execution (revoked from public and anon).
--   outsider, inactive member, Player of the campaign, DM of another campaign: Forbidden (42501).
--   active DM of the campaign: both functions, only on items of that campaign (any other id is
--   'Item unavailable').
--
-- Idempotency: set_items_archived records actor, payload and result in private.inventory_requests
-- under the campaign lock (shop_lock + shop_claim, as the storeroom import); a retry with the same
-- request id replays and a different payload under the same id is 'Request mismatch'. Nothing is
-- deleted; no table or column is added.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create or replace function private.storeroom_ids(target_campaign uuid, definition_ids uuid[])
returns uuid[] language plpgsql stable security definer set search_path = '' as $fn$
declare wanted uuid[];
begin
  if definition_ids is null or cardinality(definition_ids) not between 1 and 500 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  select array_agg(distinct x order by x) into wanted from unnest(definition_ids) x;
  if exists (select 1 from unnest(definition_ids) x where x is null) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if (select count(*) from public.item_definitions d
      where d.campaign_id = target_campaign and d.id = any(wanted)) <> cardinality(wanted) then
    raise exception 'Item unavailable' using errcode = '42501'; end if;
  return wanted;
end;
$fn$;
revoke all on function private.storeroom_ids(uuid, uuid[]) from public, anon, authenticated;

create or replace function public.storeroom_removal_impact(target_campaign uuid, definition_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare wanted uuid[];
begin
  if not private.is_campaign_dm(target_campaign) then raise exception 'Forbidden' using errcode = '42501'; end if;
  wanted := private.storeroom_ids(target_campaign, definition_ids);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id,
      'holders', coalesce((select jsonb_agg(h.name order by h.name) from (
          select distinct c.name from public.inventory_items i
            join public.characters c on c.campaign_id = i.campaign_id and c.id = i.character_id
           where i.campaign_id = target_campaign and i.definition_id = d.id and i.quantity > 0
             and c.archived_at is null) h),
        '[]'::jsonb),
      'shops', coalesce((select jsonb_agg(s.name order by s.name) from (
          select distinct s.name from public.shop_listings l
            join public.shops s on s.campaign_id = l.campaign_id and s.id = l.shop_id
           where l.campaign_id = target_campaign and l.definition_id = d.id
             and not l.archived and not s.archived) s), '[]'::jsonb),
      'open_orders', (select count(distinct o.id) from public.shop_orders o
          join public.shop_order_lines ln on ln.campaign_id = o.campaign_id and ln.order_id = o.id
         where o.campaign_id = target_campaign and ln.definition_id = d.id
           and o.status in ('pending', 'countered'))) order by d.id)
    from public.item_definitions d where d.campaign_id = target_campaign and d.id = any(wanted)),
    '[]'::jsonb);
end;
$fn$;

create or replace function public.set_items_archived(target_campaign uuid, definition_ids uuid[],
  archived boolean, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb; prior jsonb; wanted uuid[]; changed uuid[]; listings integer := 0;
begin
  perform private.shop_lock(target_campaign, true, null);
  if archived is null or definition_ids is null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into wanted from unnest(definition_ids) x;
  -- The list is stored as a hash, as import_basic_items does: up to 500 ids per request.
  payload := jsonb_build_array('set_items_archived', target_campaign, archived,
    encode(sha256(convert_to(to_jsonb(wanted)::text, 'UTF8')), 'hex'));
  prior := private.shop_claim(request_id, payload);
  if prior is not null then return prior; end if;
  wanted := private.storeroom_ids(target_campaign, definition_ids);
  perform 1 from public.item_definitions d
    where d.campaign_id = target_campaign and d.id = any(wanted) order by d.id for update;
  select coalesce(array_agg(d.id order by d.id), '{}') into changed from public.item_definitions d
    where d.campaign_id = target_campaign and d.id = any(wanted) and d.archived is distinct from set_items_archived.archived;
  if archived then
    if exists (select 1 from public.shop_orders o join public.shop_order_lines ln
        on ln.campaign_id = o.campaign_id and ln.order_id = o.id
        where o.campaign_id = target_campaign and ln.definition_id = any(changed)
          and o.status in ('pending', 'countered')) then
      raise exception 'Open orders' using errcode = 'P0001'; end if;
    update public.shop_listings set archived = true, revision = revision + 1
      where campaign_id = target_campaign and definition_id = any(changed) and not shop_listings.archived;
    get diagnostics listings = row_count;
  end if;
  update public.item_definitions d set archived = set_items_archived.archived, revision = d.revision + 1
    where d.campaign_id = target_campaign and d.id = any(changed);
  return private.inventory_finish(request_id, payload, jsonb_build_object(
    'changed', to_jsonb(changed), 'changed_count', cardinality(changed),
    'unchanged_count', cardinality(wanted) - cardinality(changed), 'archived_listings', listings));
end;
$fn$;

revoke all on function public.storeroom_removal_impact(uuid, uuid[]),
  public.set_items_archived(uuid, uuid[], boolean, uuid) from public, anon;
grant execute on function public.storeroom_removal_impact(uuid, uuid[]),
  public.set_items_archived(uuid, uuid[], boolean, uuid) to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.item_definitions') is null
        or to_regclass('pre.shop_listings') is null
        or to_regclass('pre.shops') is null
        or to_regclass('pre.shop_orders') is null
        or to_regclass('pre.shop_order_lines') is null
        or to_regclass('pre.inventory_items') is null
        or to_regclass('pre.characters') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or to_regprocedure('pre_private.shop_lock(uuid,boolean,uuid)') is null
        or to_regprocedure('pre_private.shop_claim(uuid,jsonb)') is null
        or to_regprocedure('pre_private.inventory_finish(uuid,jsonb,jsonb)') is null then
      raise exception 'Incomplete PRE storeroom prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
