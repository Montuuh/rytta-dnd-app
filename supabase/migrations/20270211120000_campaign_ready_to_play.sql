-- RYT-246: a new campaign is ready to play (owner decisions C1-C8 and K1-K7 of 20 December 2026).
--
-- What.
--   - public.campaigns.cover (null, or one of the eight painted covers). Existing rows stay null and
--     the hub keeps deriving theirs from the id.
--   - create_campaign_with_content gains five defaulted arguments: modules, cover, basic_items,
--     item_language and request_id. It is dropped and created again, so calls with the first three
--     arguments (clients cached before this release) keep working and behave as before.
--       modules: null keeps the column default (['party']); otherwise at most 12 entries, without
--         nulls, stored deduplicated and sorted (the campaigns_player_modules_valid check limits the
--         keys). The column default and create_campaign do not change.
--       cover: one of city, coast, desert, forest, frost, mountains, swamp, underdark.
--       basic_items: brings in the basic set (private.bring_basic_set) after the content is set.
--       item_language: 'es' or 'en', the language the basic items are named in.
--       request_id: the same account repeating it gets the same campaign back
--         (private.campaign_create_requests); another account gets Request mismatch.
--     A call that uses any of the five gets a row in public.campaign_starts: that row is what makes a
--     campaign "new" for the app (the prep card and the storeroom notice).
--   - private.pack_entry_draft(name_en, name_es, data, item_language): the validated item draft of
--     a pack entry with its value_gp, taken out of take_pack_item, which now calls it ('es', as
--     before). An entry whose price does not validate now reads Item unavailable in take_pack_item
--     (it read Invalid request); every other answer is unchanged.
--   - private.bring_basic_set(campaign, language): every row of private.takeable_pack_items except
--     treasure and quest items, not yet in the storeroom (archived ones included), as storeroom
--     items with origin srd and the pack reference in basic_key, as take_pack_item brings them; an
--     entry whose draft does not validate is skipped, and so is a reference that
--     item_definitions_basic_key_check refuses ('<pack ref>--<key>' of a pack whose ref starts with
--     a digit), which would otherwise abort the creation. At most 500. This is the client's "basic"
--     preset of the storeroom's pack view (presetRows in src/features/inventory/domain/pack-choice.ts);
--     tests/database/campaign-ready.test.ts keeps the two equal. No picture is copied (K3).
--   - public.count_basic_items(chosen): how many items the basic set would bring for that content,
--     with the checks creation makes, for the create screen.
--   - public.campaign_starts (campaign_id, starter_item_ids, starter_notice, prep_hidden,
--     created_at): RLS on, no client grant. get_campaign_start reads it with the counts the prep card
--     needs; update_campaign_start closes the storeroom notice or hides the card (K5, for every DM);
--     undo_starter_items archives exactly the recorded items through set_items_archived (its
--     request id, campaign lock and Open orders refusal) and marks the notice undone.
--   - list_my_campaigns_with_modules returns cover; the admin access union of 20261216120000 stays.
--
-- Actor matrix.
--   anon: no execution of any function here, no access to either table.
--   signed-in account: create_campaign_with_content and count_basic_items; a pack that is not
--     offered to the new campaign (private and not theirs, unpublished, unknown) or a category the
--     pack lacks is Invalid request, and nothing is created.
--   outsider, inactive member, Player, DM of another campaign: Forbidden on get_campaign_start,
--     update_campaign_start and undo_starter_items.
--   active DM of the campaign (also through admin access): the three start functions.
--   public.campaign_starts and private.campaign_create_requests: no grant to anon or authenticated.
--
-- Idempotency and races. Creation with a request id takes a transaction advisory lock on the id and
-- records the campaign in the same transaction. Undo uses set_items_archived's request ledger under
-- the campaign lock; update_campaign_start locks the start row and is idempotent.
--
-- Account deletion. Both new tables go with their campaign (on delete cascade). A creation request
-- goes with its account (on delete cascade), and delete_my_account removes them in production and in
-- PRE (where the shared Auth user is not deleted).
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing existing is deleted or rewritten; no row is updated. To undo: drop the new
-- functions and both tables, drop campaigns.cover, apply again create_campaign_with_content from
-- 20261222120000_campaign_content_choice.sql, take_pack_item from
-- 20270114120000_players_take_pack_items.sql and list_my_campaigns_with_modules from
-- 20261216120000_super_admin_role.sql, and remove the campaign_create_requests statement from
-- delete_my_account.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.campaigns add column if not exists cover text;
alter table public.campaigns drop constraint if exists campaigns_cover_valid;
alter table public.campaigns add constraint campaigns_cover_valid check (cover is null
  or cover in ('city', 'coast', 'desert', 'forest', 'frost', 'mountains', 'swamp', 'underdark'));

create table if not exists public.campaign_starts (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  starter_item_ids uuid[] not null default '{}' check (cardinality(starter_item_ids) <= 500),
  starter_notice text not null default 'closed' check (starter_notice in ('open', 'closed', 'undone')),
  prep_hidden boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.campaign_starts enable row level security;
revoke all on public.campaign_starts from public, anon, authenticated;

create table if not exists private.campaign_create_requests (
  request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists campaign_create_requests_user on private.campaign_create_requests (user_id);
create index if not exists campaign_create_requests_campaign on private.campaign_create_requests (campaign_id);
alter table private.campaign_create_requests enable row level security;
revoke all on private.campaign_create_requests from public, anon, authenticated;

/** The shape of a content choice: [{pack, category}], at most 200. */
create or replace function private.content_choice_ok(chosen jsonb) returns boolean
language plpgsql immutable set search_path = '' as $fn$
begin
  return chosen is not null and jsonb_typeof(chosen) = 'array' and jsonb_array_length(chosen) <= 200
    and octet_length(chosen::text) <= 16384
    and not exists (select 1 from jsonb_array_elements(chosen) e
      where case when jsonb_typeof(e) <> 'object' then true
        else (select count(*) from jsonb_object_keys(e)) <> 2
          or coalesce(lower(e ->> 'pack'), '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or coalesce(e ->> 'category', '') not in ('creatures', 'spells', 'classes', 'rules', 'items') end);
end;
$fn$;

/** A pack entry as a storeroom item draft (validated by item_draft) with its value_gp. */
create or replace function private.pack_entry_draft(name_en text, name_es text, data jsonb,
  item_language text) returns jsonb
language plpgsql stable set search_path = '' as $fn$
declare en_name text; es_name text; en_text text; es_text text; category text; draft jsonb;
  price numeric;
begin
  if item_language is null or item_language not in ('en', 'es') or data is null
      or jsonb_typeof(data) <> 'object' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  en_name := left(coalesce(nullif(trim(name_en), ''), trim(name_es)), 100);
  es_name := left(coalesce(nullif(trim(name_es), ''), trim(name_en)), 100);
  en_text := coalesce(nullif(data #>> '{en,description}', ''), data #>> '{es,description}', '');
  es_text := coalesce(nullif(data #>> '{es,description}', ''), data #>> '{en,description}', '');
  category := data #>> '{index,category}';
  draft := private.item_draft(jsonb_build_object(
    'name', case item_language when 'en' then en_name else es_name end,
    'description', case item_language when 'en' then en_text else es_text end,
    'translations', jsonb_build_object(
      'en', jsonb_build_object('name', en_name, 'description', en_text),
      'es', jsonb_build_object('name', es_name, 'description', es_text)),
    'category', category,
    'icon', coalesce(data #>> '{index,icon}', case category when 'weapon' then 'sword'
      when 'armor' then 'shirt' when 'shield' then 'shield' when 'gear' then 'backpack'
      when 'consumable' then 'flask-conical' when 'ammo' then 'feather' when 'tool' then 'wrench'
      when 'treasure' then 'gem' when 'quest' then 'scroll' else 'package' end),
    'slot_kind', coalesce(data #>> '{index,slot_kind}', 'none'),
    'rarity', 'common',
    'properties', coalesce(data #> '{index,properties}', '{}'::jsonb),
    'weight_lb', coalesce(data #> '{index,weightLb}', '0'::jsonb)));
  price := case when jsonb_typeof(data #> '{index,costCp}') = 'number'
    then private.money_value(to_jsonb(round((data #>> '{index,costCp}')::numeric / 100, 2)), 100000000) end;
  return draft || jsonb_build_object('value_gp', price);
end;
$fn$;

/** Whether a pack entry makes a valid storeroom item. */
create or replace function private.pack_entry_valid(name_en text, name_es text, data jsonb)
returns boolean
language plpgsql stable set search_path = '' as $fn$
begin
  perform private.pack_entry_draft(name_en, name_es, data, 'es');
  return true;
exception when invalid_parameter_value then
  return false;
end;
$fn$;

/** Brings the basic set of the campaign's item packs into its storeroom; returns the new item ids. */
create or replace function private.bring_basic_set(target_campaign uuid, item_language text)
returns uuid[]
language plpgsql security definer set search_path = '' as $fn$
declare entry record; draft jsonb; brought uuid[] := '{}'; created uuid;
begin
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if item_language is null or item_language not in ('en', 'es') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  for entry in select t.* from private.takeable_pack_items(target_campaign) t
      where coalesce(t.data #>> '{index,category}', '') not in ('treasure', 'quest')
        and t.reference ~ '^[a-z][A-Za-z0-9_-]{0,79}$'
        and not exists (select 1 from public.item_definitions d
          where d.campaign_id = target_campaign and d.basic_key = t.reference)
      order by t.reference loop
    exit when cardinality(brought) >= 500;
    begin
      draft := private.pack_entry_draft(entry.name_en, entry.name_es, entry.data, item_language);
    exception when invalid_parameter_value then
      continue;
    end;
    insert into public.item_definitions(campaign_id, name, category, icon, rarity, weight_lb, value_gp,
      description, translations, slot_kind, properties, origin, basic_key, created_by)
    values (target_campaign, draft ->> 'name', draft ->> 'category', draft ->> 'icon', draft ->> 'rarity',
      (draft ->> 'weight_lb')::numeric, (draft ->> 'value_gp')::numeric, draft ->> 'description',
      draft -> 'translations', draft ->> 'slot_kind', draft -> 'properties', 'srd', entry.reference,
      auth.uid())
    returning id into created;
    brought := brought || created;
  end loop;
  return brought;
end;
$fn$;

/** How many items the basic set brings for this content choice (the create screen's number). */
create or replace function public.count_basic_items(chosen jsonb) returns integer
language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); srd uuid := private.content_srd_pack(); editor boolean;
  total integer;
begin
  if viewer is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  if not private.content_choice_ok(chosen) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  editor := private.is_content_editor();
  -- The checks create_campaign_with_content makes, for a campaign that does not exist yet.
  if exists (select 1 from (select distinct lower(e ->> 'pack')::uuid pack, e ->> 'category' category
        from jsonb_array_elements(chosen) e) k
      where not exists (select 1 from public.content_packs p
          where p.id = k.pack and p.version > 0
            and (p.visibility = 'public' or (editor and p.visibility = 'private' and p.owner_id = viewer)))
        or not exists (select 1 from public.content_entry_versions v
          where v.pack_id = k.pack and private.content_category(v.kind) = k.category)) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  -- private.takeable_pack_items over the chosen item packs at their current version.
  select count(*)::integer into total
    from (select distinct on (r.reference) r.*
            from (select a.name_en, a.name_es, a.data, c.position,
                    case when a.data #>> '{index,key}' is not null and (c.id = srd or c.slug = 'rytta-basics')
                           then a.data #>> '{index,key}'
                         when c.id = srd then a.key
                         else private.content_pack_ref(c.id) || '--' || a.key end reference
                    from (select p.id, p.slug, p.version,
                            row_number() over (order by (p.id = srd) desc, p.title_en, p.id) position
                            from public.content_packs p
                           where p.id in (select lower(e ->> 'pack')::uuid from jsonb_array_elements(chosen) e
                             where e ->> 'category' = 'items')) c
                    cross join lateral private.content_at(c.id, 'items', c.version) a
                   where a.kind = 'item' and jsonb_typeof(a.data -> 'index') = 'object'
                     and coalesce(a.data #>> '{index,rarity}', 'common') = 'common') r
           order by r.reference, r.position) x
   where coalesce(x.data #>> '{index,category}', '') not in ('treasure', 'quest')
     and x.reference ~ '^[a-z][A-Za-z0-9_-]{0,79}$'
     and private.pack_entry_valid(x.name_en, x.name_es, x.data);
  return least(total, 500);
end;
$fn$;

/** Creates a campaign with exactly the chosen pack categories enabled, and optionally what Players
 * see, its cover and the basic set. Replaces 20261222120000_campaign_content_choice.sql. */
drop function if exists public.create_campaign_with_content(text, text, jsonb);
create or replace function public.create_campaign_with_content(campaign_name text,
  campaign_description text, chosen jsonb, modules text[] default null, cover text default null,
  basic_items boolean default false, item_language text default 'es', request_id uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); new_id uuid; srd uuid := private.content_srd_pack(); pick record;
  row_content record; current_version integer; normalized text[];
  prior private.campaign_create_requests; brought uuid[] := '{}';
  language_code text := coalesce(item_language, 'es');
  started boolean := modules is not null or cover is not null or coalesce(basic_items, false)
    or request_id is not null;
begin
  if not private.content_choice_ok(chosen)
      or (modules is not null and (cardinality(modules) > 12 or coalesce(array_ndims(modules), 1) > 1
        or array_position(modules, null) is not null))
      or (create_campaign_with_content.cover is not null and create_campaign_with_content.cover not in
        ('city', 'coast', 'desert', 'forest', 'frost', 'mountains', 'swamp', 'underdark'))
      or language_code not in ('en', 'es') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if create_campaign_with_content.request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('create_campaign_with_content:'
      || create_campaign_with_content.request_id::text, 0));
    select * into prior from private.campaign_create_requests r
      where r.request_id = create_campaign_with_content.request_id;
    if prior.request_id is not null then
      if prior.user_id <> viewer then raise exception 'Request mismatch' using errcode = '22023'; end if;
      return prior.campaign_id;
    end if;
  end if;
  new_id := public.create_campaign(campaign_name, coalesce(campaign_description, ''));
  if modules is not null then
    select coalesce(array_agg(distinct m order by m), array[]::text[]) into normalized from unnest(modules) m;
    update public.campaigns c set player_modules = normalized where c.id = new_id;
  end if;
  if create_campaign_with_content.cover is not null then
    update public.campaigns c set cover = create_campaign_with_content.cover where c.id = new_id;
  end if;
  -- Defaults the DM did not choose are turned off (they keep their row, as Content does). The SRD
  -- creatures go through the bestiary record, as set_campaign_content does.
  for row_content in select c.pack_id, c.category from public.campaign_content c
      where c.campaign_id = new_id and c.enabled
        and not exists (select 1 from jsonb_array_elements(chosen) e
          where lower(e ->> 'pack')::uuid = c.pack_id and e ->> 'category' = c.category) loop
    if row_content.pack_id = srd and row_content.category = 'creatures' then
      delete from public.campaign_srd_bestiary b where b.campaign_id = new_id;
    else
      update public.campaign_content c set enabled = false, updated_at = now()
       where c.campaign_id = new_id and c.pack_id = row_content.pack_id
         and c.category = row_content.category;
    end if;
  end loop;
  for pick in select distinct lower(e ->> 'pack')::uuid pack, e ->> 'category' category
      from jsonb_array_elements(chosen) e loop
    -- The caller's own private pack is offered to the campaign they create.
    if private.is_content_editor() and exists (select 1 from public.content_packs p
        where p.id = pick.pack and p.visibility = 'private' and p.version > 0
          and p.owner_id = viewer) then
      insert into public.content_pack_offers (pack_id, campaign_id, added_by)
        values (pick.pack, new_id, viewer) on conflict do nothing;
    end if;
    if exists (select 1 from public.campaign_content c where c.campaign_id = new_id
        and c.pack_id = pick.pack and c.category = pick.category and c.enabled) then
      continue;
    end if;
    if not private.content_offered(pick.pack, new_id) or not exists (select 1
        from public.content_entry_versions v
        where v.pack_id = pick.pack and private.content_category(v.kind) = pick.category) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    if pick.pack = srd and pick.category = 'creatures' then
      insert into public.campaign_srd_bestiary (campaign_id) values (new_id) on conflict do nothing;
    else
      select p.version into current_version from public.content_packs p where p.id = pick.pack;
      insert into public.campaign_content (campaign_id, pack_id, category, version, updated_by)
        values (new_id, pick.pack, pick.category, current_version, viewer)
        on conflict (campaign_id, pack_id, category) do update set enabled = true, updated_at = now();
    end if;
  end loop;
  if coalesce(basic_items, false) then
    brought := private.bring_basic_set(new_id, language_code);
  end if;
  if started then
    insert into public.campaign_starts (campaign_id, starter_item_ids, starter_notice)
      values (new_id, brought, case when cardinality(brought) > 0 then 'open' else 'closed' end);
  end if;
  if create_campaign_with_content.request_id is not null then
    insert into private.campaign_create_requests (request_id, user_id, campaign_id)
      values (create_campaign_with_content.request_id, viewer, new_id);
  end if;
  return new_id;
end;
$fn$;

/** The start of a new campaign for its DM: null for campaigns created before RYT-246. */
create or replace function public.get_campaign_start(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare s public.campaign_starts;
begin
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into s from public.campaign_starts x where x.campaign_id = target_campaign;
  if s.campaign_id is null then return null; end if;
  return jsonb_build_object(
    'starter_count', cardinality(s.starter_item_ids),
    'starter_live', (select count(*) from public.item_definitions d
      where d.campaign_id = target_campaign and d.id = any(s.starter_item_ids) and not d.archived),
    'starter_notice', s.starter_notice,
    'prep_hidden', s.prep_hidden,
    'storeroom_live', (select count(*) from public.item_definitions d
      where d.campaign_id = target_campaign and not d.archived),
    'session_started', exists (select 1 from public.chronicle_sessions x where x.campaign_id = target_campaign)
      or exists (select 1 from public.encounters e
        where e.campaign_id = target_campaign and e.status <> 'draft'));
end;
$fn$;

/** Closes the storeroom notice or hides the prep card, for every DM of the campaign. Idempotent. */
create or replace function public.update_campaign_start(target_campaign uuid, change text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
begin
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if change is null or change not in ('close_notice', 'hide_prep') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaign_starts s where s.campaign_id = target_campaign for update;
  if not found then raise exception 'Invalid request' using errcode = '22023'; end if;
  if change = 'close_notice' then
    update public.campaign_starts s set starter_notice = 'closed'
     where s.campaign_id = target_campaign and s.starter_notice = 'open';
  else
    update public.campaign_starts s set prep_hidden = true where s.campaign_id = target_campaign;
  end if;
  return public.get_campaign_start(target_campaign);
end;
$fn$;

/** Takes the basic set brought in at creation out of the storeroom (archives exactly those items). */
create or replace function public.undo_starter_items(target_campaign uuid, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare ids uuid[]; result jsonb;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select s.starter_item_ids into ids from public.campaign_starts s
    where s.campaign_id = target_campaign for update;
  if ids is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select coalesce(array_agg(d.id order by d.id), '{}') into ids from public.item_definitions d
    where d.campaign_id = target_campaign and d.id = any(ids);
  if cardinality(ids) = 0 then
    result := jsonb_build_object('changed', '[]'::jsonb, 'changed_count', 0, 'unchanged_count', 0,
      'archived_listings', 0);
  else
    result := public.set_items_archived(target_campaign, ids, true, undo_starter_items.request_id);
  end if;
  update public.campaign_starts s set starter_notice = 'undone' where s.campaign_id = target_campaign;
  return result;
end;
$fn$;

/** Players take common pack items (RYT-222); the draft now comes from private.pack_entry_draft.
 * Replaces 20270114120000_players_take_pack_items.sql. */
create or replace function public.take_pack_item(target_campaign uuid, target_character uuid,
  target_pack uuid, entry_key text, amount integer, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('take_pack_item', target_campaign, target_character, target_pack,
    entry_key, amount);
  replay jsonb; entry record; draft jsonb; definition public.item_definitions;
  granted jsonb; created boolean := false;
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
    begin
      draft := private.pack_entry_draft(entry.name_en, entry.name_es, entry.data, 'es');
    exception when invalid_parameter_value then
      raise exception 'Item unavailable' using errcode = '42501';
    end;
    insert into public.item_definitions(campaign_id, name, category, icon, rarity, weight_lb, value_gp,
      description, translations, slot_kind, properties, origin, basic_key, created_by)
    values (target_campaign, draft ->> 'name', draft ->> 'category', draft ->> 'icon', draft ->> 'rarity',
      (draft ->> 'weight_lb')::numeric, (draft ->> 'value_gp')::numeric, draft ->> 'description',
      draft -> 'translations', draft ->> 'slot_kind', draft -> 'properties', 'srd', entry.reference, auth.uid())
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

/** The caller's campaigns with their settings and cover. Replaces 20261216120000_super_admin_role.sql. */
drop function if exists public.list_my_campaigns_with_modules();
create function public.list_my_campaigns_with_modules()
returns table(id uuid, name text, description text, created_at timestamptz, role text,
  player_modules text[], party_level integer, dice_mode text, roll_visibility text, cover text)
language sql stable security definer set search_path = '' as $fn$
  select x.id, x.name, x.description, x.created_at, x.role, x.player_modules, x.party_level,
      x.dice_mode, x.roll_visibility, x.cover
    from (
      select distinct on (c.id) c.id, c.name, c.description, c.created_at, m.role,
          c.player_modules, c.party_level, c.dice_mode, c.roll_visibility, c.cover
        from public.campaigns c
        join (select y.campaign_id, y.role from public.campaign_members y
                where y.user_id = (select auth.uid()) and y.active
              union all
              select a, 'dm' from private.admin_access_campaign_ids() a) m on m.campaign_id = c.id
        order by c.id, (m.role = 'dm') desc) x
    order by x.created_at desc, x.id;
$fn$;

revoke all on function private.content_choice_ok(jsonb), private.pack_entry_draft(text, text, jsonb, text),
  private.pack_entry_valid(text, text, jsonb), private.bring_basic_set(uuid, text)
  from public, anon, authenticated;
revoke all on function public.count_basic_items(jsonb),
  public.create_campaign_with_content(text, text, jsonb, text[], text, boolean, text, uuid),
  public.get_campaign_start(uuid), public.update_campaign_start(uuid, text),
  public.undo_starter_items(uuid, uuid), public.take_pack_item(uuid, uuid, uuid, text, integer, uuid),
  public.list_my_campaigns_with_modules() from public, anon;
grant execute on function public.count_basic_items(jsonb),
  public.create_campaign_with_content(text, text, jsonb, text[], text, boolean, text, uuid),
  public.get_campaign_start(uuid), public.update_campaign_start(uuid, text),
  public.undo_starter_items(uuid, uuid), public.take_pack_item(uuid, uuid, uuid, text, integer, uuid),
  public.list_my_campaigns_with_modules() to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.item_definitions') is null
        or to_regclass('pre.chronicle_sessions') is null
        or to_regclass('pre.encounters') is null
        or to_regclass('pre.campaign_content') is null
        or to_regclass('pre.content_pack_offers') is null
        or to_regclass('pre.campaign_srd_bestiary') is null
        or to_regprocedure('pre.create_campaign(text,text)') is null
        or to_regprocedure('pre.set_items_archived(uuid,uuid[],boolean,uuid)') is null
        or to_regprocedure('pre_private.item_draft(jsonb)') is null
        or to_regprocedure('pre_private.money_value(jsonb,numeric)') is null
        or to_regprocedure('pre_private.content_at(uuid,text,integer)') is null
        or to_regprocedure('pre_private.content_offered(uuid,uuid)') is null
        or to_regprocedure('pre_private.content_pack_ref(uuid)') is null
        or to_regprocedure('pre_private.content_srd_pack()') is null
        or to_regprocedure('pre_private.content_category(text)') is null
        or to_regprocedure('pre_private.is_content_editor()') is null
        or to_regprocedure('pre_private.admin_access_campaign_ids()') is null
        or to_regprocedure('pre_private.takeable_pack_items(uuid)') is null
        or to_regprocedure('pre_private.take_allowed(uuid)') is null
        or to_regprocedure('pre_private.grant_units(uuid,uuid,uuid,integer,text,uuid)') is null then
      raise exception 'Incomplete PRE campaign start prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account also removes its campaign creation requests, in production and in PRE
-- (where the shared Auth user is not deleted).
do $deletion$
declare env text; helper text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null or to_regclass(helper || '.campaign_create_requests') is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.campaign_create_requests') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'delete from %1$s.campaign_create_requests where user_id = viewer; %2$s', helper, anchor));
  end loop;
end;
$deletion$;
