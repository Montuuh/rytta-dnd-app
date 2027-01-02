-- RYT-293: what an item hides from who carries it (owner's decisions of 2 January 2027,
-- docs/evidence/RYT-293/design.md; ADR 091).
--
-- What.
--   - An item with a secret is shown as another one. What it seems is a definition like any other, and the only one
--     that the satchel points to: every reading of an item (satchel, ledger, trade, stash, news, export, connected
--     assistants) shows that without knowing that something is hidden.
--   - private.item_layers says what comes after each one: what it is ('identity') and then its curse ('curse').
--     Nobody reads it but the DM, through get_storeroom_notes.
--   - private.item_faces: what the storeroom remembers that an item seems.
--   - private.item_past: what a character has known. Their ledger keeps saying what was known at each moment.
--   - private.item_reveals: what was found out and its Player has not seen yet.
--   - item_definitions.properties gains `curse` (what it keeps from doing, and how it is called until it is told).
--     `looks` is whose picture an item has that is not of the rules, hidden or not. `unidentified` is written here only.
--   - inventory_items.attunement gains 'study': the item that the next rest examines. One waits at most, to be
--     examined or attuned to.
--   - public.disguise_item, save_item_face, hide_item and get_storeroom_notes (DM); public.unveil_item (the Player's
--     steps and the DM's); public.get_item_reveals and see_item_reveals (the Player).
--   - A curse is kept by the constraint trigger curse_holds, whoever takes the thing away and by whatever way.
--
-- Actor matrix.
--   anon / outsider / inactive member / other Player / DM of another campaign: 'Forbidden', no reads.
--   assigned active Player: examines, tries a potion and is told a curse that already holds them, for their own
--     character. Never what is hidden, nor that it is: an item that looks ordinary answers as an ordinary one.
--   campaign DM: writes what things seem, tells each layer, lifts a curse and hides something already given. No curse
--     holds the DM.
--
-- Nothing that a Player reads tells an item that hides something from an ordinary one: not a column of what it seems, not
-- an answer, not what leaves a list when something is hidden. The seal does, when the DM leaves it.
--
-- Locks. The campaign first, then the rows of the character.
-- Functions that call others are plpgsql: the refresh of PRE creates them in alphabetical order, before their helpers.
-- PRE. The same DDL runs in pre / pre_private with pre_admin.remap. Recovery: drop the trigger curse_holds, put
--   inventory_finish and stash_finish back from 20261031120000 and 20270302125000, equip_item from 20270214120000,
--   wear_item, attune, set_attunement, rest_apply and rest_told from 20270312120000; tell every layer first, because
--   the web of before shows what each thing seems for ever.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.inventory_items drop constraint if exists inventory_items_attunement_check;
alter table public.inventory_items add constraint inventory_items_attunement_check
  check (attunement in ('pending', 'attuned', 'study'));

create table if not exists private.item_faces (
  definition_id uuid primary key,
  campaign_id uuid not null,
  face jsonb not null check (jsonb_typeof(face) = 'object'),
  updated_at timestamptz not null default now(),
  foreign key (campaign_id, definition_id) references public.item_definitions(campaign_id, id) on delete cascade
);
create table if not exists private.item_layers (
  shown_id uuid primary key,
  campaign_id uuid not null,
  next_id uuid not null,
  layer text not null check (layer in ('identity', 'curse')),
  -- Of what it is: a rest is enough to find it out.
  by_rest boolean not null default true,
  -- Of a curse: it tells itself when it begins to act.
  acts boolean not null default true,
  created_at timestamptz not null default now(),
  check (shown_id <> next_id),
  foreign key (campaign_id, shown_id) references public.item_definitions(campaign_id, id) on delete cascade,
  foreign key (campaign_id, next_id) references public.item_definitions(campaign_id, id) on delete cascade
);
create index if not exists item_faces_definition on private.item_faces(campaign_id, definition_id);
create index if not exists item_layers_shown on private.item_layers(campaign_id, shown_id);
create index if not exists item_layers_next on private.item_layers(campaign_id, next_id);
create table if not exists private.item_past (
  character_id uuid not null,
  definition_id uuid not null,
  campaign_id uuid not null,
  primary key (character_id, definition_id),
  foreign key (campaign_id, character_id) references public.characters(campaign_id, id) on delete cascade,
  foreign key (campaign_id, definition_id) references public.item_definitions(campaign_id, id) on delete cascade
);
create index if not exists item_past_character on private.item_past(campaign_id, character_id);
create index if not exists item_past_definition on private.item_past(campaign_id, definition_id);
create table if not exists private.item_reveals (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null,
  character_id uuid not null,
  item_id uuid not null,
  was_id uuid not null,
  now_id uuid not null,
  layer text not null check (layer in ('identity', 'curse')),
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  foreign key (campaign_id, character_id) references public.characters(campaign_id, id) on delete cascade,
  foreign key (campaign_id, item_id) references public.inventory_items(campaign_id, id) on delete cascade,
  foreign key (campaign_id, was_id) references public.item_definitions(campaign_id, id) on delete cascade,
  foreign key (campaign_id, now_id) references public.item_definitions(campaign_id, id) on delete cascade
);
create index if not exists item_reveals_character on private.item_reveals(campaign_id, character_id);
create index if not exists item_reveals_item on private.item_reveals(campaign_id, item_id);
create index if not exists item_reveals_was on private.item_reveals(campaign_id, was_id);
create index if not exists item_reveals_now on private.item_reveals(campaign_id, now_id);
alter table private.item_faces enable row level security;
alter table private.item_layers enable row level security;
alter table private.item_past enable row level security;
alter table private.item_reveals enable row level security;
revoke all on private.item_faces, private.item_layers, private.item_past, private.item_reveals
  from public, anon, authenticated;
comment on table private.item_faces is 'RYT-293: what the storeroom remembers that an item seems. RPC access only, the DM.';
comment on table private.item_layers is
  'RYT-293: what comes after the item that is shown: what it is, or its curse. RPC access only, the DM.';
comment on table private.item_past is 'RYT-293: what a character has known of their things, for their ledger.';
comment on table private.item_reveals is 'RYT-293: what was found out of a thing and its Player has not seen yet.';

-- The moment an item was made says what it was made with: two faces of one thing have the same.
revoke select (created_at) on public.item_definitions from authenticated;

-- What a character carries or has known. 20261123120000 plus the second.
create or replace function private.my_carried_definitions() returns table(campaign_id uuid, definition_id uuid)
language sql stable security definer set search_path = '' as $fn$
  select distinct i.campaign_id, i.definition_id from public.inventory_items i
    join public.characters c on c.campaign_id = i.campaign_id and c.id = i.character_id
   where c.user_id = (select auth.uid())
  union
  select p.campaign_id, p.definition_id from private.item_past p
    join public.characters c on c.campaign_id = p.campaign_id and c.id = p.character_id
   where c.user_id = (select auth.uid());
$fn$;

-- The item under all the layers of one.
create or replace function private.item_root(target_definition uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $fn$
declare here uuid := target_definition; following uuid; n integer := 0;
begin
  loop
    select l.next_id into following from private.item_layers l where l.shown_id = here;
    exit when following is null or n >= 5;
    here := following; n := n + 1;
  end loop;
  return here;
end;
$fn$;

-- The curse of an item, told or not: what it keeps from doing and whether the item asks for an attunement.
create or replace function private.curse_of(target_definition uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare root uuid := private.item_root(target_definition); props jsonb; keeps jsonb; asks boolean;
begin
  select d.properties into props from public.item_definitions d where d.id = root;
  if jsonb_typeof(props -> 'curse') is distinct from 'object' then return null; end if;
  keeps := coalesce(props #> '{curse,keeps}', '[]'::jsonb);
  asks := coalesce(props -> 'attunement' = 'true'::jsonb, false);
  -- What asks for no attunement holds while it is worn: who cannot part with it cannot take it off either.
  if not asks and keeps ? 'part' and not keeps ? 'doff' then keeps := keeps || '"doff"'::jsonb; end if;
  return jsonb_build_object('root', root, 'keeps', keeps, 'asks', asks);
end;
$fn$;

-- Whether the curse of an item already keeps a character from something: 'doff', 'attunement' or 'part'. It looks at
-- the units of that one only: that another one is cursed says nothing of this.
create or replace function private.curse_binds(target_character uuid, target_definition uuid, what text) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare curse jsonb := private.curse_of(target_definition); worn boolean; bonded boolean;
begin
  if curse is null or not (curse -> 'keeps') ? what then return false; end if;
  select coalesce(bool_or(i.equipped_slot is not null), false), coalesce(bool_or(i.attunement = 'attuned'), false)
    into worn, bonded from public.inventory_items i
    where i.character_id = target_character and i.quantity > 0 and i.definition_id = target_definition;
  return case what when 'doff' then worn when 'attunement' then bonded
    else bonded or (worn and not (curse ->> 'asks')::boolean) end;
end;
$fn$;

-- What a curse holds stays, whoever takes it away and by whatever way: taking off, changing, ending the attunement,
-- giving, selling, leaving or throwing away. It looks at the end of the operation, when a change has put things in
-- their place. The DM is free, and so is what runs without a person.
create or replace function private.curse_holds() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare curse jsonb; keeps jsonb; held boolean; worn boolean; bonded boolean;
begin
  -- An item that has become another one, as it does when something of it is told, has not been let go.
  if new.definition_id <> old.definition_id or auth.uid() is null or private.is_campaign_dm(old.campaign_id) then
    return null; end if;
  curse := private.curse_of(old.definition_id);
  if curse is null then return null; end if;
  keeps := curse -> 'keeps';
  select count(*) > 0, coalesce(bool_or(i.equipped_slot is not null), false),
      coalesce(bool_or(i.attunement = 'attuned'), false)
    into held, worn, bonded from public.inventory_items i
    where i.character_id = old.character_id and i.quantity > 0 and i.definition_id = old.definition_id;
  if (keeps ? 'doff' and old.equipped_slot is not null and not worn)
      or (keeps ? 'attunement' and old.attunement = 'attuned' and not bonded)
      or (keeps ? 'part' and not held and (old.attunement = 'attuned' or not (curse ->> 'asks')::boolean)) then
    -- Somebody else hears what they would of anything that is not there any more.
    raise exception using errcode = 'P0001', message = case
      when private.can_play_character(old.campaign_id, old.character_id) then 'Cursed' else 'Insufficient quantity' end;
  end if;
  return null;
end;
$fn$;
drop trigger if exists curse_holds on public.inventory_items;
create constraint trigger curse_holds after update on public.inventory_items
  deferrable initially deferred for each row
  when ((old.equipped_slot is not null or old.attunement = 'attuned')
    and (new.quantity = 0 or new.character_id <> old.character_id
      or new.equipped_slot is distinct from old.equipped_slot or new.attunement is distinct from old.attunement))
  execute function private.curse_holds();

-- Whether a curse would refuse that so many units of something leave its carrier. Asked before they go on a table or to
-- a shop: the refusal is for who carries it, and nobody else hears of a curse.
create or replace function private.curse_refuses(target_item uuid, wanted integer) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare stack public.inventory_items; curse jsonb; units bigint;
begin
  select * into stack from public.inventory_items where id = target_item;
  curse := private.curse_of(stack.definition_id);
  if curse is null then return false; end if;
  if not (private.curse_binds(stack.character_id, stack.definition_id, 'part')
      or private.curse_binds(stack.character_id, stack.definition_id, 'attunement')) then return false; end if;
  select coalesce(sum(i.quantity), 0) into units from public.inventory_items i
    where i.character_id = stack.character_id and i.definition_id = stack.definition_id and i.quantity > 0;
  -- What is on the table already goes with it.
  return units - coalesce((select sum(o.quantity) from public.trade_offer_items o
      join public.trades t on t.id = o.trade_id and t.status = 'open'
      join public.inventory_items i on i.campaign_id = o.campaign_id and i.id = o.item_id
      where i.character_id = stack.character_id and i.definition_id = stack.definition_id and o.item_id <> stack.id), 0)
    <= wanted;
end;
$fn$;

-- Takes the units of something off every table, and whoever had accepted looks again.
create or replace function private.off_the_table(target_campaign uuid, target_character uuid, target_definition uuid)
returns void language plpgsql security definer set search_path = '' as $fn$
begin
  update public.trades t set initiator_confirmed = false, partner_confirmed = false, revision = t.revision + 1,
      updated_at = now()
    where t.campaign_id = target_campaign and t.status = 'open' and exists (select 1 from public.trade_offer_items o
      join public.inventory_items i on i.campaign_id = o.campaign_id and i.id = o.item_id
      where o.trade_id = t.id and i.character_id = target_character and i.definition_id = target_definition);
  delete from public.trade_offer_items o using public.inventory_items i, public.trades t
    where o.campaign_id = target_campaign and i.campaign_id = o.campaign_id and i.id = o.item_id
      and i.character_id = target_character and i.definition_id = target_definition
      and t.id = o.trade_id and t.status in ('invited', 'open');
end;
$fn$;

-- The two ends of an operation on things say at once whether a curse refuses it, not at the commit.
create or replace function private.inventory_finish(request_id uuid, payload jsonb, result jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
begin
  set constraints public.curse_holds immediate;
  set constraints public.curse_holds deferred;
  insert into private.inventory_requests values (request_id, auth.uid(), payload, result);
  return result;
end;
$fn$;
create or replace function private.stash_finish(target_campaign uuid, req uuid, payload jsonb, result jsonb)
  returns jsonb
language plpgsql security definer set search_path = '' as $fn$
begin
  set constraints public.curse_holds immediate;
  set constraints public.curse_holds deferred;
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (req, target_campaign, auth.uid(), payload, result);
  return result;
end;
$fn$;

-- A description without its curse: the paragraph that begins with it, with or without marks of format, and what follows.
create or replace function private.without_curse(body text) returns text
language plpgsql immutable set search_path = '' as $fn$
begin
  return trim(both E'\n' from regexp_replace(coalesce(body, ''), E'(^|\n)[ \t#>*_-]*(Cursed?|Maldición|Maldit[oa])[ \t*_]*[.:].*$', ''));
end;
$fn$;

-- What a thing is made of, without its magic: the dice, the armour and the weight of its kind.
create or replace function private.item_mundane(props jsonb, item_category text) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
begin
  return coalesce((select jsonb_object_agg(p.key, p.value) from jsonb_each(coalesce(props, '{}'::jsonb)) p
      where p.key in ('base', 'dexCap', 'strReq', 'stealthDisadvantage', 'dice', 'versatileDice', 'damageType',
        'finesse', 'ranged', 'thrown', 'range', 'usesPerItem', 'mastery', 'proficiency', 'light', 'heavy', 'reach',
        'loading', 'ammunition', 'flatDamage', 'armorType', 'rations', 'water')), '{}'::jsonb)
    || case when item_category = 'shield' then '{"acBonus": 2}'::jsonb else '{}'::jsonb end;
end;
$fn$;

-- What the DM writes of a secret, checked and with every key:
--   hidden: it goes unidentified, and then name, description, translations, looks (the basic item whose picture and
--   making it has), value_gp, sealed (that something is hidden is seen) and by_rest (a rest is enough).
--   curse: 'acts' (it tells itself when it begins to act), 'dm' (only the DM tells it) or 'told'.
create or replace function private.item_face(value jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare k text; label text; body text;
begin
  if value is null or jsonb_typeof(value) <> 'object' or pg_column_size(value) > 20000
      or exists (select 1 from jsonb_object_keys(value) x where x not in ('hidden', 'name', 'description',
        'translations', 'looks', 'value_gp', 'sealed', 'by_rest', 'curse')) then
    raise exception 'Invalid request' using errcode = '22023', detail = 'face'; end if;
  foreach k in array array['hidden', 'sealed', 'by_rest'] loop
    if value ? k and jsonb_typeof(value -> k) <> 'boolean' then
      raise exception 'Invalid request' using errcode = '22023', detail = 'face.' || k; end if;
  end loop;
  foreach k in array array['name', 'description', 'looks', 'curse'] loop
    if value ? k and jsonb_typeof(value -> k) not in ('string', 'null') then
      raise exception 'Invalid request' using errcode = '22023', detail = 'face.' || k; end if;
  end loop;
  label := trim(coalesce(value ->> 'name', '')); body := trim(coalesce(value ->> 'description', ''));
  if char_length(label) > 100 or char_length(body) > 2000
      or (coalesce((value ->> 'hidden')::boolean, false) and label = '')
      or coalesce(value ->> 'curse', 'acts') not in ('acts', 'dm', 'told')
      or coalesce(value ->> 'looks', 'longsword') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' then
    raise exception 'Invalid request' using errcode = '22023', detail = 'face'; end if;
  return jsonb_build_object('hidden', coalesce((value ->> 'hidden')::boolean, false), 'name', label,
    'description', body, 'translations', private.item_translations(value -> 'translations'),
    'looks', value ->> 'looks',
    'value_gp', case when jsonb_typeof(value -> 'value_gp') = 'number'
      then private.money_value(value -> 'value_gp', 100000000) end,
    'sealed', coalesce((value ->> 'sealed')::boolean, true), 'by_rest', coalesce((value ->> 'by_rest')::boolean, true),
    'curse', coalesce(value ->> 'curse', 'acts'));
end;
$fn$;

-- Writes the layers of an item and answers the one that is shown, which is the item itself when nothing is hidden.
-- Each call makes its own: of two equal swords, one may be known and the other not. Each one is an item as any other that
-- the DM writes, with their name on it and the moment: its Player reads its columns, and nothing in them sets it apart.
create or replace function private.make_layers(target_campaign uuid, target_definition uuid, face jsonb) returns uuid
language plpgsql security definer set search_path = '' as $fn$
declare d public.item_definitions; kin public.item_definitions; top uuid; made uuid; called jsonb; reader text;
begin
  select * into d from public.item_definitions where campaign_id = target_campaign and id = target_definition for update;
  if d.id is null then raise exception 'Item unavailable' using errcode = '42501'; end if;
  if exists (select 1 from private.item_layers l where l.shown_id = d.id) then
    raise exception 'Already hidden' using errcode = 'P0001'; end if;
  top := d.id;
  if jsonb_typeof(d.properties -> 'curse') = 'object' and face ->> 'curse' <> 'told' then
    called := coalesce(d.properties #> '{curse,as}', '{}'::jsonb);
    reader := case when d.name = d.translations #>> '{en,name}' then 'en' else 'es' end;
    insert into public.item_definitions(campaign_id, name, category, icon, rarity, weight_lb, value_gp, description,
        translations, slot_kind, properties, origin, created_by, image_path)
      values (target_campaign, coalesce(called ->> reader, called ->> 'es', called ->> 'en', d.name), d.category, d.icon,
        d.rarity, d.weight_lb, d.value_gp, private.without_curse(d.description),
        case when d.translations is not null then jsonb_build_object(
          'en', jsonb_build_object('name', coalesce(called ->> 'en', called ->> 'es', d.translations #>> '{en,name}', d.name),
            'description', private.without_curse(coalesce(d.translations #>> '{en,description}', d.description))),
          'es', jsonb_build_object('name', coalesce(called ->> 'es', called ->> 'en', d.translations #>> '{es,name}', d.name),
            'description', private.without_curse(coalesce(d.translations #>> '{es,description}', d.description)))) end,
        d.slot_kind, (d.properties - 'curse') || jsonb_strip_nulls(jsonb_build_object('looks', face -> 'looks')),
        'dm', auth.uid(),
        -- The path of a picture names the item that it was uploaded for, and here it would name the one that is hidden.
        -- What was hidden after it was known has the path that its Player knew.
        case when split_part(d.image_path, '/', 3) <> d.id::text then d.image_path end)
      returning id into made;
    -- The words that name the curse outside its paragraph would tell it.
    if exists (select 1 from public.item_definitions x where x.id = made
        and concat_ws(' ', x.name, x.description, x.translations::text) ~* '(curse|maldici|maldit)') then
      raise exception 'Curse in text' using errcode = 'P0001'; end if;
    insert into private.item_layers(campaign_id, shown_id, next_id, layer, acts)
      values (target_campaign, made, top, 'curse', face ->> 'curse' = 'acts');
    top := made;
  end if;
  if (face ->> 'hidden')::boolean then
    select * into kin from public.item_definitions b where b.campaign_id = target_campaign and not b.archived
      and b.basic_key = face ->> 'looks' and b.category = d.category and b.slot_kind = d.slot_kind;
    insert into public.item_definitions(campaign_id, name, category, icon, rarity, weight_lb, value_gp, description,
        translations, slot_kind, properties, origin, created_by)
      values (target_campaign, face ->> 'name', d.category, coalesce(kin.icon, d.icon), 'common', d.weight_lb,
        coalesce((face ->> 'value_gp')::numeric, kin.value_gp), face ->> 'description',
        nullif(face -> 'translations', 'null'::jsonb), d.slot_kind,
        private.item_mundane(coalesce(kin.properties, d.properties), d.category)
          || case when (face ->> 'sealed')::boolean then '{"unidentified": true}'::jsonb else '{}'::jsonb end
          || jsonb_strip_nulls(jsonb_build_object('looks', face -> 'looks')),
        'dm', auth.uid())
      returning id into made;
    insert into private.item_layers(campaign_id, shown_id, next_id, layer, by_rest)
      values (target_campaign, made, top, 'identity', (face ->> 'by_rest')::boolean);
    top := made;
  end if;
  return top;
end;
$fn$;

-- Tells a character one layer of an item, or with `deep` all of them: each of their units becomes what it is, in its
-- place and with its name, picture and note. What they knew stays in their past. An offer with it goes off the table.
create or replace function private.open_layer(target_campaign uuid, target_item uuid, deep boolean, event_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare stack public.inventory_items; before jsonb; l private.item_layers; goal uuid; what text; asks boolean;
  event_id uuid;
begin
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item for update;
  select * into l from private.item_layers x where x.campaign_id = target_campaign and x.shown_id = stack.definition_id;
  if l.shown_id is null then return null; end if;
  goal := case when deep then private.item_root(stack.definition_id) else l.next_id end;
  select x.layer into what from private.item_layers x where x.next_id = goal
    and x.shown_id in (stack.definition_id, l.next_id) order by (x.shown_id = l.next_id) desc limit 1;
  select coalesce(d.properties -> 'attunement' = 'true'::jsonb, false) into asks from public.item_definitions d where d.id = goal;
  perform private.off_the_table(target_campaign, stack.character_id, stack.definition_id);
  before := private.item_snapshot(stack);
  insert into private.item_past(campaign_id, character_id, definition_id)
    values (target_campaign, stack.character_id, stack.definition_id) on conflict do nothing;
  update public.inventory_items i set definition_id = goal, revision = revision + 1,
      attunement = case when asks and i.attunement = 'attuned' then 'attuned' end
    where i.campaign_id = target_campaign and i.character_id = stack.character_id
      and i.definition_id = stack.definition_id and i.quantity > 0;
  select * into stack from public.inventory_items where id = target_item;
  insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
    before_value, after_value, request_id)
    values (target_campaign, stack.character_id, stack.id, auth.uid(), 'equip', 0, before,
      private.item_snapshot(stack) || jsonb_build_object('reveal', what, 'was', before -> 'definition_id'), event_request)
    returning id into event_id;
  insert into private.item_reveals(campaign_id, character_id, item_id, was_id, now_id, layer)
    values (target_campaign, stack.character_id, stack.id, (before ->> 'definition_id')::uuid, goal, what);
  perform private.recompute_worn(target_campaign, stack.character_id, true);
  perform private.news_put(target_campaign, private.news_owner(target_campaign, stack.character_id), stack.character_id,
    'item_revealed', stack.id, '{}'::jsonb);
  return jsonb_build_object('item_id', stack.id, 'event_id', event_id, 'revision', stack.revision, 'reveal', what);
end;
$fn$;

-- A curse that begins to act tells itself: when the item is put on if it cannot be taken off or asks for no
-- attunement, and at the attunement in any case. Not while the DM keeps it.
create or replace function private.curse_acts(target_campaign uuid, target_item uuid) returns boolean
language plpgsql security definer set search_path = '' as $fn$
declare stack public.inventory_items; curse jsonb; here uuid; kept boolean := false; l private.item_layers;
begin
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item;
  here := stack.definition_id;
  loop
    select * into l from private.item_layers x where x.shown_id = here;
    exit when l.shown_id is null;
    kept := kept or not l.acts; here := l.next_id;
  end loop;
  if here = stack.definition_id or kept then return false; end if;
  curse := private.curse_of(here);
  if curse is null or not coalesce(stack.attunement = 'attuned', false) and not (stack.equipped_slot is not null
      and ((curse -> 'keeps') ? 'doff' or not (curse ->> 'asks')::boolean)) then return false; end if;
  perform private.open_layer(target_campaign, target_item, true, gen_random_uuid());
  return true;
end;
$fn$;

-- 20270214120000 plus the curse that acts when its item is put on.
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
  -- RYT-293: a curse that begins to act tells itself, and the item is another one.
  if private.curse_acts(target_campaign, (result ->> 'item_id')::uuid) then
    result := jsonb_set(result, '{revision}', (select to_jsonb(i.revision) from public.inventory_items i
      where i.id = (result ->> 'item_id')::uuid)); end if;
  perform private.recompute_armor_class(stack.campaign_id, stack.character_id);
  return private.inventory_finish(request_id, payload, result);
end;
$fn$;

-- 20270312120000 plus the same.
create or replace function public.wear_item(target_campaign uuid, target_item uuid, expected_revision bigint,
  target_slot text, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('wear', target_campaign, target_item, expected_revision, target_slot);
  replay jsonb; stack public.inventory_items; kind text; worn record; away jsonb := '[]'::jsonb; result jsonb;
begin
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item;
  replay := private.inventory_begin(target_campaign, stack.character_id, request_id, payload);
  if replay is not null then return replay; end if;
  select * into stack from public.inventory_items where id = target_item for update;
  if stack.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if stack.quantity < 1 or stack.equipped_slot is not null then raise exception 'Not equippable' using errcode = '22023'; end if;
  select d.slot_kind into kind from public.item_definitions d
    where d.campaign_id = stack.campaign_id and d.id = stack.definition_id;
  if target_slot is null or not private.slot_allows(kind, target_slot) then
    raise exception 'Wrong slot' using errcode = '22023'; end if;
  for worn in select i.id, i.definition_id from public.inventory_items i
      join public.item_definitions d on d.campaign_id = i.campaign_id and d.id = i.definition_id
      where i.character_id = stack.character_id and i.equipped_slot is not null and (i.equipped_slot = target_slot
        or (kind = 'two_hands' and i.equipped_slot = 'off_hand')
        or (target_slot = 'off_hand' and i.equipped_slot = 'main_hand' and d.slot_kind = 'two_hands'))
      order by i.id loop
    perform private.unequip_stack(target_campaign, worn.id, gen_random_uuid());
    away := away || to_jsonb(worn.definition_id);
  end loop;
  result := private.equip_stack(target_campaign, target_item, target_slot, request_id);
  if result ? 'error' then
    raise exception using message = result ->> 'error',
      errcode = case result ->> 'error' when 'Slot occupied' then 'P0001' else '22023' end; end if;
  -- RYT-293: a curse that begins to act tells itself, and the item is another one.
  if private.curse_acts(target_campaign, (result ->> 'item_id')::uuid) then
    result := jsonb_set(result, '{revision}', (select to_jsonb(i.revision) from public.inventory_items i
      where i.id = (result ->> 'item_id')::uuid)); end if;
  perform private.recompute_armor_class(target_campaign, stack.character_id);
  return private.inventory_finish(request_id, payload, result || jsonb_build_object('away', away));
end;
$fn$;

-- 20270312120000 plus the curse that acts at the attunement.
create or replace function private.attune(target_campaign uuid, target_item uuid, rested boolean, event_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare stack public.inventory_items; event_id uuid;
begin
  update public.inventory_items i set attunement = 'attuned', revision = revision + 1
    where i.campaign_id = target_campaign and i.id = target_item returning * into stack;
  insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
    before_value, after_value, request_id)
    values (stack.campaign_id, stack.character_id, stack.id, auth.uid(), 'equip', 0, null,
      private.item_snapshot(stack) || jsonb_build_object('attunement', 'attuned', 'rested', rested), event_request)
    returning id into event_id;
  -- What is attuned goes off the table, cursed or not: that it cannot be given would tell the other side why.
  perform private.off_the_table(target_campaign, stack.character_id, stack.definition_id);
  if private.curse_acts(stack.campaign_id, stack.id) then
    select * into stack from public.inventory_items where id = stack.id; end if;
  perform private.recompute_worn(stack.campaign_id, stack.character_id, true);
  return jsonb_build_object('item_id', stack.id, 'event_id', event_id, 'revision', stack.revision);
end;
$fn$;

-- 20270312120000: an item that waits to be examined gives its turn.
create or replace function public.set_attunement(target_campaign uuid, target_item uuid, expected_revision bigint,
  step text, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('attune', target_campaign, target_item, expected_revision, step);
  replay jsonb; stack public.inventory_items; asks boolean; event_id uuid; result jsonb;
begin
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item;
  replay := private.inventory_begin(target_campaign, stack.character_id, request_id, payload);
  if replay is not null then return replay; end if;
  if step is null or step not in ('ask', 'cancel', 'finish', 'end') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if step = 'finish' and not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into stack from public.inventory_items where id = target_item for update;
  if stack.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if stack.quantity < 1 then raise exception 'Insufficient quantity' using errcode = 'P0001'; end if;
  if step in ('ask', 'finish') then
    select coalesce(d.properties -> 'attunement' = 'true'::jsonb, false) into asks from public.item_definitions d
      where d.campaign_id = target_campaign and d.id = stack.definition_id;
    if not asks then raise exception 'Not attunable' using errcode = '22023'; end if;
    if private.is_attuned(stack.character_id, stack.definition_id) then
      raise exception 'Already attuned' using errcode = 'P0001'; end if;
    if private.attuned_count(target_campaign, stack.character_id) >= 3 then
      raise exception 'Attunement full' using errcode = 'P0001'; end if;
  end if;
  if step = 'ask' then
    update public.inventory_items set attunement = null, revision = revision + 1
      where campaign_id = target_campaign and character_id = stack.character_id and attunement in ('pending', 'study') and id <> stack.id;
    update public.inventory_items set attunement = 'pending', revision = revision + 1 where id = stack.id returning * into stack;
  elsif step = 'cancel' then
    update public.inventory_items set attunement = null, revision = revision + 1
      where campaign_id = target_campaign and character_id = stack.character_id
        and definition_id = stack.definition_id and attunement = 'pending';
    select * into stack from public.inventory_items where id = stack.id;
  elsif step = 'finish' then
    update public.inventory_items set attunement = null
      where campaign_id = target_campaign and character_id = stack.character_id
        and definition_id = stack.definition_id and attunement = 'pending' and id <> stack.id;
    return private.inventory_finish(request_id, payload, private.attune(target_campaign, stack.id, false, request_id));
  else
    if not private.is_attuned(stack.character_id, stack.definition_id) then
      raise exception 'Not attuned' using errcode = '22023'; end if;
    update public.inventory_items set attunement = null, revision = revision + 1
      where campaign_id = target_campaign and character_id = stack.character_id
        and definition_id = stack.definition_id and attunement is not null;
    select * into stack from public.inventory_items where id = stack.id;
    insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
      before_value, after_value, request_id)
      values (stack.campaign_id, stack.character_id, stack.id, auth.uid(), 'unequip', 0, null,
        private.item_snapshot(stack) || jsonb_build_object('attunement', 'ended'), request_id) returning id into event_id;
    perform private.recompute_worn(target_campaign, stack.character_id, true);
  end if;
  result := jsonb_build_object('item_id', stack.id, 'event_id', event_id, 'revision', stack.revision);
  return private.inventory_finish(request_id, payload, result);
end;
$fn$;

-- The names of an item in each language, without its text.
create or replace function private.names_only(translations jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
begin
  return (select jsonb_object_agg(t.key, jsonb_build_object('name', t.value -> 'name'))
    from jsonb_each(case when jsonb_typeof(translations) = 'object' then translations end) t
    where jsonb_typeof(t.value -> 'name') = 'string');
end;
$fn$;

-- 20270312120000 plus the item that the rest examined.
create or replace function private.rest_apply(target_campaign uuid, target_character uuid, rest_kind text,
  spent integer, roll integer)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare e jsonb; w jsonb; waiting record; found_out jsonb;
begin
  perform 1 from public.character_vitals where campaign_id = target_campaign and character_id = target_character for update;
  e := private.rest_effect(target_campaign, target_character, rest_kind, spent, roll);
  if e is null or not (e ->> 'can_rest')::boolean then return e - 'vitals'; end if;
  w := e -> 'vitals';
  update public.character_vitals set current_hp = (w ->> 'current_hp')::integer,
    temp_hp = (w ->> 'temp_hp')::integer, hit_dice_spent = (w ->> 'hit_dice_spent')::integer,
    death_successes = case when (w ->> 'death')::boolean then 0 else death_successes end,
    death_failures = case when (w ->> 'death')::boolean then 0 else death_failures end,
    slots_used = array(select t.slot::integer from jsonb_array_elements_text(w -> 'slots_used')
      with ordinality t(slot, ord) order by t.ord),
    tracker_uses = w -> 'tracker_uses',
    concentration = case when rest_kind = 'long' then null else concentration end,
    revision = revision + 1
    where campaign_id = target_campaign and character_id = target_character;
  select i.id into waiting from public.inventory_items i
    join public.item_definitions d on d.campaign_id = i.campaign_id and d.id = i.definition_id
    where i.campaign_id = target_campaign and i.character_id = target_character and i.quantity > 0
      and i.attunement = 'pending' and d.properties -> 'attunement' = 'true'::jsonb
    order by i.created_at, i.id limit 1;
  if waiting.id is not null and private.attuned_count(target_campaign, target_character) < 3 then
    perform private.attune(target_campaign, waiting.id, true, gen_random_uuid());
    e := e || jsonb_build_object('attuned_item', waiting.id);
  end if;
  -- RYT-293: what waited to be examined. A rest that is not enough says so, and the item waits no more.
  select i.id, i.definition_id, coalesce(l.by_rest, false) enough into waiting from public.inventory_items i
    left join private.item_layers l on l.shown_id = i.definition_id and l.layer = 'identity'
    where i.campaign_id = target_campaign and i.character_id = target_character and i.quantity > 0
      and i.attunement = 'study' order by i.created_at, i.id limit 1;
  if waiting.id is not null then
    if waiting.enough then
      found_out := private.open_layer(target_campaign, waiting.id, false, gen_random_uuid());
    else
      update public.inventory_items set attunement = null, revision = revision + 1 where id = waiting.id;
    end if;
    e := e || jsonb_build_object('studied_item', waiting.id, 'studied_was', waiting.definition_id, 'studied_found', found_out is not null);
  end if;
  return e - 'vitals';
end;
$fn$;

create or replace function private.rest_told(target_campaign uuid, effect jsonb, whole boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare called text; in_en text; in_es text; studied jsonb; was record; got record;
begin
  if effect ? 'studied_item' then
    if whole then
      select d.name, d.translations into was from public.item_definitions d
        where d.campaign_id = target_campaign and d.id = (effect ->> 'studied_was')::uuid;
      if (effect ->> 'studied_found')::boolean then
        select d.name, d.translations into got from public.inventory_items i
          join public.item_definitions d on d.campaign_id = i.campaign_id and d.id = i.definition_id
          where i.campaign_id = target_campaign and i.id = (effect ->> 'studied_item')::uuid;
      end if;
      studied := jsonb_build_object('was', jsonb_build_object('name', was.name, 'translations', private.names_only(was.translations)),
        'found', (effect ->> 'studied_found')::boolean);
      if (effect ->> 'studied_found')::boolean then
        studied := studied || jsonb_build_object('now', jsonb_build_object('name', got.name,
          'translations', private.names_only(got.translations))); end if;
    end if;
    effect := (effect - 'studied_item' - 'studied_was' - 'studied_found')
      || case when studied is null then '{}'::jsonb else jsonb_build_object('studied', studied) end;
  end if;
  if effect is null or not effect ? 'attuned_item' then return effect; end if;
  if whole then
    select d.name, d.translations #>> '{en,name}', d.translations #>> '{es,name}' into called, in_en, in_es
      from public.inventory_items i join public.item_definitions d on d.campaign_id = i.campaign_id and d.id = i.definition_id
     where i.campaign_id = target_campaign and i.id = (effect ->> 'attuned_item')::uuid;
  end if;
  return (effect - 'attuned_item') || case when called is null then '{}'::jsonb else jsonb_build_object('attuned',
    jsonb_build_object('name', called, 'translations', jsonb_strip_nulls(
      jsonb_build_object('en', case when in_en is not null then jsonb_build_object('name', in_en) end,
        'es', case when in_es is not null then jsonb_build_object('name', in_es) end)))) end;
end;
$fn$;
-- The DM's operations on secrets: the lock, who it is and the answer already given.
create or replace function private.secret_begin(target_campaign uuid, request_id uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare prior private.inventory_requests;
begin
  perform 1 from public.campaigns where id = target_campaign for update;
  if not private.is_campaign_dm(target_campaign) then raise exception 'Forbidden' using errcode = '42501'; end if;
  if request_id is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select * into prior from private.inventory_requests r where r.request_id = secret_begin.request_id;
  if prior.request_id is null then return null; end if;
  if prior.actor_id <> auth.uid() or prior.payload <> payload then
    raise exception 'Request mismatch' using errcode = '22023'; end if;
  return prior.result;
end;
$fn$;

-- Makes what an item will seem, ready to be given by any of the ways of giving: it answers the definition to give.
-- The storeroom remembers it for the next time.
create or replace function public.disguise_item(target_campaign uuid, target_definition uuid, face jsonb, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('disguise', target_campaign, target_definition, face); replay jsonb;
  written jsonb; stale uuid;
begin
  replay := private.secret_begin(target_campaign, request_id, payload);
  if replay is not null then return replay; end if;
  written := private.item_face(face);
  if not exists (select 1 from public.item_definitions d where d.campaign_id = target_campaign and d.id = target_definition
      and not d.archived) then raise exception 'Item unavailable' using errcode = '42501'; end if;
  -- What was made to be given and never was.
  for stale in select l.shown_id from private.item_layers l where l.campaign_id = target_campaign
      and l.created_at < now() - interval '30 days'
      and not exists (select 1 from public.inventory_items i where i.campaign_id = l.campaign_id and i.definition_id = l.shown_id)
      and not exists (select 1 from private.stash_lots s where s.campaign_id = l.campaign_id and s.definition_id = l.shown_id)
      and not exists (select 1 from private.item_past p where p.campaign_id = l.campaign_id and p.definition_id = l.shown_id)
      and not exists (select 1 from private.item_layers o where o.next_id = l.shown_id)
      and not exists (select 1 from private.loot_batches b where b.campaign_id = l.campaign_id
        and position(l.shown_id::text in b.allocations::text) > 0) limit 50 loop
    begin
      delete from public.item_definitions where campaign_id = target_campaign and id = stale;
    exception when foreign_key_violation then null;
    end;
  end loop;
  return private.inventory_finish(request_id, payload, jsonb_build_object('definition_id',
    private.make_layers(target_campaign, target_definition, written)) || jsonb_build_object('face',
    private.keep_face(target_campaign, target_definition, written)));
end;
$fn$;
revoke all on function public.disguise_item(uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function public.disguise_item(uuid, uuid, jsonb, uuid) to authenticated;

create or replace function private.keep_face(target_campaign uuid, target_definition uuid, written jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
begin
  insert into private.item_faces(definition_id, campaign_id, face) values (target_definition, target_campaign, written)
    on conflict (definition_id) do update set face = excluded.face, updated_at = now();
  return written;
end;
$fn$;

-- What an item will seem, written in the storeroom before giving it. Null forgets it.
create or replace function public.save_item_face(target_campaign uuid, target_definition uuid, face jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
begin
  perform 1 from public.campaigns where id = target_campaign for update;
  if not private.is_campaign_dm(target_campaign) then raise exception 'Forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.item_definitions d where d.campaign_id = target_campaign and d.id = target_definition)
      or exists (select 1 from private.item_layers l where l.shown_id = target_definition) then
    raise exception 'Item unavailable' using errcode = '42501'; end if;
  if face is null or jsonb_typeof(face) = 'null' then
    delete from private.item_faces where definition_id = target_definition;
    return null;
  end if;
  return private.keep_face(target_campaign, target_definition, private.item_face(face));
end;
$fn$;
revoke all on function public.save_item_face(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_item_face(uuid, uuid, jsonb) to authenticated;

-- Hides something that somebody has already, or writes again what a hidden thing seems. What its Player had known
-- stays in their past: nothing is taken from their memory. What is hidden then is a copy of it: the one that they have
-- known stays as it was, and what the DM writes on the copy, such as a curse, reaches nobody.
create or replace function public.hide_item(target_campaign uuid, target_item uuid, expected_revision bigint, face jsonb,
  request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('hide', target_campaign, target_item, expected_revision, face); replay jsonb;
  stack public.inventory_items; written jsonb; truth uuid; shown uuid; l private.item_layers;
begin
  replay := private.secret_begin(target_campaign, request_id, payload);
  if replay is not null then return replay; end if;
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item for update;
  if stack.id is null or stack.quantity < 1 then raise exception 'Item unavailable' using errcode = '42501'; end if;
  if stack.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  written := private.item_face(face);
  select * into l from private.item_layers x where x.shown_id = stack.definition_id;
  truth := private.item_root(stack.definition_id);
  -- A curse that its Player does not know stays so: only what the item seems is written again.
  if l.layer = 'identity' and not (written ->> 'hidden')::boolean then
    raise exception 'Invalid request' using errcode = '22023', detail = 'face'; end if;
  if l.shown_id is null then
    insert into public.item_definitions(campaign_id, name, category, icon, rarity, weight_lb, value_gp, description,
        translations, slot_kind, properties, origin, created_by, image_path)
      select d.campaign_id, d.name, d.category, d.icon, d.rarity, d.weight_lb, d.value_gp, d.description, d.translations,
        d.slot_kind, d.properties || jsonb_strip_nulls(jsonb_build_object('looks',
          coalesce(d.properties ->> 'looks', d.basic_key))), 'dm', auth.uid(), d.image_path
      from public.item_definitions d where d.campaign_id = target_campaign and d.id = truth returning id into truth;
  end if;
  shown := private.make_layers(target_campaign, truth, written);
  if shown = truth then raise exception 'Invalid request' using errcode = '22023', detail = 'face'; end if;
  perform private.keep_face(target_campaign, truth, written);
  insert into private.item_past(campaign_id, character_id, definition_id)
    values (target_campaign, stack.character_id, stack.definition_id) on conflict do nothing;
  perform private.off_the_table(target_campaign, stack.character_id, stack.definition_id);
  -- Who is attuned to it still is, if what it seems asks for that too: hiding a curse is not seen.
  update public.inventory_items set definition_id = shown, revision = revision + 1,
      attunement = case when attunement = 'attuned' and exists (select 1 from public.item_definitions d
        where d.id = shown and d.properties -> 'attunement' = 'true'::jsonb) then 'attuned' end
    where id = stack.id returning * into stack;
  perform private.recompute_worn(target_campaign, stack.character_id, true);
  return private.inventory_finish(request_id, payload,
    jsonb_build_object('item_id', stack.id, 'event_id', null, 'revision', stack.revision));
end;
$fn$;
revoke all on function public.hide_item(uuid, uuid, bigint, jsonb, uuid) from public, anon;
grant execute on function public.hide_item(uuid, uuid, bigint, jsonb, uuid) to authenticated;

-- The steps of a secret. The Player: 'study' (the next rest examines it), 'cancel', 'sip' (a potion, at once) and
-- 'face' (the curse that has just kept them from something). The DM: 'tell' the next layer and 'lift' the curse.
create or replace function public.unveil_item(target_campaign uuid, target_item uuid, expected_revision bigint,
  step text, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('unveil', target_campaign, target_item, expected_revision, step);
  replay jsonb; stack public.inventory_items; d public.item_definitions; result jsonb; event_id uuid; curse jsonb;
begin
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item;
  replay := private.inventory_begin(target_campaign, stack.character_id, request_id, payload);
  if replay is not null then return replay; end if;
  if step is null or step not in ('study', 'cancel', 'sip', 'face', 'tell', 'lift') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if step in ('tell', 'lift') and not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into stack from public.inventory_items where id = target_item for update;
  if stack.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if stack.quantity < 1 then raise exception 'Insufficient quantity' using errcode = 'P0001'; end if;
  select * into d from public.item_definitions where id = stack.definition_id;
  if step in ('study', 'sip') and coalesce(d.properties -> 'unidentified' <> 'true'::jsonb, true) then
    raise exception 'Not hidden' using errcode = '22023'; end if;
  if step = 'study' then
    update public.inventory_items set attunement = null, revision = revision + 1
      where campaign_id = target_campaign and character_id = stack.character_id
        and attunement in ('pending', 'study') and id <> stack.id;
    update public.inventory_items set attunement = 'study', revision = revision + 1 where id = stack.id returning * into stack;
  elsif step = 'cancel' then
    update public.inventory_items set attunement = null, revision = revision + 1
      where campaign_id = target_campaign and character_id = stack.character_id
        and definition_id = stack.definition_id and attunement = 'study';
    select * into stack from public.inventory_items where id = stack.id;
  elsif step = 'sip' then
    if d.category <> 'consumable' or d.icon <> 'flask-conical' then
      raise exception 'Not a potion' using errcode = '22023'; end if;
    -- A sip that tells nothing says so, as a rest would.
    if not coalesce((select l.by_rest from private.item_layers l where l.shown_id = d.id), false) then
      raise exception 'Nothing found' using errcode = 'P0001'; end if;
    result := private.open_layer(target_campaign, stack.id, false, request_id);
  elsif step = 'face' then
    -- It tells nothing that the refusal has not told already: what the curse does not hold answers as anything else.
    if not (private.curse_binds(stack.character_id, d.id, 'doff') or private.curse_binds(stack.character_id, d.id, 'attunement')
        or private.curse_binds(stack.character_id, d.id, 'part')) then
      raise exception 'Not hidden' using errcode = '22023'; end if;
    result := private.open_layer(target_campaign, stack.id, true, request_id);
  elsif step = 'tell' then
    result := private.open_layer(target_campaign, stack.id, false, request_id);
    if result is null then raise exception 'Not hidden' using errcode = '22023'; end if;
  else
    curse := private.curse_of(stack.definition_id);
    if curse is null then raise exception 'Not cursed' using errcode = '22023'; end if;
    -- Whoever lifts a curse knows that there was one.
    perform private.open_layer(target_campaign, stack.id, true, gen_random_uuid());
    update public.inventory_items set attunement = null, revision = revision + 1
      where campaign_id = target_campaign and character_id = stack.character_id
        and definition_id = (curse ->> 'root')::uuid and attunement is not null;
    select * into stack from public.inventory_items where id = stack.id;
    if (curse -> 'keeps') ? 'doff' and stack.equipped_slot is not null then
      result := private.unequip_stack(target_campaign, stack.id, gen_random_uuid());
      select * into stack from public.inventory_items where id = (result ->> 'item_id')::uuid;
    end if;
    insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
      before_value, after_value, request_id)
      values (stack.campaign_id, stack.character_id, stack.id, auth.uid(), 'unequip', 0, null,
        private.item_snapshot(stack) || jsonb_build_object('curse', 'lifted'), request_id) returning id into event_id;
    perform private.recompute_worn(target_campaign, stack.character_id, true);
    result := jsonb_build_object('item_id', stack.id, 'event_id', event_id, 'revision', stack.revision);
  end if;
  return private.inventory_finish(request_id, payload, coalesce(result,
    jsonb_build_object('item_id', stack.id, 'event_id', null, 'revision', stack.revision)));
end;
$fn$;
revoke all on function public.unveil_item(uuid, uuid, bigint, text, uuid) from public, anon;
grant execute on function public.unveil_item(uuid, uuid, bigint, text, uuid) to authenticated;

-- What only the DM knows of the storeroom, in one reading: the value of each thing, what hides under each one that is
-- shown, what each will seem, and what was sold to a shop without anybody knowing what it was. Null for anyone else.
create or replace function public.get_storeroom_notes(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if not private.is_campaign_dm(target_campaign) then return null; end if;
  return jsonb_build_object(
    'values', coalesce((select jsonb_object_agg(d.id, d.value_gp) from public.item_definitions d
      where d.campaign_id = target_campaign and d.value_gp is not null), '{}'::jsonb),
    'layers', coalesce((select jsonb_object_agg(l.shown_id, jsonb_build_object('next', l.next_id, 'layer', l.layer,
        'by_rest', l.by_rest, 'acts', l.acts)) from private.item_layers l where l.campaign_id = target_campaign), '{}'::jsonb),
    'faces', coalesce((select jsonb_object_agg(f.definition_id, f.face) from private.item_faces f
      where f.campaign_id = target_campaign), '{}'::jsonb),
    'sold', coalesce((select jsonb_agg(jsonb_build_object('definition_id', s.shown, 'character_id', s.character_id,
        'at', s.created_at) order by s.created_at desc) from (
      select l.shown_id shown, e.character_id, e.created_at from public.inventory_events e
        join private.item_layers l on l.campaign_id = e.campaign_id and l.shown_id::text = e.after_value ->> 'definition_id'
       where e.campaign_id = target_campaign and e.kind = 'sale' and e.undone_by is null
         and e.created_at > now() - interval '30 days' order by e.created_at desc limit 20) s), '[]'::jsonb));
end;
$fn$;
revoke all on function public.get_storeroom_notes(uuid) from public, anon;
grant execute on function public.get_storeroom_notes(uuid) to authenticated;

-- What the reader's own characters found out and they have not seen yet.
create or replace function public.get_item_reveals(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'item_id', x.item_id, 'character_id', x.character_id,
      'layer', x.layer, 'created_at', x.created_at,
      'was', jsonb_build_object('id', was.id, 'name', was.name, 'translations', was.translations),
      'now_id', x.now_id) order by x.created_at, x.id)
    from (select r.* from private.item_reveals r join public.characters c on c.id = r.character_id
      where r.campaign_id = target_campaign and r.seen_at is null and c.user_id = auth.uid()
        and r.created_at > now() - interval '30 days' order by r.created_at, r.id limit 10) x
    join public.item_definitions was on was.id = x.was_id), '[]'::jsonb);
end;
$fn$;
revoke all on function public.get_item_reveals(uuid) from public, anon;
grant execute on function public.get_item_reveals(uuid) to authenticated;
create or replace function public.see_item_reveals(target_campaign uuid, seen uuid[]) returns integer
language plpgsql security definer set search_path = '' as $fn$
declare n integer;
begin
  if auth.uid() is null or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if seen is null or cardinality(seen) not between 1 and 50 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  update private.item_reveals r set seen_at = now() from public.characters c
    where r.campaign_id = target_campaign and r.id = any(seen) and r.seen_at is null
      and c.id = r.character_id and c.user_id = auth.uid();
  get diagnostics n = row_count;
  return n;
end;
$fn$;
revoke all on function public.see_item_reveals(uuid, uuid[]) from public, anon;
grant execute on function public.see_item_reveals(uuid, uuid[]) to authenticated;

-- 20261213120000 plus the seal of something unidentified and what its picture is chosen by.
create or replace function private.trade_items_json(target_trade uuid, target_side text) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('item_id', o.item_id, 'definition_id', d.id,
      'name', d.name, 'icon', d.icon, 'rarity', d.rarity, 'category', d.category,
      'translations', d.translations, 'quantity', o.quantity,
      -- RYT-109: both members of the trade see what is on the table.
      'image_path', d.image_path, 'description', d.description,
      'unidentified', coalesce(d.properties -> 'unidentified' = 'true'::jsonb, false),
      'looks', d.properties ->> 'looks', 'slot_kind', d.slot_kind) order by d.name, o.item_id), '[]'::jsonb)
    from public.trade_offer_items o
    join public.inventory_items i on i.campaign_id = o.campaign_id and i.id = o.item_id
    join public.item_definitions d on d.campaign_id = i.campaign_id and d.id = i.definition_id
   where o.trade_id = target_trade and o.side = target_side);
end;
$fn$;

-- A new kind of news: something was found out. It never says what in its row, which a phone may print.
alter table private.player_news drop constraint if exists player_news_kind_check;
alter table private.player_news add constraint player_news_kind_check check (kind in ('kit_undone',
  'order_decided', 'proposal_decided', 'trade_ended', 'trade_invited', 'item_received', 'item_removed',
  'gold_changed', 'quest_revealed', 'quest_changed', 'shop_opened', 'chronicle_revealed', 'level_available',
  'rest_resolved', 'stash_left', 'item_revealed'));
create or replace function private.news_module(news_kind text) returns text
language sql immutable set search_path = '' as $fn$
  select case
    when news_kind in ('kit_undone', 'proposal_decided', 'trade_ended', 'trade_invited', 'item_received',
      'item_removed', 'gold_changed', 'stash_left', 'item_revealed') then 'inventory'
    when news_kind in ('order_decided', 'shop_opened') then 'shops'
    when news_kind in ('quest_revealed', 'quest_changed') then 'quests'
    when news_kind = 'chronicle_revealed' then 'chronicles'
    when news_kind in ('level_available', 'rest_resolved') then 'party'
  end;
$fn$;
create or replace function private.news_personal(news_kind text) returns boolean
language sql immutable set search_path = '' as $fn$
  select news_kind in ('kit_undone', 'order_decided', 'proposal_decided', 'trade_ended', 'trade_invited',
    'item_received', 'item_removed', 'gold_changed', 'item_revealed');
$fn$;
-- 20270302140000 plus what was found out: the phone is told that it was something, never what.
create or replace function private.push_stash(target_campaign uuid, viewer uuid, tx xid8) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare finder uuid;
begin
  if exists (select 1 from private.player_news n join public.campaigns c on c.id = n.campaign_id
      where n.user_id = viewer and n.campaign_id = target_campaign and n.tx_id = tx and n.kind = 'stash_left'
        and private.news_view(n, viewer, c.player_modules) is not null) then
    return '{"kind": "gift", "character_id": null, "stash": true}'::jsonb;
  end if;
  select n.character_id into finder from private.player_news n join public.campaigns c on c.id = n.campaign_id
    where n.user_id = viewer and n.campaign_id = target_campaign and n.tx_id = tx and n.kind = 'item_revealed'
      and private.news_view(n, viewer, c.player_modules) is not null limit 1;
  if finder is null then return null; end if;
  return jsonb_build_object('kind', 'gift', 'character_id', finder, 'reveal', true);
end;
$fn$;

revoke all on function private.attune(uuid, uuid, boolean, uuid),
  private.curse_acts(uuid, uuid),
  private.curse_binds(uuid, uuid, text),
  private.curse_holds(),
  private.curse_of(uuid),
  private.curse_refuses(uuid, integer),
  private.inventory_finish(uuid, jsonb, jsonb),
  private.item_face(jsonb),
  private.item_mundane(jsonb, text),
  private.item_root(uuid),
  private.keep_face(uuid, uuid, jsonb),
  private.make_layers(uuid, uuid, jsonb),
  private.names_only(jsonb),
  private.news_module(text),
  private.news_personal(text),
  private.off_the_table(uuid, uuid, uuid),
  private.open_layer(uuid, uuid, boolean, uuid),
  private.push_stash(uuid, uuid, xid8),
  private.rest_apply(uuid, uuid, text, integer, integer),
  private.rest_told(uuid, jsonb, boolean),
  private.secret_begin(uuid, uuid, jsonb),
  private.stash_finish(uuid, uuid, jsonb, jsonb),
  private.trade_items_json(uuid, text),
  private.without_curse(text)
  from public, anon, authenticated;
$ddl$;
begin
  if to_regprocedure('private.worn_score(uuid,uuid,text)') is null or to_regprocedure('private.rest_told(uuid,jsonb,boolean)') is null then
    raise exception 'Apply 20270312120000_worn_equipment_rules.sql first'; end if;
  if to_regclass('pre.inventory_items') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.worn_score(uuid,uuid,text)') is null
        or to_regprocedure('pre_private.rest_told(uuid,jsonb,boolean)') is null then
      raise exception 'Incomplete PRE prerequisites for what an item hides';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Lines of functions that exist: a curse is checked as it is written; the Players' search, pictures and adding leave
-- out what the storeroom keeps a secret about, and the DM's search what only makes things seem; nobody sells what
-- nobody knows; and nothing that a curse holds goes on the table.
do $lines$
declare env text; helper text; one record; fn regprocedure; def text; old_text text;
begin
  foreach env in array array['public', 'pre'] loop
    helper := case env when 'public' then 'private' else 'pre_private' end;
    if env = 'pre' and to_regclass('pre.inventory_items') is null then continue; end if;
    for one in select * from (values
      (helper || '.item_properties(jsonb)',
       $old$    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.bases'; end if;
  return value;$old$,
       $new$    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.bases'; end if;
  if value ? 'curse' and (jsonb_typeof(value -> 'curse') <> 'object'
      or exists (select 1 from jsonb_object_keys(value -> 'curse') k where k not in ('keeps', 'as'))
      or jsonb_typeof(coalesce(value #> '{curse,keeps}', '[]'::jsonb)) <> 'array'
      or jsonb_typeof(coalesce(value #> '{curse,as}', '{}'::jsonb)) <> 'object') then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.curse'; end if;
  if value ? 'curse' and (exists (select 1 from jsonb_array_elements(coalesce(value #> '{curse,keeps}', '[]'::jsonb)) k
        where k #>> '{}' is null or k #>> '{}' not in ('doff', 'attunement', 'part'))
      or jsonb_array_length(coalesce(value #> '{curse,keeps}', '[]'::jsonb)) > 3
      or exists (select 1 from jsonb_each(coalesce(value #> '{curse,as}', '{}'::jsonb)) a where a.key not in ('en', 'es')
        or jsonb_typeof(a.value) <> 'string' or char_length(trim(a.value #>> '{}')) not between 1 and 100)) then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.curse'; end if;
  if value ? 'looks' and (jsonb_typeof(value -> 'looks') <> 'string'
      or value ->> 'looks' !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$') then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.looks'; end if;
  -- RYT-293: only private.make_layers writes that something is not identified.
  return value - 'unidentified';$new$),
      (env || '.search_campaign_items(uuid,text,integer)',
       $old$        and (dm or d.basic_key is not null or d.created_by = viewer or exists ($old$,
       $new$        and not (dm and exists (select 1 from private.item_layers l where l.shown_id = d.id))
        and (dm or (d.basic_key is not null and not d.properties ? 'curse') or d.created_by = viewer or exists ($new$),
      -- What only makes something seem another thing is said with what it is: on sale it is a listing like any other, and
      -- the picker leaves it out.
      (env || '.get_shop_admin(uuid)',
       $old$'is_template', d.is_template) order by d.name)$old$,
       $new$'is_template', d.is_template) || coalesce((select jsonb_build_object('hides',
            jsonb_build_object('name', r.name, 'translations', r.translations)) from public.item_definitions r
          where r.id = private.item_root(d.id) and r.id <> d.id), '{}'::jsonb) order by d.name)$new$),
      (env || '.get_campaign_pack_images(uuid)',
       $old$           where d.campaign_id = target_campaign and d.basic_key = x.id))))$old$,
       $new$           where d.campaign_id = target_campaign and d.basic_key = x.id and (not d.properties ? 'curse'
             or (d.campaign_id, d.id) in (select k.campaign_id, k.definition_id from private.my_carried_definitions() k))))))$new$),
      (env || '.grant_item(uuid,uuid,uuid,integer,uuid)',
       $old$  if def.id is null or def.archived then raise exception 'Item unavailable' using errcode = '42501'; end if;$old$,
       $new$  if def.id is null or def.archived or (not dm and def.basic_key is not null
      and def.properties ? 'curse') then
    raise exception 'Item unavailable' using errcode = '42501'; end if;$new$),
      (helper || '.resale_price(uuid,uuid)',
       $old$  return greatest(0, private.resale_round(base$old$,
       $new$  -- RYT-293: no price for what nobody knows what it is.
  if exists (select 1 from public.item_definitions d where d.id = target_definition
      and d.properties -> 'unidentified' = 'true'::jsonb) then return 0; end if;
  return greatest(0, private.resale_round(base$new$),
      (env || '.sell_to_shop(uuid,uuid,uuid,jsonb,text,uuid,boolean)',
       $old$    if coalesce((select sum(quantity) from public.inventory_items where campaign_id = target_campaign$old$,
       $new$    if exists (select 1 from public.item_definitions d where d.campaign_id = target_campaign
        and d.id = target_definition and d.properties -> 'unidentified' = 'true'::jsonb) then
      raise exception 'Unidentified' using errcode = 'P0001'; end if;
    if not private.is_campaign_dm(target_campaign)
        and private.curse_binds(target_character, target_definition, 'part')
        and (select sum(i.quantity) from public.inventory_items i where i.character_id = target_character
          and i.definition_id = target_definition and i.quantity > 0) <= qty then
      raise exception 'Cursed' using errcode = 'P0001'; end if;
    if coalesce((select sum(quantity) from public.inventory_items where campaign_id = target_campaign$new$),
      (env || '.set_trade_offer(uuid,uuid,uuid,bigint,jsonb,numeric,uuid)',
       $old$    if stack.equipped_slot is not null then raise exception 'Item equipped' using errcode = 'P0001'; end if;$old$,
       $new$    if stack.equipped_slot is not null then raise exception 'Item equipped' using errcode = 'P0001'; end if;
    if not private.is_campaign_dm(target_campaign) and private.curse_refuses(stack.id, wanted) then
      raise exception 'Cursed' using errcode = 'P0001'; end if;$new$),
      -- What something seems is written again with hide_item: as an item, it would lose what it hides.
      (env || '.save_item_definition(uuid,uuid,bigint,jsonb,uuid)',
       $old$    if current.revision is distinct from expected_revision then$old$,
       $new$    if exists (select 1 from private.item_layers l where l.shown_id = current.id) then
      raise exception 'Already hidden' using errcode = 'P0001'; end if;
    if current.revision is distinct from expected_revision then$new$),
      (env || '.resolve_item_change(uuid,uuid,text,text,jsonb,text,bigint,uuid)',
       $old$    if apply_to = 'campaign' then$old$,
       $new$    if exists (select 1 from private.item_layers l where l.shown_id = item.id) then
      raise exception 'Already hidden' using errcode = 'P0001'; end if;
    if apply_to = 'campaign' then$new$),
      -- What hides the item that goes hides the one that stays.
      (env || '.merge_item_definitions(uuid,uuid,uuid,bigint,bigint,uuid)',
       $old$  if src.revision is distinct from source_revision or dst.revision is distinct from target_revision then$old$,
       $new$  if exists (select 1 from private.item_layers l where l.shown_id in (src.id, dst.id)) then
    raise exception 'Already hidden' using errcode = 'P0001'; end if;
  update private.item_layers set next_id = target_definition where next_id = source_definition;
  if src.revision is distinct from source_revision or dst.revision is distinct from target_revision then$new$),
      -- A copy made to hide something has the picture of the item that it was.
      (helper || '.can_read_item_image(uuid,uuid,text)',
       $old$            where i.campaign_id = target_campaign and i.definition_id = d.id and i.quantity > 0$old$,
       $new$            where i.campaign_id = target_campaign and i.quantity > 0 and (i.definition_id = d.id
                or exists (select 1 from public.item_definitions x where x.campaign_id = target_campaign
                  and x.id = i.definition_id and x.image_path = object_name))$new$),
      (helper || '.news_payload_ok(text,jsonb)',
       $old$    when 'trade_invited' then array['trade_id', 'partner_name']$old$,
       $new$    when 'trade_invited' then array['trade_id', 'partner_name']
    when 'item_revealed' then array[]::text[]$new$),
      (helper || '.news_view(private.player_news,uuid,text[])',
       $old$  elsif n.kind = 'stash_left' then$old$,
       $new$  elsif n.kind = 'item_revealed' then
    select d.name into title from public.inventory_items i
      join public.item_definitions d on d.campaign_id = i.campaign_id and d.id = i.definition_id
      where i.campaign_id = n.campaign_id and i.character_id = n.character_id and i.id = n.subject_id;
    subject := jsonb_build_object('title', title);
  elsif n.kind = 'stash_left' then$new$),
      (helper || '.news_view(private.player_news,uuid,text[])',
       $old$    when n.kind = 'order_decided' then (select o.id from public.shop_orders o$old$,
       $new$    when n.kind = 'item_revealed' then (select i.id from public.inventory_items i
      where i.campaign_id = n.campaign_id and i.character_id = n.character_id and i.id = n.subject_id and i.quantity > 0)
    when n.kind = 'order_decided' then (select o.id from public.shop_orders o$new$),
      -- The DM's assistant reads both faces; nobody else's row has the second.
      (env || '.get_party_sheets(uuid)',
       $old$          select jsonb_agg(jsonb_build_object('item', d.name, 'quantity', i.quantity,$old$,
       $new$          select jsonb_agg(case when dm and private.item_root(d.id) <> d.id then (select jsonb_build_object('hides',
                jsonb_build_object('item', r.name, 'description', left(r.description, 2000), 'properties', r.properties))
              from public.item_definitions r where r.id = private.item_root(d.id)) else '{}'::jsonb end
              || jsonb_build_object('item', d.name, 'quantity', i.quantity,$new$)
      ) v(signature, was, becomes) loop
      fn := to_regprocedure(case env when 'pre' then replace(one.signature, 'private.player_news', 'pre_private.player_news')
        else one.signature end);
      if fn is null then raise exception '% missing', one.signature; end if;
      def := replace(pg_get_functiondef(fn), chr(13), '');
      old_text := replace(one.was, chr(13), '');
      if env = 'pre' then old_text := replace(replace(old_text, 'private.', 'pre_private.'), 'public.', 'pre.'); end if;
      if (length(def) - length(replace(def, old_text, ''))) / length(old_text) <> 1 then
        raise exception '% changed: its line was not found once', one.signature; end if;
      execute replace(def, old_text, case env when 'public' then replace(one.becomes, chr(13), '')
        else replace(replace(replace(one.becomes, chr(13), ''), 'private.', 'pre_private.'), 'public.', 'pre.') end);
    end loop;
  end loop;
end;
$lines$;
