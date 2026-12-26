-- RYT-247: the starting kit preview names its items, for Players, who cannot read the item packs,
-- and a character's screens can read whether it received its kit and whether it can claim one.
--
-- What.
--   - public.preview_starting_kit(campaign, class_key, background_key) gains a top-level `names`
--     object: {class, background, names: {<ref>: {en, es}}}. It holds the English and Spanish name
--     of every reference the returned options list (a line's ref, every member of a choice's
--     `choose`), and nothing else of the item. Names come from the base pack's items
--     (private.content_srd_pack) as private.takeable_pack_items offers them to this campaign, the
--     content the preview already reads to decide `available`: a reference whose item the campaign
--     hides, whose items category is off, or that the base pack lacks has no name and is left out.
--     A name falls back to the other language when empty and is cut to 100 characters, as
--     private.pack_entry_draft does. A reference of an option the preview leaves out (over the
--     caps) is never named. `names` is {} when nothing is named.
--   - Nothing else changes: same arguments, authorization (active members only, Forbidden 42501),
--     Invalid request (22023) for keys over 100 characters, security definer, empty search_path,
--     grants, and the class and background fields.
--   - private.starting_kit_block(campaign, character): the claim's guards, in the claim's order,
--     for the caller, without locks: 'missing' (no such character in the campaign), 'archived',
--     'incomplete' (sheet not complete), 'granted' (a kit in force), 'undone' (Player: any kit of
--     the character, undone ones included), 'history' (Player: an inventory event or gold
--     movement), 'limit' (Player: four kits of the owner in the campaign), 'no-kit' (neither the
--     class nor the background of the saved sheet has a base pack kit at the pinned version), or
--     null. The DM (as is_campaign_dm, admin access included) skips the Player guards.
--   - public.claim_starting_kit calls it, so the claim and the status cannot drift: 'missing' and
--     'archived' raise Character unavailable (42501), 'incomplete' Sheet incomplete, both before the
--     request replay as before; then 'granted' and 'undone' raise Already granted, 'history' Not a
--     new character, 'limit' Starting kit limit, 'no-kit' No starting kit. Its errors, their order,
--     its locks (campaign row, then the sheet) and its result are otherwise unchanged; the body is
--     20270214120000's with the guard statements replaced by that call.
--   - public.starting_kit_status(campaign, character) -> {status: none|granted|undone, kit_id,
--     granted_at, gold, can_claim, blocked, can_undo}. status, kit_id, granted_at and gold are the
--     character's kit in force, else its latest undone kit, else none and nulls. can_claim is
--     starting_kit_block(...) is null; blocked is its value, except 'granted', which reads null
--     (status says it). can_undo: the caller is the campaign's DM and status is granted. No item
--     list, no other character's data.
--
-- Errors (status): Forbidden (42501) for a call without a session, a caller who cannot
-- play the character (private.can_play_character: its owner while an active member, or an active
-- DM of the campaign), and a character that is not in this campaign (no existence oracle).
--
-- How. preview_starting_kit and claim_starting_kit, written whole in
-- 20270214120000_starting_kits.sql and patched by no later file, are recreated from those bodies.
--
-- Actor matrix. anon: no execution of any function here. Outsider, inactive member, DM of another
-- campaign: Forbidden on preview, claim and status. Another Player: Forbidden on claim and status
-- of a character not theirs. Player: preview; status and claim of their own characters. Active DM:
-- preview, status and claim of any character of the campaign.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists; a PRE
-- missing a function or helper these call stops the migration.
--
-- Recovery. Drop public.starting_kit_status and private.starting_kit_block after applying again
-- preview_starting_kit and claim_starting_kit from 20270214120000_starting_kits.sql (and their PRE
-- remap). No data is read or written outside the functions.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** The starting kits of a class and a background in this campaign, with the names of the items they
 * list, for the creation screens. */
create or replace function public.preview_starting_kit(target_campaign uuid, class_key text, background_key text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare class_entry jsonb; background_entry jsonb; refs text[]; class_view jsonb; background_view jsonb;
  item_names jsonb;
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
  class_view := private.starting_kit_view(class_entry -> 'start', refs);
  background_view := private.starting_kit_view(background_entry -> 'start', refs);
  -- The names of the references the returned options list, from the base pack's items this
  -- campaign offers; names only.
  with listed as (
    select distinct x.r
      from (values (class_view), (background_view)) v(k)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(v.k -> 'options') = 'array'
        then v.k -> 'options' else '[]'::jsonb end) o
      cross join lateral jsonb_array_elements(case when jsonb_typeof(o -> 'items') = 'array'
        then o -> 'items' else '[]'::jsonb end) l
      cross join lateral (select l ->> 'ref' where jsonb_typeof(l -> 'ref') = 'string'
        union all
        select c from jsonb_array_elements_text(case when jsonb_typeof(l -> 'choose') = 'array'
          then l -> 'choose' else '[]'::jsonb end) c) x(r)
     where x.r is not null),
  named as (
    select t.reference, left(coalesce(nullif(trim(t.name_en), ''), trim(t.name_es)), 100) en,
        left(coalesce(nullif(trim(t.name_es), ''), trim(t.name_en)), 100) es
      from private.takeable_pack_items(target_campaign) t
     where t.pack_id = private.content_srd_pack() and t.reference in (select r from listed))
  select coalesce(jsonb_object_agg(n.reference, jsonb_build_object('en', n.en, 'es', n.es)), '{}'::jsonb)
    into item_names
    from named n
   where coalesce(n.en, '') <> '' and coalesce(n.es, '') <> '';
  return jsonb_build_object('class', class_view, 'background', background_view, 'names', item_names);
end;
$fn$;

/** The first guard of claim_starting_kit that stops the caller for this character, in the claim's
 * order, or null (see the header). Takes no lock: the claim takes its own before calling it. */
create or replace function private.starting_kit_block(target_campaign uuid, target_character uuid)
returns text
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.is_campaign_dm(target_campaign); ch public.characters;
  sheet public.character_sheets; build_class text; build_background text;
begin
  select * into ch from public.characters c where c.campaign_id = target_campaign and c.id = target_character;
  if ch.id is null then return 'missing'; end if;
  if ch.archived_at is not null then return 'archived'; end if;
  select * into sheet from public.character_sheets s
    where s.campaign_id = target_campaign and s.character_id = target_character;
  if sheet.status is distinct from 'complete' then return 'incomplete'; end if;
  if exists (select 1 from public.starting_kits k where k.campaign_id = target_campaign
      and k.character_id = target_character and k.status = 'granted') then
    return 'granted'; end if;
  if not dm and exists (select 1 from public.starting_kits k where k.campaign_id = target_campaign
      and k.character_id = target_character) then
    return 'undone'; end if;
  if not dm and (exists (select 1 from public.inventory_events e
        where e.campaign_id = target_campaign and e.character_id = target_character)
      or exists (select 1 from public.gold_movements g
        where g.campaign_id = target_campaign and g.character_id = target_character)) then
    return 'history'; end if;
  if not dm and (select count(*) from public.starting_kits k
      where k.campaign_id = target_campaign and k.owner_id = ch.user_id) >= 4 then
    return 'limit'; end if;
  build_class := case when jsonb_typeof(sheet.build -> 'classKey') = 'string' then sheet.build ->> 'classKey' end;
  build_background := case when jsonb_typeof(sheet.build -> 'backgroundKey') = 'string'
    then sheet.build ->> 'backgroundKey' end;
  if private.starting_kit_entry(target_campaign, 'class', build_class) is null
      and private.starting_kit_entry(target_campaign, 'background', build_background) is null then
    return 'no-kit'; end if;
  return null;
end;
$fn$;

/** Gives a character its starting kit, once (see 20270214120000_starting_kits.sql for the checks and
 * the result). Its guards are private.starting_kit_block, which starting_kit_status reads too. */
create or replace function public.claim_starting_kit(target_campaign uuid, target_character uuid, choice jsonb,
  request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); block text; payload jsonb; prior private.campaign_requests;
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
  select * into ch from public.characters c where c.campaign_id = target_campaign and c.id = target_character;
  select * into sheet from public.character_sheets s
    where s.campaign_id = target_campaign and s.character_id = target_character for update;
  block := private.starting_kit_block(target_campaign, target_character);
  if block in ('missing', 'archived') then
    raise exception 'Character unavailable' using errcode = '42501'; end if;
  if block = 'incomplete' then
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

  if block in ('granted', 'undone') then raise exception 'Already granted' using errcode = 'P0001'; end if;
  if block = 'history' then raise exception 'Not a new character' using errcode = 'P0001'; end if;
  if block = 'limit' then raise exception 'Starting kit limit' using errcode = 'P0001'; end if;

  build_class := case when jsonb_typeof(sheet.build -> 'classKey') = 'string' then sheet.build ->> 'classKey' end;
  build_background := case when jsonb_typeof(sheet.build -> 'backgroundKey') = 'string'
    then sheet.build ->> 'backgroundKey' end;
  class_entry := private.starting_kit_entry(target_campaign, 'class', build_class);
  background_entry := private.starting_kit_entry(target_campaign, 'background', build_background);
  if block = 'no-kit' or (class_entry is null and background_entry is null) then
    raise exception 'No starting kit' using errcode = 'P0001'; end if;
  if block is not null then raise exception 'Invalid request' using errcode = '22023'; end if;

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

/** Whether a character received its starting kit and whether the caller can claim or undo one now
 * (see the header). */
create or replace function public.starting_kit_status(target_campaign uuid, target_character uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare kit public.starting_kits; block text; dm boolean;
begin
  if auth.uid() is null or target_campaign is null or target_character is null
      or not private.can_play_character(target_campaign, target_character)
      or not exists (select 1 from public.characters c
        where c.campaign_id = target_campaign and c.id = target_character) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  dm := private.is_campaign_dm(target_campaign);
  select * into kit from public.starting_kits k
    where k.campaign_id = target_campaign and k.character_id = target_character
    order by (k.status = 'granted') desc, k.granted_at desc, k.id limit 1;
  block := private.starting_kit_block(target_campaign, target_character);
  return jsonb_build_object('status', coalesce(kit.status, 'none'), 'kit_id', kit.id,
    'granted_at', kit.granted_at, 'gold', kit.gold, 'can_claim', block is null,
    'blocked', case when block = 'granted' then null else block end,
    'can_undo', dm and coalesce(kit.status = 'granted', false));
end;
$fn$;

revoke all on function private.starting_kit_block(uuid, uuid) from public, anon, authenticated;
revoke all on function public.preview_starting_kit(uuid, text, text),
  public.claim_starting_kit(uuid, uuid, jsonb, uuid), public.starting_kit_status(uuid, uuid) from public, anon;
grant execute on function public.preview_starting_kit(uuid, text, text),
  public.claim_starting_kit(uuid, uuid, jsonb, uuid), public.starting_kit_status(uuid, uuid) to authenticated;
$ddl$;
begin
  if to_regprocedure('public.preview_starting_kit(uuid,text,text)') is null then
    raise exception 'preview_starting_kit missing: apply 20270214120000_starting_kits.sql first';
  end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre.preview_starting_kit(uuid,text,text)') is null
        or to_regprocedure('pre.claim_starting_kit(uuid,uuid,jsonb,uuid)') is null
        or to_regclass('pre.starting_kits') is null
        or to_regclass('pre.characters') is null
        or to_regclass('pre.character_sheets') is null
        or to_regclass('pre.inventory_events') is null
        or to_regclass('pre.gold_movements') is null
        or to_regclass('pre_private.campaign_requests') is null
        or to_regprocedure('pre_private.can_play_character(uuid,uuid)') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or to_regprocedure('pre_private.starting_kit_option(jsonb,text,jsonb)') is null
        or to_regprocedure('pre_private.pack_item_definition(uuid,text)') is null
        or to_regprocedure('pre_private.grant_units(uuid,uuid,uuid,integer,text,uuid)') is null
        or to_regprocedure('pre_private.equip_stack(uuid,uuid,text,uuid)') is null
        or to_regprocedure('pre_private.recompute_armor_class(uuid,uuid)') is null
        or to_regprocedure('pre_private.move_gold(uuid,uuid,numeric,text,jsonb)') is null
        or to_regprocedure('pre_private.is_campaign_member(uuid)') is null
        or to_regprocedure('pre_private.starting_kit_entry(uuid,text,text)') is null
        or to_regprocedure('pre_private.starting_kit_ready(uuid,text[])') is null
        or to_regprocedure('pre_private.starting_kit_view(jsonb,text[])') is null
        or to_regprocedure('pre_private.takeable_pack_items(uuid)') is null
        or to_regprocedure('pre_private.content_srd_pack()') is null then
      raise exception 'Incomplete PRE starting kit prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
