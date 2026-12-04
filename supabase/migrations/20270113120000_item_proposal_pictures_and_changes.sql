-- RYT-220, RYT-221 (data), RYT-224: pictures on item proposals, proposals that change an item a
-- character carries, and the cosmetic fields of a Player's own copy (owner answers of 3 December
-- 2026: P1 A, P2 A, P3 B, P8 A, P9 A, P10 A).
--
-- What.
--   - public.item_proposals gains
--       kind ('new' or 'change'); a change names the item a character carries (target_item_id) and
--       its definition (target_definition_id) with the definition revision it was proposed against
--       (base_revision);
--       image_path: an optional picture in the private item-images bucket at
--       <env>/<campaign>/<proposal>/<uuid>.<webp|png|jpg>;
--       balance_note: up to 1000 characters the Forge writes when it drafts a proposal, shown to the
--       DM in the review (no secret: the Player who asked has read it);
--       applied_to: for an accepted change, 'copy' (a variant for that stack) or 'campaign'.
--   - public.inventory_items gains custom_name (1..100 characters) and image_path (a picture at
--     <env>/<campaign>/<stack>/<uuid>.<ext>): the cosmetic fields of one copy, which its Player edits
--     without approval (notes already existed).
--   - propose_item (same signature) keeps a draft's balance_note. propose_item_change: the Player
--     of a character proposes a change to a stack it carries; one pending change per stack.
--   - set_proposal_image: the proposer sets or clears the picture of a pending proposal.
--   - resolve_item_proposal (same signature) gives an accepted new item the proposal's picture and
--     refuses change proposals. resolve_item_change: the DM accepts a change for the copy (a new
--     definition from the item with the change applied; the stack moves to it, unequipped when its
--     slot no longer fits) or for the campaign (the item itself changes for every holder), or
--     rejects it with a note. The DM may edit the change and set a price; a Player never sets one.
--   - set_item_copy: the Player of the character (or the DM) sets the custom name, notes and picture
--     of one stack.
--   - proposal_json adds the new fields, the item as it is now for a change, and for the DM how
--     many other characters carry it.
--   - private.item_image_access (the global storage router) also serves proposal pictures (written
--     by the proposer while pending, read by the proposer and the DM, and once accepted by whoever
--     may read the item it became) and copy pictures (written by the character's Player or the DM,
--     read by active members).
--
-- Actor matrix.
--   anon: no execution, no media access.
--   outsider, inactive member, DM of another campaign: Forbidden (42501) on every RPC; no media.
--   Player: propose_item_change and set_item_copy only for stacks of their own active characters;
--     set_proposal_image only for their own pending proposals; never resolve_item_change.
--   active DM of the campaign: resolve_item_change, set_item_copy on any stack, every picture.
--
-- Every write is idempotent by request id (inventory or shop request ledger) and checks a
-- revision where a row is changed. Bounds: the propose_item quotas (20 pending, 100 a day per
-- character) also count change proposals.
--
-- Data. Columns with defaults, no rewrite of existing values; existing proposals are kind 'new'.
-- No sequences, identity columns, views, generated columns or custom types (PRE ETL).
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists. The
-- storage router is global and dispatches to the helpers of the path's environment.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.item_proposals
  add column if not exists kind text not null default 'new',
  add column if not exists target_definition_id uuid,
  add column if not exists target_item_id uuid,
  add column if not exists base_revision bigint,
  add column if not exists image_path text,
  add column if not exists balance_note text not null default '',
  add column if not exists applied_to text;
alter table public.item_proposals
  add constraint item_proposals_kind_check check (kind in ('new', 'change')),
  add constraint item_proposals_change_check check ((kind = 'change') =
    (target_definition_id is not null and target_item_id is not null and base_revision is not null)),
  add constraint item_proposals_image_check check (image_path is null or image_path ~
    '^(public|pre)/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](webp|png|jpg)$'),
  add constraint item_proposals_balance_check check (char_length(balance_note) <= 1000),
  add constraint item_proposals_applied_check check (applied_to is null
    or (kind = 'change' and status = 'accepted' and applied_to in ('copy', 'campaign'))),
  add constraint item_proposals_target_fk foreign key (campaign_id, target_definition_id)
    references public.item_definitions(campaign_id, id);
create index if not exists item_proposals_target_definition
  on public.item_proposals(campaign_id, target_definition_id);
create index if not exists item_proposals_target_item on public.item_proposals(target_item_id)
  where kind = 'change' and status = 'pending';

alter table public.inventory_items
  add column if not exists custom_name text,
  add column if not exists image_path text;
alter table public.inventory_items
  add constraint inventory_items_custom_name_check check (custom_name is null
    or char_length(trim(custom_name)) between 1 and 100),
  add constraint inventory_items_image_check check (image_path is null or image_path ~
    '^(public|pre)/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](webp|png|jpg)$');

-- The environment of this copy of the functions, from its own table name.
create or replace function private.item_media_environment() returns text
language sql stable set search_path = '' as $fn$
  select case when 'public.item_definitions'::regclass::text like 'pre.%' then 'pre' else 'public' end
$fn$;
revoke all on function private.item_media_environment() from public, anon, authenticated;

create or replace function private.item_media_exists(object_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare found_object boolean;
begin
  if to_regclass('media.files') is null then return false; end if;
  execute 'select exists (select 1 from media.files where bucket_id = ''item-images'' and name = $1)'
    into found_object using object_name;
  return coalesce(found_object, false);
end;
$fn$;
revoke all on function private.item_media_exists(text) from public, anon, authenticated;

-- Proposal pictures: the proposer writes while pending (the DM may too, to clean up); the
-- proposer and the DM read; once accepted, whoever may read the item it became.
create or replace function private.proposal_image_ok(target_campaign uuid, target_proposal uuid,
  object_name text, writing boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare p public.item_proposals;
begin
  select * into p from public.item_proposals where campaign_id = target_campaign and id = target_proposal;
  if p.id is null or not private.is_campaign_member(target_campaign) then return false; end if;
  if private.is_campaign_dm(target_campaign) then return true; end if;
  if writing then return p.status = 'pending' and p.proposed_by = auth.uid(); end if;
  return (p.proposed_by = auth.uid() and (p.status = 'pending' or p.image_path = object_name))
    or (p.resolved_definition_id is not null
      and private.can_read_item_image(target_campaign, p.resolved_definition_id, object_name));
end;
$fn$;
revoke all on function private.proposal_image_ok(uuid, uuid, text, boolean) from public, anon, authenticated;

-- Copy pictures: the character's Player or the DM writes; active members read.
create or replace function private.copy_image_ok(target_campaign uuid, target_item uuid,
  writing boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare stack public.inventory_items;
begin
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item;
  if stack.id is null then return false; end if;
  if writing then return private.can_play_character(target_campaign, stack.character_id); end if;
  return private.is_campaign_member(target_campaign);
end;
$fn$;
revoke all on function private.copy_image_ok(uuid, uuid, boolean) from public, anon, authenticated;

create or replace function private.proposal_json(p public.item_proposals, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare current public.item_definitions;
begin
  if p.kind = 'change' then
    select * into current from public.item_definitions
      where campaign_id = p.campaign_id and id = p.target_definition_id;
  end if;
  return jsonb_build_object('id', p.id, 'character_id', p.character_id,
    'character_name', (select c.name from public.characters c where c.id = p.character_id),
    'proposed_by_you', p.proposed_by is not distinct from auth.uid(),
    'proposer_name', case when dm then private.member_name(p.proposed_by) end,
    'draft', p.draft, 'quantity', p.quantity, 'status', p.status, 'dm_note', p.dm_note,
    'resolved_definition_id', p.resolved_definition_id, 'revision', p.revision,
    'created_at', p.created_at, 'updated_at', p.updated_at, 'resolved_at', p.resolved_at,
    'kind', p.kind, 'image_path', p.image_path, 'balance_note', p.balance_note,
    'applied_to', p.applied_to, 'target_item_id', p.target_item_id,
    'target_definition_id', p.target_definition_id, 'base_revision', p.base_revision,
    'current', case when current.id is not null then jsonb_build_object('name', current.name,
      'category', current.category, 'icon', current.icon, 'rarity', current.rarity,
      'weight_lb', current.weight_lb, 'description', current.description,
      'translations', current.translations, 'slot_kind', current.slot_kind,
      'properties', current.properties, 'image_path', current.image_path,
      'value_gp', case when dm then current.value_gp end, 'basic_key', current.basic_key,
      'revision', current.revision, 'archived', current.archived) end,
    'other_holders', case when dm and current.id is not null then (
      select count(distinct i.character_id) from public.inventory_items i
       where i.campaign_id = p.campaign_id and i.definition_id = current.id and i.quantity > 0
         and i.character_id <> p.character_id) end);
end;
$fn$;
revoke all on function private.proposal_json(public.item_proposals, boolean) from public, anon, authenticated;

create or replace function private.proposal_balance(draft jsonb) returns text
language plpgsql immutable set search_path = '' as $fn$
begin
  if draft is null or not draft ? 'balance_note' or jsonb_typeof(draft -> 'balance_note') = 'null' then
    return ''; end if;
  if jsonb_typeof(draft -> 'balance_note') <> 'string' then
    raise exception 'Invalid request' using errcode = '22023', detail = 'balance_note'; end if;
  return private.check_text(draft ->> 'balance_note', 1000, true);
end;
$fn$;
revoke all on function private.proposal_balance(jsonb) from public, anon, authenticated;

-- Same contract as before; a draft may carry the Forge's balance note.
create or replace function public.propose_item(target_campaign uuid, target_character uuid, draft jsonb,
  quantity integer, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb; replay jsonb; normalized jsonb; suggested numeric; saved public.item_proposals;
  balance text;
begin
  perform 1 from public.campaigns where id = target_campaign for update;
  if target_character is null or not private.can_play_character(target_campaign, target_character) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if draft is null or jsonb_typeof(draft) <> 'object' then raise exception 'Invalid request' using errcode = '22023'; end if;
  if draft ? 'value_gp' or draft ? 'is_template' or draft ? 'basic_key' or draft ? 'origin' then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  normalized := private.item_draft(draft);
  suggested := private.money_value(draft -> 'suggested_value_gp', 100000000);
  if suggested is not null then normalized := normalized || jsonb_build_object('suggested_value_gp', suggested); end if;
  balance := private.proposal_balance(draft);
  payload := jsonb_build_array('propose_item', target_campaign, target_character, normalized, quantity)
    || case when balance <> '' then jsonb_build_array(balance) else '[]'::jsonb end;
  replay := private.inventory_begin(target_campaign, target_character, request_id, payload);
  if replay is not null then return replay; end if;
  if not exists (select 1 from public.characters c where c.campaign_id = target_campaign
      and c.id = target_character and c.archived_at is null) then
    raise exception 'Character unavailable' using errcode = '42501'; end if;
  if quantity is null or quantity not between 1 and 1000 then
    raise exception 'Invalid quantity' using errcode = '22023'; end if;
  if (select count(*) from public.item_proposals p where p.campaign_id = target_campaign
      and p.character_id = target_character and p.status = 'pending') >= 20
      or (select count(*) from public.item_proposals p where p.campaign_id = target_campaign
      and p.character_id = target_character and p.created_at > now() - interval '24 hours') >= 100 then
    raise exception 'Too many proposals' using errcode = 'P0001'; end if;
  insert into public.item_proposals(campaign_id, character_id, proposed_by, draft, quantity, balance_note)
    values (target_campaign, target_character, auth.uid(), normalized, quantity, balance) returning * into saved;
  return private.inventory_finish(request_id, payload,
    jsonb_build_object('id', saved.id, 'status', saved.status, 'revision', saved.revision));
end;
$fn$;

-- The Player of a character proposes a change to an item it carries: the whole item as it should
-- be. One pending change per stack; the propose_item quotas apply.
create or replace function public.propose_item_change(target_campaign uuid, target_item uuid, draft jsonb,
  request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb; replay jsonb; normalized jsonb; suggested numeric; saved public.item_proposals;
  stack public.inventory_items; item public.item_definitions; balance text;
begin
  perform 1 from public.campaigns where id = target_campaign for update;
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item;
  if stack.id is null or not private.can_play_character(target_campaign, stack.character_id) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if draft is null or jsonb_typeof(draft) <> 'object' then raise exception 'Invalid request' using errcode = '22023'; end if;
  if draft ? 'value_gp' or draft ? 'is_template' or draft ? 'basic_key' or draft ? 'origin' then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  normalized := private.item_draft(draft);
  suggested := private.money_value(draft -> 'suggested_value_gp', 100000000);
  if suggested is not null then normalized := normalized || jsonb_build_object('suggested_value_gp', suggested); end if;
  balance := private.proposal_balance(draft);
  payload := jsonb_build_array('propose_item_change', target_campaign, target_item, normalized, balance);
  replay := private.inventory_begin(target_campaign, stack.character_id, request_id, payload);
  if replay is not null then return replay; end if;
  select * into stack from public.inventory_items where id = target_item for update;
  select * into item from public.item_definitions
    where campaign_id = target_campaign and id = stack.definition_id;
  if stack.quantity <= 0 or item.archived or item.is_template or not exists (select 1 from public.characters c
      where c.campaign_id = target_campaign and c.id = stack.character_id and c.archived_at is null) then
    raise exception 'Item unavailable' using errcode = '42501'; end if;
  if exists (select 1 from public.item_proposals p where p.campaign_id = target_campaign
      and p.kind = 'change' and p.target_item_id = target_item and p.status = 'pending') then
    raise exception 'Change pending' using errcode = 'P0001'; end if;
  if (select count(*) from public.item_proposals p where p.campaign_id = target_campaign
      and p.character_id = stack.character_id and p.status = 'pending') >= 20
      or (select count(*) from public.item_proposals p where p.campaign_id = target_campaign
      and p.character_id = stack.character_id and p.created_at > now() - interval '24 hours') >= 100 then
    raise exception 'Too many proposals' using errcode = 'P0001'; end if;
  insert into public.item_proposals(campaign_id, character_id, proposed_by, draft, quantity, kind,
      target_definition_id, target_item_id, base_revision, balance_note)
    values (target_campaign, stack.character_id, auth.uid(), normalized, 1, 'change', item.id, stack.id,
      item.revision, balance)
    returning * into saved;
  return private.inventory_finish(request_id, payload,
    jsonb_build_object('id', saved.id, 'status', saved.status, 'revision', saved.revision));
end;
$fn$;

-- The proposer sets (or clears with null) the picture of a pending proposal.
create or replace function public.set_proposal_image(target_campaign uuid, target_proposal uuid,
  expected_revision bigint, new_path text, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('proposal_image', target_campaign, target_proposal,
    expected_revision, new_path);
  replay jsonb; p public.item_proposals;
begin
  select * into p from public.item_proposals where campaign_id = target_campaign and id = target_proposal;
  if p.id is null or p.proposed_by is distinct from auth.uid()
      or not private.can_play_character(target_campaign, p.character_id) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  replay := private.inventory_begin(target_campaign, p.character_id, request_id, payload);
  if replay is not null then return replay; end if;
  select * into p from public.item_proposals where id = target_proposal for update;
  if p.status <> 'pending' then raise exception 'Proposal closed' using errcode = 'P0001'; end if;
  if p.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if new_path is not null then
    if new_path !~ ('^' || private.item_media_environment() || '/' || target_campaign || '/'
        || target_proposal || '/[0-9a-f-]{36}[.](webp|png|jpg)$') then
      raise exception 'Invalid image path' using errcode = '22023'; end if;
    if not private.item_media_exists(new_path) then
      raise exception 'Image unavailable' using errcode = '22023'; end if;
  end if;
  update public.item_proposals set image_path = new_path, revision = revision + 1, updated_at = now()
    where id = p.id returning * into p;
  return private.inventory_finish(request_id, payload,
    jsonb_build_object('id', p.id, 'revision', p.revision, 'image_path', p.image_path));
end;
$fn$;

-- Same contract as before; an accepted new item takes the proposal's picture; changes go through
-- resolve_item_change.
create or replace function public.resolve_item_proposal(target_campaign uuid, target_proposal uuid, resolution text,
  draft jsonb, target_definition uuid, quantity integer, note text, expected_revision bigint, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb; prior jsonb; p public.item_proposals; normalized jsonb; price numeric; definition uuid;
  amount integer := quantity; granted jsonb; cleaned text;
begin
  perform private.shop_lock(target_campaign, true, null);
  if resolution = 'accept' and draft is not null then
    normalized := private.item_draft(draft);
    price := private.money_value(draft -> 'value_gp', 100000000);
    if price is not null then normalized := normalized || jsonb_build_object('value_gp', price); end if;
  end if;
  payload := jsonb_build_array('resolve_proposal', target_campaign, target_proposal, resolution,
    normalized, target_definition, quantity, note, expected_revision);
  prior := private.shop_claim(request_id, payload);
  if prior is not null then return prior; end if;
  select * into p from public.item_proposals where campaign_id = target_campaign and id = target_proposal for update;
  if p.id is null then raise exception 'Proposal unavailable' using errcode = '42501'; end if;
  if p.kind <> 'new' then raise exception 'Invalid request' using errcode = '22023'; end if;
  if p.status <> 'pending' then raise exception 'Proposal closed' using errcode = 'P0001'; end if;
  if p.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if resolution is null or resolution not in ('accept', 'merge', 'reject') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  cleaned := private.check_text(note, 500, true);
  if resolution <> 'reject' and (amount is null or amount not between 1 and 1000) then
    raise exception 'Invalid quantity' using errcode = '22023'; end if;
  if resolution = 'accept' then
    normalized := coalesce(normalized, private.item_draft(p.draft));
    insert into public.item_definitions(campaign_id, name, category, icon, rarity, weight_lb, value_gp,
      description, translations, slot_kind, properties, origin, created_by, image_path)
    values (target_campaign, normalized ->> 'name', normalized ->> 'category', normalized ->> 'icon',
      normalized ->> 'rarity', (normalized ->> 'weight_lb')::numeric, price, normalized ->> 'description',
      normalized -> 'translations', normalized ->> 'slot_kind', normalized -> 'properties', 'player', auth.uid(),
      p.image_path)
    returning id into definition;
  elsif resolution = 'merge' then
    select d.id into definition from public.item_definitions d
      where d.campaign_id = target_campaign and d.id = target_definition and not d.archived;
    if definition is null then raise exception 'Item unavailable' using errcode = '42501'; end if;
  end if;
  if definition is not null then
    granted := private.grant_units(target_campaign, p.character_id, definition, amount, 'dm', request_id);
  end if;
  update public.item_proposals set status = case resolution when 'accept' then 'accepted'
      when 'merge' then 'merged' else 'rejected' end,
    dm_note = cleaned, resolved_definition_id = definition, resolved_by = auth.uid(), resolved_at = now(),
    updated_at = now(), revision = revision + 1
    where id = p.id returning * into p;
  return private.inventory_finish(request_id, payload, jsonb_build_object('id', p.id, 'status', p.status,
    'revision', p.revision, 'definition_id', definition, 'item_id', granted ->> 'item_id',
    'event_id', granted ->> 'event_id', 'quantity', case when definition is not null then amount end));
end;
$fn$;

-- The DM decides a change: accept for the copy ('copy') or the whole campaign ('campaign'), or
-- reject with a note. draft (optional) is the DM's edit of the change and may carry value_gp.
create or replace function public.resolve_item_change(target_campaign uuid, target_proposal uuid,
  resolution text, apply_to text, draft jsonb, note text, expected_revision bigint, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb; prior jsonb; p public.item_proposals; normalized jsonb; price numeric;
  has_price boolean := false; cleaned text; item public.item_definitions; stack public.inventory_items;
  saved public.item_definitions; before jsonb; keep_slot boolean; result_definition uuid;
begin
  perform private.shop_lock(target_campaign, true, null);
  if resolution = 'accept' and draft is not null then
    normalized := private.item_draft(draft);
    has_price := draft ? 'value_gp';
    price := private.money_value(draft -> 'value_gp', 100000000);
  end if;
  payload := jsonb_build_array('resolve_change', target_campaign, target_proposal, resolution, apply_to,
    normalized, price, has_price, note, expected_revision);
  prior := private.shop_claim(request_id, payload);
  if prior is not null then return prior; end if;
  select * into p from public.item_proposals where campaign_id = target_campaign and id = target_proposal for update;
  if p.id is null then raise exception 'Proposal unavailable' using errcode = '42501'; end if;
  if p.kind <> 'change' then raise exception 'Invalid request' using errcode = '22023'; end if;
  if p.status <> 'pending' then raise exception 'Proposal closed' using errcode = 'P0001'; end if;
  if p.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if resolution is null or resolution not in ('accept', 'reject')
      or (resolution = 'accept' and (apply_to is null or apply_to not in ('copy', 'campaign'))) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  cleaned := private.check_text(note, 500, true);
  if resolution = 'accept' then
    normalized := coalesce(normalized, private.item_draft(p.draft));
    select * into item from public.item_definitions
      where campaign_id = target_campaign and id = p.target_definition_id for update;
    select * into stack from public.inventory_items
      where campaign_id = target_campaign and id = p.target_item_id for update;
    if item.id is null or item.archived or stack.id is null or stack.quantity <= 0
        or stack.definition_id is distinct from item.id then
      raise exception 'Item unavailable' using errcode = '42501'; end if;
    if apply_to = 'campaign' then
      update public.item_definitions set name = normalized ->> 'name', category = normalized ->> 'category',
        icon = normalized ->> 'icon', rarity = normalized ->> 'rarity',
        weight_lb = (normalized ->> 'weight_lb')::numeric,
        value_gp = case when has_price then price else item.value_gp end,
        description = normalized ->> 'description',
        translations = coalesce(normalized -> 'translations', item.translations),
        slot_kind = normalized ->> 'slot_kind', properties = normalized -> 'properties',
        image_path = coalesce(p.image_path, item.image_path), revision = revision + 1
        where id = item.id returning * into saved;
      perform private.recompute_armor_class(i.campaign_id, i.character_id) from public.inventory_items i
        where i.campaign_id = target_campaign and i.definition_id = item.id and i.equipped_slot is not null;
    else
      insert into public.item_definitions(campaign_id, name, category, icon, rarity, weight_lb, value_gp,
        description, translations, slot_kind, properties, origin, created_by, image_path)
      values (target_campaign, normalized ->> 'name', normalized ->> 'category', normalized ->> 'icon',
        normalized ->> 'rarity', (normalized ->> 'weight_lb')::numeric,
        case when has_price then price else item.value_gp end, normalized ->> 'description',
        coalesce(normalized -> 'translations', item.translations), normalized ->> 'slot_kind',
        normalized -> 'properties', 'player', auth.uid(), coalesce(p.image_path, item.image_path))
      returning * into saved;
      before := private.item_snapshot(stack);
      -- An equipped copy stays equipped only where the changed item still fits the slot.
      keep_slot := stack.equipped_slot is not null and private.slot_allows(saved.slot_kind, stack.equipped_slot)
        and not (saved.slot_kind = 'two_hands' and exists (select 1 from public.inventory_items o
          where o.character_id = stack.character_id and o.equipped_slot = 'off_hand' and o.id <> stack.id));
      update public.inventory_items set definition_id = saved.id,
          equipped_slot = case when keep_slot then equipped_slot end, revision = revision + 1
        where id = stack.id returning * into stack;
      insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
        before_value, after_value, request_id)
        values (target_campaign, stack.character_id, stack.id, auth.uid(), 'merge', 0, before,
          private.item_snapshot(stack) || jsonb_build_object('merged_from', item.id), gen_random_uuid());
      perform private.recompute_armor_class(target_campaign, stack.character_id);
    end if;
    result_definition := saved.id;
  end if;
  update public.item_proposals set status = case resolution when 'accept' then 'accepted' else 'rejected' end,
    dm_note = cleaned, resolved_definition_id = result_definition, applied_to = case when resolution = 'accept'
      then apply_to end, resolved_by = auth.uid(), resolved_at = now(), updated_at = now(),
    revision = revision + 1
    where id = p.id returning * into p;
  return private.inventory_finish(request_id, payload, jsonb_build_object('id', p.id, 'status', p.status,
    'revision', p.revision, 'definition_id', result_definition, 'applied_to', p.applied_to));
end;
$fn$;

-- The Player of the character (or the DM) names, annotates and pictures one copy.
create or replace function public.set_item_copy(target_campaign uuid, target_item uuid,
  expected_revision bigint, custom_name text, notes text, image_path text, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb; replay jsonb; stack public.inventory_items; label text; body text;
begin
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item;
  if stack.id is null or not private.can_play_character(target_campaign, stack.character_id) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  label := nullif(trim(coalesce(custom_name, '')), '');
  if label is not null and char_length(label) > 100 then
    raise exception 'Invalid request' using errcode = '22023', detail = 'custom_name'; end if;
  body := private.check_text(coalesce(notes, ''), 500, true);
  payload := jsonb_build_array('item_copy', target_campaign, target_item, expected_revision, label, body,
    set_item_copy.image_path);
  replay := private.inventory_begin(target_campaign, stack.character_id, request_id, payload);
  if replay is not null then return replay; end if;
  select * into stack from public.inventory_items where id = target_item for update;
  if stack.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if set_item_copy.image_path is not null and set_item_copy.image_path is distinct from stack.image_path then
    if set_item_copy.image_path !~ ('^' || private.item_media_environment() || '/' || target_campaign || '/'
        || target_item || '/[0-9a-f-]{36}[.](webp|png|jpg)$') then
      raise exception 'Invalid image path' using errcode = '22023'; end if;
    if not private.item_media_exists(set_item_copy.image_path) then
      raise exception 'Image unavailable' using errcode = '22023'; end if;
  end if;
  update public.inventory_items set custom_name = label, notes = body,
      image_path = set_item_copy.image_path, revision = revision + 1
    where id = stack.id returning * into stack;
  return private.inventory_finish(request_id, payload, jsonb_build_object('id', stack.id,
    'revision', stack.revision, 'custom_name', stack.custom_name, 'notes', stack.notes,
    'image_path', stack.image_path));
end;
$fn$;

revoke all on function public.propose_item_change(uuid, uuid, jsonb, uuid),
  public.set_proposal_image(uuid, uuid, bigint, text, uuid),
  public.resolve_item_change(uuid, uuid, text, text, jsonb, text, bigint, uuid),
  public.set_item_copy(uuid, uuid, bigint, text, text, text, uuid) from public, anon;
grant execute on function public.propose_item_change(uuid, uuid, jsonb, uuid),
  public.set_proposal_image(uuid, uuid, bigint, text, uuid),
  public.resolve_item_change(uuid, uuid, text, text, jsonb, text, bigint, uuid),
  public.set_item_copy(uuid, uuid, bigint, text, text, text, uuid) to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.item_proposals') is null
        or to_regclass('pre.inventory_items') is null
        or to_regclass('pre.inventory_events') is null
        or to_regprocedure('pre_private.item_draft(jsonb)') is null
        or to_regprocedure('pre_private.inventory_begin(uuid,uuid,uuid,jsonb)') is null
        or to_regprocedure('pre_private.inventory_finish(uuid,jsonb,jsonb)') is null
        or to_regprocedure('pre_private.shop_lock(uuid,boolean,uuid)') is null
        or to_regprocedure('pre_private.shop_claim(uuid,jsonb)') is null
        or to_regprocedure('pre_private.grant_units(uuid,uuid,uuid,integer,text,uuid)') is null
        or to_regprocedure('pre_private.item_snapshot(pre.inventory_items)') is null
        or to_regprocedure('pre_private.slot_allows(text,text)') is null
        or to_regprocedure('pre_private.can_read_item_image(uuid,uuid,text)') is null
        or to_regprocedure('pre_private.member_name(uuid)') is null then
      raise exception 'Incomplete PRE item proposal prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- GLOBAL STORAGE: the item-images router, outside PRE remapping; the path's environment picks the
-- helpers. The third segment is an item, a proposal or a stack.
create or replace function private.item_image_access(object_name text, writing boolean default false)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare env text := split_part(object_name, '/', 1); helper text; campaign uuid; target uuid;
  allowed boolean; kind text;
begin
  if object_name !~ '^(public|pre)/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](webp|png|jpg)$' then return false; end if;
  begin
    campaign := split_part(object_name, '/', 2)::uuid;
    target := split_part(object_name, '/', 3)::uuid;
  exception when invalid_text_representation then return false; end;
  helper := case env when 'pre' then 'pre_private' else 'private' end;
  if to_regprocedure(format('%I.can_read_item_image(uuid,uuid,text)', helper)) is null then return false; end if;
  execute format('select case when exists (select 1 from %1$I.item_definitions where campaign_id=$1 and id=$2) then ''item''
      when exists (select 1 from %1$I.item_proposals where campaign_id=$1 and id=$2) then ''proposal''
      when exists (select 1 from %1$I.inventory_items where campaign_id=$1 and id=$2) then ''copy'' end', env)
    into kind using campaign, target;
  if kind = 'item' then
    if writing then
      execute format('select %I.is_campaign_dm($1)', helper) into allowed using campaign;
    else
      -- DMs may read unattached uploads for preview and cleanup; Players never may.
      execute format('select %I.is_campaign_dm($1) or %I.can_read_item_image($1,$2,$3)', helper, helper)
        into allowed using campaign, target, object_name;
    end if;
  elsif kind = 'proposal' then
    if to_regprocedure(format('%I.proposal_image_ok(uuid,uuid,text,boolean)', helper)) is null then return false; end if;
    execute format('select %I.proposal_image_ok($1,$2,$3,$4)', helper)
      into allowed using campaign, target, object_name, writing;
  elsif kind = 'copy' then
    if to_regprocedure(format('%I.copy_image_ok(uuid,uuid,boolean)', helper)) is null then return false; end if;
    execute format('select %I.copy_image_ok($1,$2,$3)', helper) into allowed using campaign, target, writing;
  end if;
  return coalesce(allowed, false);
end;
$$;
revoke all on function private.item_image_access(text, boolean) from public, anon;
grant execute on function private.item_image_access(text, boolean) to authenticated;
