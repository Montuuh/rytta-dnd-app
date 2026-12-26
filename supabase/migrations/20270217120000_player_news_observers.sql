-- RYT-254: the observers that write player news (ADR 072). AFTER row triggers on the tables every
-- event already writes in its own transaction; none of the event writers is recreated.
--
-- What. Thirteen triggers, each calling private.news_put (20270216120000_player_news.sql):
--   gold_movements (insert)            award, charge, loot and manual movements -> gold_changed;
--                                      an 'undo' movement strikes the rows of the group it reverses.
--   inventory_events (insert)          grant -> item_received, remove -> item_removed; an 'undo'
--                                      with undo_of strikes the item. Deferred to the end of the
--                                      transaction and re-reading the event, because a starting
--                                      kit stamps kit_id on its events after inserting them: kit
--                                      events are never news (claim_starting_kit writes nothing).
--   item_proposals (status)            pending -> accepted/merged/rejected -> proposal_decided.
--   shop_orders (status)               -> completed/rejected/countered/reverted -> order_decided.
--   trades (insert, status)            invited -> trade_invited for the partner; completed,
--                                      declined or cancelled -> trade_ended for the other side.
--   rest_requests (status)             open -> done/rejected -> rest_resolved for each Player in
--                                      the outcome.
--   starting_kits (status)             granted -> undone -> kit_undone.
--   quests (insert, published, player_changed_at, delete)
--                                      published -> quest_revealed; Player-visible change while
--                                      published -> quest_changed; unpublished or deleted -> its
--                                      rows go. reorder_quests changes position only: not observed.
--   shops (insert, visibility, is_open, archived), shop_access (insert, delete)
--                                      a shop becomes visible and open for a Player's active
--                                      character -> shop_opened; hidden, archived or access
--                                      withdrawn -> its rows go.
--   chronicle_people (insert, dm_only) a person the DM makes visible (or adds visible) ->
--                                      chronicle_revealed; DM-only again -> taken off the rows.
--   chronicle_chapters (insert)        a chapter the DM adds -> chronicle_revealed.
--   campaigns (party_level)            raised -> level_available for each Player whose active
--                                      character is below the new level.
--
-- Rules every observer follows. No actor, no news (auth.uid() null: cron expiry, the PRE refresh,
-- migrations). The actor never notifies themselves. Only the campaign's DM (or admin access)
-- reveals chronicles. Rows that hide or strike run whoever acts.
--
-- Failure. No observer swallows exceptions. A trigger error would roll back the operation it
-- observes, so every value they pass is bounded (names cut to 80 characters, lists capped) and
-- private.news_put returns instead of raising on a payload it would not store. Marks skip locked
-- rows, so a Player opening the tray never makes a money transaction wait. Dropping this file's
-- triggers stops all writing without losing data.
--
-- PRE. Same DDL remapped with pre_admin.remap when PRE exists. The PRE refresh installs triggers
-- after copying rows, so it fires none.
--
-- Recovery. Drop the thirteen triggers and the functions below; nothing else changes.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** The account that plays a character, or null. */
create or replace function private.news_owner(target_campaign uuid, target_character uuid) returns uuid
language sql stable security definer set search_path = '' as $fn$
  select c.user_id from public.characters c where c.campaign_id = target_campaign and c.id = target_character;
$fn$;

/**
 * Strikes what an undo reversed: one item event or one gold group (undo_key) of a character. The
 * part is marked in the payload; the row is undone once every key it holds is.
 */
create or replace function private.news_strike(target_campaign uuid, target_character uuid, undo_key uuid)
returns void
language plpgsql security definer set search_path = '' as $fn$
declare r record; p jsonb; done uuid[];
begin
  if undo_key is null then return; end if;
  for r in select n.id, n.user_id, n.kind, n.payload, n.undo_keys, n.undone_keys from private.player_news n
      where n.campaign_id = target_campaign and n.character_id = target_character and n.undone_at is null
        and n.kind in ('gold_changed', 'item_received', 'item_removed')
        and undo_key = any(n.undo_keys) and not undo_key = any(n.undone_keys)
      order by n.id for update loop
    done := r.undone_keys || undo_key;
    p := r.payload;
    if r.kind <> 'gold_changed' then
      if p #>> '{gold,group_id}' = undo_key::text then
        p := jsonb_set(p, '{gold,undone}', 'true'::jsonb);
      elsif p -> 'items' @> jsonb_build_array(jsonb_build_object('event_id', undo_key)) then
        p := jsonb_set(p, '{items}', (select jsonb_agg(case when x.e ->> 'event_id' = undo_key::text
            then x.e || jsonb_build_object('undone', true) else x.e end order by x.k)
          from jsonb_array_elements(p -> 'items') with ordinality x(e, k)));
      else
        p := p || jsonb_build_object('more_undone', coalesce((p ->> 'more_undone')::integer, 0) + 1);
      end if;
    end if;
    update private.player_news n set payload = p, undone_keys = done,
        undone_at = case when n.undo_keys <@ done then now() end
      where n.id = r.id;
    perform private.news_signal(r.user_id, target_campaign);
  end loop;
end;
$fn$;

/** Deletes the rows of a subject (one character's, or everyone's), signalling each recipient. */
create or replace function private.news_hide(target_campaign uuid, kinds text[], subject uuid,
  target_character uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
declare gone uuid;
begin
  for gone in delete from private.player_news n
      where n.campaign_id = target_campaign and n.subject_id = subject and n.kind = any(kinds)
        and (target_character is null or n.character_id = target_character)
      returning n.user_id loop
    perform private.news_signal(gone, target_campaign);
  end loop;
end;
$fn$;

/** Takes a person or chapter off the chronicle rows; a row left with nothing goes. */
create or replace function private.news_hide_chronicle(target_campaign uuid, element uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
declare r record; rest jsonb;
begin
  for r in select n.id, n.user_id, n.payload from private.player_news n
      where n.campaign_id = target_campaign and n.kind = 'chronicle_revealed'
        and n.payload -> 'subjects' @> jsonb_build_array(jsonb_build_object('id', element))
      order by n.id for update loop
    select coalesce(jsonb_agg(x.e order by x.k), '[]'::jsonb) into rest
      from jsonb_array_elements(r.payload -> 'subjects') with ordinality x(e, k)
      where x.e ->> 'id' <> element::text;
    if jsonb_array_length(rest) = 0 then
      delete from private.player_news n where n.id = r.id;
    else
      update private.player_news n set payload = jsonb_build_object('subjects', rest) where n.id = r.id;
    end if;
    perform private.news_signal(r.user_id, target_campaign);
  end loop;
end;
$fn$;

create or replace function private.news_from_gold() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null then return null; end if;
  if new.kind = 'undo' then
    if new.reverses_group is not null then
      perform private.news_strike(new.campaign_id, new.character_id, new.reverses_group); end if;
    return null;
  end if;
  if new.kind not in ('award', 'charge', 'loot', 'manual') then return null; end if;
  perform private.news_put(new.campaign_id, private.news_owner(new.campaign_id, new.character_id),
    new.character_id, 'gold_changed', new.group_id, jsonb_strip_nulls(jsonb_build_object('delta', new.delta,
      'balance_after', new.balance_after, 'reason', left(new.reason, 200), 'movement', new.kind,
      'group_id', new.group_id)));
  return null;
end;
$fn$;
drop trigger if exists news_from_gold on public.gold_movements;
create trigger news_from_gold after insert on public.gold_movements
  for each row execute function private.news_from_gold();

create or replace function private.news_from_inventory() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare e public.inventory_events; definition uuid; item_name text;
begin
  if auth.uid() is null then return null; end if;
  select * into e from public.inventory_events x where x.id = new.id;
  if e.id is null or e.kit_id is not null then return null; end if;
  if e.kind = 'undo' then
    if e.undo_of is not null then perform private.news_strike(e.campaign_id, e.character_id, e.undo_of); end if;
    return null;
  end if;
  if e.kind not in ('grant', 'remove') or e.quantity_delta = 0 then return null; end if;
  select d.id, left(d.name, 80) into definition, item_name from public.item_definitions d
    where d.campaign_id = e.campaign_id and d.id = coalesce(
      case when e.after_value ->> 'definition_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (e.after_value ->> 'definition_id')::uuid end,
      (select i.definition_id from public.inventory_items i where i.id = e.item_id));
  if definition is null then return null; end if;
  perform private.news_put(e.campaign_id, private.news_owner(e.campaign_id, e.character_id), e.character_id,
    case e.kind when 'grant' then 'item_received' else 'item_removed' end, e.item_id,
    jsonb_build_object('items', jsonb_build_array(jsonb_build_object('event_id', e.id, 'item_id', e.item_id,
      'definition_id', definition, 'name', item_name, 'quantity', e.quantity_delta))));
  return null;
end;
$fn$;
drop trigger if exists news_from_inventory on public.inventory_events;
create constraint trigger news_from_inventory after insert on public.inventory_events
  deferrable initially deferred for each row execute function private.news_from_inventory();

create or replace function private.news_from_proposal() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare item_name text;
begin
  if auth.uid() is null or old.status is not distinct from new.status or old.status <> 'pending'
      or new.status not in ('accepted', 'merged', 'rejected') then
    return null; end if;
  item_name := coalesce(
    (select d.name from public.item_definitions d
      where d.campaign_id = new.campaign_id and d.id = new.resolved_definition_id),
    case when jsonb_typeof(new.draft -> 'name') = 'string' then new.draft ->> 'name' end,
    (select d.name from public.item_definitions d
      where d.campaign_id = new.campaign_id and d.id = new.target_definition_id));
  perform private.news_put(new.campaign_id, private.news_owner(new.campaign_id, new.character_id),
    new.character_id, 'proposal_decided', new.id, jsonb_strip_nulls(jsonb_build_object('status', new.status,
      'proposal_kind', new.kind, 'item_name', left(item_name, 80), 'definition_id', new.resolved_definition_id,
      'dm_note', nullif(new.dm_note, ''))));
  return null;
end;
$fn$;
drop trigger if exists news_from_proposal on public.item_proposals;
create trigger news_from_proposal after update of status on public.item_proposals
  for each row execute function private.news_from_proposal();

create or replace function private.news_from_order() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or old.status is not distinct from new.status
      or new.status not in ('completed', 'rejected', 'countered', 'reverted') then
    return null; end if;
  perform private.news_put(new.campaign_id, private.news_owner(new.campaign_id, new.character_id),
    new.character_id, 'order_decided', new.id, jsonb_strip_nulls(jsonb_build_object('status', new.status,
      'order_kind', new.kind,
      'shop_name', (select left(s.name, 80) from public.shops s where s.campaign_id = new.campaign_id and s.id = new.shop_id),
      'total', new.total, 'refunded', new.refunded, 'dm_note', nullif(new.dm_note, ''))));
  return null;
end;
$fn$;
drop trigger if exists news_from_order on public.shop_orders;
create trigger news_from_order after update of status on public.shop_orders
  for each row execute function private.news_from_order();

create or replace function private.news_from_trade() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare side text; mine uuid; theirs uuid; other_side text; got jsonb;
begin
  if auth.uid() is null then return null; end if;
  if tg_op = 'INSERT' then
    if new.status = 'invited' then
      perform private.news_put(new.campaign_id, private.news_owner(new.campaign_id, new.partner_character),
        new.partner_character, 'trade_invited', new.id, jsonb_strip_nulls(jsonb_build_object('trade_id', new.id,
          'partner_name', (select left(c.name, 80) from public.characters c where c.id = new.initiator_character))));
    end if;
    return null;
  end if;
  if old.status is not distinct from new.status or new.status not in ('completed', 'declined', 'cancelled') then
    return null; end if;
  foreach side in array array['initiator', 'partner'] loop
    mine := case side when 'initiator' then new.initiator_character else new.partner_character end;
    theirs := case side when 'initiator' then new.partner_character else new.initiator_character end;
    other_side := case side when 'initiator' then 'partner' else 'initiator' end;
    got := null;
    if new.status = 'completed' and jsonb_typeof(new.summary #> array[other_side, 'items']) = 'array' then
      select coalesce(jsonb_agg(jsonb_build_object('name', left(x.e ->> 'name', 80), 'quantity', x.e -> 'quantity')
          order by x.k), '[]'::jsonb) into got
        from jsonb_array_elements(new.summary #> array[other_side, 'items']) with ordinality x(e, k)
        where x.k <= 10 and jsonb_typeof(x.e -> 'name') = 'string' and jsonb_typeof(x.e -> 'quantity') = 'number';
    end if;
    perform private.news_put(new.campaign_id, private.news_owner(new.campaign_id, mine), mine, 'trade_ended',
      new.id, jsonb_strip_nulls(jsonb_build_object('status', new.status, 'trade_id', new.id,
        'partner_name', (select left(c.name, 80) from public.characters c where c.id = theirs),
        'got', got,
        'gold_in', case when new.status = 'completed' then
          case side when 'initiator' then new.partner_gold else new.initiator_gold end end,
        'gold_out', case when new.status = 'completed' then
          case side when 'initiator' then new.initiator_gold else new.partner_gold end end)));
  end loop;
  return null;
end;
$fn$;
drop trigger if exists news_from_trade on public.trades;
create trigger news_from_trade after insert or update of status on public.trades
  for each row execute function private.news_from_trade();

create or replace function private.news_from_rest() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare r record;
begin
  if auth.uid() is null or old.status is distinct from 'open' or new.status not in ('done', 'rejected')
      or jsonb_typeof(new.outcome) is distinct from 'array' then
    return null; end if;
  for r in select distinct on (o.user_id) o.user_id, o.character_id from (
        select (x ->> 'user_id')::uuid user_id, (x ->> 'id')::uuid character_id
          from jsonb_array_elements(new.outcome) x
         where x ->> 'user_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           and x ->> 'id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') o
      join public.characters c on c.campaign_id = new.campaign_id and c.id = o.character_id
        and c.user_id = o.user_id
      order by o.user_id, o.character_id loop
    perform private.news_put(new.campaign_id, r.user_id, r.character_id, 'rest_resolved', new.id,
      jsonb_build_object('rest_kind', new.kind, 'status', new.status));
  end loop;
  return null;
end;
$fn$;
drop trigger if exists news_from_rest on public.rest_requests;
create trigger news_from_rest after update of status on public.rest_requests
  for each row execute function private.news_from_rest();

create or replace function private.news_from_kit() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or old.status <> 'granted' or new.status <> 'undone' or new.character_id is null then
    return null; end if;
  perform private.news_put(new.campaign_id, private.news_owner(new.campaign_id, new.character_id),
    new.character_id, 'kit_undone', new.id, jsonb_build_object(
      'items_back', coalesce((select sum((x ->> 'qty')::integer)
        from jsonb_array_elements(case when jsonb_typeof(new.undo -> 'items_back') = 'array'
          then new.undo -> 'items_back' else '[]'::jsonb end) x
        where jsonb_typeof(x -> 'qty') = 'number'), 0),
      'gold_back', case when jsonb_typeof(new.undo -> 'gold_back') = 'number'
        then (new.undo ->> 'gold_back')::numeric else 0 end));
  return null;
end;
$fn$;
drop trigger if exists news_from_kit on public.starting_kits;
create trigger news_from_kit after update of status on public.starting_kits
  for each row execute function private.news_from_kit();

create or replace function private.news_from_quest() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare news_kind text; recipient uuid;
begin
  if tg_op = 'DELETE' then
    perform private.news_hide(old.campaign_id, array['quest_revealed', 'quest_changed'], old.id, null);
    return null;
  end if;
  if tg_op = 'UPDATE' and old.published and not new.published then
    perform private.news_hide(new.campaign_id, array['quest_revealed', 'quest_changed'], new.id, null);
    return null;
  end if;
  if auth.uid() is null or not new.published then return null; end if;
  if tg_op = 'INSERT' or not old.published then
    news_kind := 'quest_revealed';
  elsif new.player_changed_at is distinct from old.player_changed_at then
    news_kind := 'quest_changed';
  else
    return null;
  end if;
  for recipient in select private.news_players(new.campaign_id) loop
    perform private.news_put(new.campaign_id, recipient, null, news_kind, new.id, '{}'::jsonb);
  end loop;
  return null;
end;
$fn$;
drop trigger if exists news_from_quest on public.quests;
create trigger news_from_quest after insert or delete or update of published, player_changed_at on public.quests
  for each row execute function private.news_from_quest();

/** Whether a shop state lets a character in: open, not archived, for the party or chosen for them. */
create or replace function private.news_shop_lets_in(shop_visibility text, shop_open boolean, shop_archived boolean,
  has_access boolean) returns boolean
language sql immutable set search_path = '' as $fn$
  select coalesce(not shop_archived and shop_open
    and (shop_visibility = 'party' or (shop_visibility = 'selected' and has_access)), false);
$fn$;

create or replace function private.news_from_shop() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare ch record;
begin
  if tg_op = 'UPDATE' and old.visibility is not distinct from new.visibility
      and old.is_open is not distinct from new.is_open and old.archived is not distinct from new.archived then
    return null; end if;
  if new.archived or new.visibility = 'hidden' then
    perform private.news_hide(new.campaign_id, array['shop_opened'], new.id, null);
    return null;
  end if;
  if auth.uid() is null then return null; end if;
  for ch in select c.id, c.user_id, exists (select 1 from public.shop_access a
        where a.shop_id = new.id and a.character_id = c.id) has_access
      from public.characters c join public.campaign_members m
        on m.campaign_id = c.campaign_id and m.user_id = c.user_id and m.active and m.role = 'player'
      where c.campaign_id = new.campaign_id and c.is_active and c.archived_at is null
      order by c.user_id, c.id loop
    if private.news_shop_lets_in(new.visibility, new.is_open, new.archived, ch.has_access)
        and not (tg_op = 'UPDATE' and private.news_shop_lets_in(old.visibility, old.is_open, old.archived,
          ch.has_access)) then
      perform private.news_put(new.campaign_id, ch.user_id, ch.id, 'shop_opened', new.id, '{}'::jsonb);
    end if;
  end loop;
  return null;
end;
$fn$;
drop trigger if exists news_from_shop on public.shops;
create trigger news_from_shop after insert or update of visibility, is_open, archived on public.shops
  for each row execute function private.news_from_shop();

create or replace function private.news_from_shop_access() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare s public.shops; owner uuid;
begin
  if tg_op = 'DELETE' then
    -- Only a shop still chosen per character closes on its access; a party shop stays open.
    if exists (select 1 from public.shops x where x.id = old.shop_id and x.visibility = 'selected') then
      perform private.news_hide(old.campaign_id, array['shop_opened'], old.shop_id, old.character_id);
    end if;
    return null;
  end if;
  if auth.uid() is null then return null; end if;
  select * into s from public.shops x where x.id = new.shop_id;
  if s.id is null or s.visibility <> 'selected' or not private.news_shop_lets_in(s.visibility, s.is_open, s.archived, true) then
    return null; end if;
  if not exists (select 1 from public.characters c where c.campaign_id = new.campaign_id and c.id = new.character_id
      and c.is_active and c.archived_at is null) then
    return null; end if;
  owner := private.news_owner(new.campaign_id, new.character_id);
  perform private.news_put(new.campaign_id, owner, new.character_id, 'shop_opened', new.shop_id, '{}'::jsonb);
  return null;
end;
$fn$;
drop trigger if exists news_from_shop_access on public.shop_access;
create trigger news_from_shop_access after insert or delete on public.shop_access
  for each row execute function private.news_from_shop_access();

create or replace function private.news_from_chronicle_person() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare recipient uuid;
begin
  if tg_op = 'UPDATE' and not old.dm_only and new.dm_only then
    perform private.news_hide_chronicle(new.campaign_id, new.id);
    return null;
  end if;
  if auth.uid() is null or new.dm_only or (tg_op = 'UPDATE' and not old.dm_only)
      or not private.is_campaign_dm(new.campaign_id) then
    return null; end if;
  for recipient in select private.news_players(new.campaign_id) loop
    perform private.news_put(new.campaign_id, recipient, null, 'chronicle_revealed', null,
      jsonb_build_object('subjects', jsonb_build_array(jsonb_build_object('type', 'person', 'id', new.id))));
  end loop;
  return null;
end;
$fn$;
drop trigger if exists news_from_chronicle_person on public.chronicle_people;
create trigger news_from_chronicle_person after insert or update of dm_only on public.chronicle_people
  for each row execute function private.news_from_chronicle_person();

create or replace function private.news_from_chronicle_chapter() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare recipient uuid;
begin
  if auth.uid() is null or not private.is_campaign_dm(new.campaign_id) then return null; end if;
  for recipient in select private.news_players(new.campaign_id) loop
    perform private.news_put(new.campaign_id, recipient, null, 'chronicle_revealed', null,
      jsonb_build_object('subjects', jsonb_build_array(jsonb_build_object('type', 'chapter', 'id', new.id))));
  end loop;
  return null;
end;
$fn$;
drop trigger if exists news_from_chronicle_chapter on public.chronicle_chapters;
create trigger news_from_chronicle_chapter after insert on public.chronicle_chapters
  for each row execute function private.news_from_chronicle_chapter();

create or replace function private.news_from_party_level() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare r record;
begin
  if auth.uid() is null or new.party_level is null or new.party_level <= coalesce(old.party_level, 0) then
    return null; end if;
  for r in select c.user_id, c.id from public.characters c
      join public.campaign_members m on m.campaign_id = c.campaign_id and m.user_id = c.user_id
        and m.active and m.role = 'player'
      join public.character_sheets s on s.campaign_id = c.campaign_id and s.character_id = c.id
      where c.campaign_id = new.id and c.is_active and c.archived_at is null and s.level < new.party_level
      order by c.user_id, c.id loop
    perform private.news_put(new.id, r.user_id, r.id, 'level_available', null,
      jsonb_build_object('level', new.party_level));
  end loop;
  return null;
end;
$fn$;
drop trigger if exists news_from_party_level on public.campaigns;
create trigger news_from_party_level after update of party_level on public.campaigns
  for each row execute function private.news_from_party_level();

revoke all on function private.news_owner(uuid, uuid), private.news_strike(uuid, uuid, uuid),
  private.news_hide(uuid, text[], uuid, uuid), private.news_hide_chronicle(uuid, uuid),
  private.news_shop_lets_in(text, boolean, boolean, boolean),
  private.news_from_gold(), private.news_from_inventory(), private.news_from_proposal(),
  private.news_from_order(), private.news_from_trade(), private.news_from_rest(), private.news_from_kit(),
  private.news_from_quest(), private.news_from_shop(), private.news_from_shop_access(),
  private.news_from_chronicle_person(), private.news_from_chronicle_chapter(), private.news_from_party_level()
  from public, anon, authenticated;
$ddl$;
begin
  execute ddl;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.player_news') is null
        or to_regprocedure('pre_private.news_put(uuid,uuid,uuid,text,uuid,jsonb)') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or to_regclass('pre.gold_movements') is null
        or to_regclass('pre.inventory_events') is null
        or to_regclass('pre.inventory_items') is null
        or to_regclass('pre.item_proposals') is null
        or to_regclass('pre.shop_orders') is null
        or to_regclass('pre.shop_access') is null
        or to_regclass('pre.trades') is null
        or to_regclass('pre.rest_requests') is null
        or to_regclass('pre.starting_kits') is null
        or to_regclass('pre.character_sheets') is null then
      raise exception 'Incomplete PRE prerequisites for player news observers';
    end if;
    execute pre_admin.remap(ddl);
  end if;
end;
$migration$;
