-- RYT-290: what a character wears counts, by the rules (owner's decisions of 1 January 2027,
-- docs/evidence/RYT-290/design.md; ADR 089).
--
-- What.
--   - item_definitions.slot_kind and inventory_items.equipped_slot gain 'wrists': gloves and bracers are worn together.
--   - item_definitions.properties gains `attunement` (true) and `effects` (bonuses, abilities, resistances,
--     senses, speeds, advantages, charges), and `bases` (what a magic weapon or armour without a type may be),
--     all validated in private.item_properties.
--   - inventory_items.attunement: 'pending' or 'attuned'. It is read by character and definition, since nobody can
--     be attuned to two copies: the row only carries the mark, and a trigger hands it to another unit of the same
--     item when the row is emptied, or ends it when nothing is left.
--   - character_sheets.equipment_hp: the part of max_hp that comes from what is worn, so that it can be taken
--     back. max_hp keeps being the whole maximum everywhere.
--   - private.recompute_worn computes armour class and that part. private.recompute_armor_class calls it.
--   - public.wear_item equips in one step and puts away what was there. public.unequip_item and
--     private.equip_stack keep the name, picture and notes of a Player's own copy, which they lost.
--   - public.set_attunement, public.set_character_training; a rest completes the attunement that waits.
--
-- Actor matrix.
--   anon / outsider / inactive member / other Player / DM of another campaign: 'Forbidden', no reads.
--   assigned active Player: wears, asks for, cancels and ends an attunement, and says what their character is
--     trained in, for their own character.
--   campaign DM: the same for every character, and completes an attunement without a rest.
--   Reads follow inventory_items_read and the sheet's policy, unchanged.
--
-- Locks. The campaign first, then the rows of the character.
-- Functions that call others are plpgsql: the refresh of PRE creates them in alphabetical order, before their helpers.
-- Clients already open. They select columns by name, so the new ones do not reach them; attunement is written
--   in the ledger as 'equip' and 'unequip' with a mark, the kinds they know.
-- PRE. The same DDL runs in pre / pre_private with pre_admin.remap. Recovery: a web without attunement, then
--   recompute_armor_class from 20261118120000, equip_stack from 20270214120000, unequip_item from 20261031120000,
--   rest_apply from 20261203120000 and item_properties from 20261120120000; the columns stay.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.item_definitions drop constraint if exists item_definitions_slot_kind_check;
alter table public.item_definitions add constraint item_definitions_slot_kind_check check (slot_kind in
  ('head', 'neck', 'cloak', 'body', 'wrists', 'hands', 'belt', 'feet', 'ring', 'one_hand', 'two_hands', 'shield', 'none'));
alter table public.inventory_items drop constraint if exists inventory_items_equipped_slot_check;
alter table public.inventory_items add constraint inventory_items_equipped_slot_check check (equipped_slot in
  ('head', 'neck', 'cloak', 'body', 'wrists', 'hands', 'belt', 'feet', 'ring_1', 'ring_2', 'main_hand', 'off_hand'));
alter table public.inventory_items add column if not exists attunement text
  constraint inventory_items_attunement_check check (attunement in ('pending', 'attuned'));
create index if not exists inventory_items_attuned on public.inventory_items (campaign_id, character_id)
  where attunement is not null;
alter table public.character_sheets add column if not exists equipment_hp integer not null default 0
  constraint character_sheets_equipment_hp_check check (equipment_hp between -9999 and 9999);

-- A whole number between two others, written as jsonb writes it (1.0 is whole too).
create or replace function private.whole_between(value jsonb, lowest integer, highest integer) returns boolean
language plpgsql immutable set search_path = '' as $fn$
begin
  if value is null or jsonb_typeof(value) <> 'number' then return false; end if;
  return (value #>> '{}')::numeric = trunc((value #>> '{}')::numeric)
    and (value #>> '{}')::numeric between lowest and highest;
end;
$fn$;
revoke all on function private.whole_between(jsonb, integer, integer) from public, anon, authenticated;

-- The effects of an item, every key known and in range. Unknown keys are refused: a mistyped one would be
-- an effect that nobody applies.
create or replace function private.item_effects(value jsonb) returns boolean
language plpgsql immutable set search_path = '' as $fn$
declare k text; v jsonb; e record;
  abilities constant text[] := array['str', 'dex', 'con', 'int', 'wis', 'cha'];
  damages constant text[] := array['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic',
    'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'];
begin
  if jsonb_typeof(value) is distinct from 'object' then return false; end if;
  for k, v in select * from jsonb_each(value) loop
    if k in ('acBonus', 'saveBonus', 'checkBonus', 'spellAttackBonus', 'spellDcBonus', 'hpPerLevel') then
      if not private.whole_between(v, -10, 10) then return false; end if;
    elsif k = 'charges' then
      if not private.whole_between(v, 1, 99) then return false; end if;
    elsif k = 'unarmoredBase' then
      if not private.whole_between(v, 0, 30) then return false; end if;
    elsif k = 'unarmored' then
      if jsonb_typeof(v) <> 'boolean' then return false; end if;
    elsif k in ('abilitySet', 'abilityBonus') then
      if jsonb_typeof(v) <> 'object' then return false; end if;
      for e in select * from jsonb_each(v) loop
        if e.key <> all(abilities) or not private.whole_between(e.value, -10, 30) then return false; end if;
      end loop;
    elsif k = 'skillBonus' then
      if jsonb_typeof(v) <> 'object' then return false; end if;
      for e in select * from jsonb_each(v) loop
        if e.key !~ '^[a-zA-Z]{2,30}$' or not private.whole_between(e.value, -10, 20) then return false; end if;
      end loop;
    elsif k = 'extraDamage' then
      if jsonb_typeof(v) <> 'object' or coalesce(v ->> 'dice', '') !~ '^[0-9]{1,2}d[0-9]{1,3}$'
          or exists (select 1 from jsonb_object_keys(v) x where x not in ('dice', 'type'))
          or (v ? 'type' and coalesce(v ->> 'type', '') <> all(damages)) then return false; end if;
    elsif k in ('resistances', 'immunities', 'advantage', 'disadvantage', 'conditionImmunities', 'traits') then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 20 then return false; end if;
      for e in select x from jsonb_array_elements(v) x loop
        if jsonb_typeof(e.x) <> 'string' or (e.x #>> '{}') !~ '^[a-zA-Z.-]{2,30}$' then return false; end if;
        if k in ('resistances', 'immunities') and (e.x #>> '{}') <> all(damages) then return false; end if;
      end loop;
    elsif k in ('senses', 'speeds') then
      if jsonb_typeof(v) <> 'object' then return false; end if;
      for e in select * from jsonb_each(v) loop
        if not (case k when 'senses' then e.key in ('darkvision', 'blindsight', 'truesight', 'tremorsense')
              else e.key in ('fly', 'swim', 'climb') end)
            or jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 0 and 1000 then
          return false; end if;
      end loop;
    else return false;
    end if;
  end loop;
  return true;
end;
$fn$;
revoke all on function private.item_effects(jsonb) from public, anon, authenticated;

-- 20261120120000 plus attunement, effects and bases.
create or replace function private.item_properties(value jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
declare box jsonb; n numeric; rule record;
begin
  if value is null or jsonb_typeof(value) = 'null' then return '{}'::jsonb; end if;
  if jsonb_typeof(value) <> 'object' or pg_column_size(value) > 4096 then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties'; end if;
  -- What the armour class, the attacks and the sheet count with: whole and in the range the browser reads.
  for rule in select * from (values ('base', 0, 30), ('strReq', 0, 30), ('acBonus', -5, 10), ('attackBonus', -5, 10),
      ('damageBonus', -5, 10), ('speedBonus', -30, 60), ('flatDamage', 1, 20)) r(k, lowest, highest) loop
    if value ? rule.k and not private.whole_between(value -> rule.k, rule.lowest, rule.highest) then
      raise exception 'Invalid request' using errcode = '22023', detail = 'properties.' || rule.k; end if;
  end loop;
  if value ? 'dexCap' and jsonb_typeof(value -> 'dexCap') <> 'null'
      and not private.whole_between(value -> 'dexCap', 0, 10) then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.dexCap'; end if;
  if value ? 'ranged' and jsonb_typeof(value -> 'ranged') <> 'boolean' then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.ranged'; end if;
  if value ? 'mastery' and (jsonb_typeof(value -> 'mastery') <> 'string'
      or char_length(trim(value ->> 'mastery')) not between 1 and 40) then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.mastery'; end if;
  if value ? 'rations' and (jsonb_typeof(value -> 'rations') <> 'number'
      or (value ->> 'rations')::numeric not between 0 and 100
      or (value ->> 'rations')::numeric <> round((value ->> 'rations')::numeric, 1)) then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.rations'; end if;
  if value ? 'water' and (jsonb_typeof(value -> 'water') <> 'number'
      or (value ->> 'water')::numeric not between 0 and 100
      or (value ->> 'water')::numeric <> round((value ->> 'water')::numeric, 1)) then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.water'; end if;
  if value ? 'container' then
    box := value -> 'container';
    if jsonb_typeof(box) <> 'object'
        or exists (select 1 from jsonb_object_keys(box) k where k not in ('capacityLb', 'loadReductionPercent'))
        or jsonb_typeof(box -> 'capacityLb') is distinct from 'number'
        or jsonb_typeof(box -> 'loadReductionPercent') is distinct from 'number'
        or (box ->> 'capacityLb')::numeric not between 0 and 10000 then
      raise exception 'Invalid request' using errcode = '22023', detail = 'properties.container'; end if;
    n := (box ->> 'loadReductionPercent')::numeric;
    if n not between 0 and 90 or n <> trunc(n) then
      raise exception 'Invalid request' using errcode = '22023', detail = 'properties.container'; end if;
  end if;
  if value ? 'attunement' and jsonb_typeof(value -> 'attunement') <> 'boolean' then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.attunement'; end if;
  if value ? 'effects' and not private.item_effects(value -> 'effects') then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.effects'; end if;
  if value ? 'bases' and (jsonb_typeof(value -> 'bases') <> 'array' or jsonb_array_length(value -> 'bases') > 60
      or exists (select 1 from jsonb_array_elements(value -> 'bases') b
        where jsonb_typeof(b) <> 'string' or (b #>> '{}') !~ '^[a-zA-Z][a-zA-Z0-9]{1,48}$')) then
    raise exception 'Invalid request' using errcode = '22023', detail = 'properties.bases'; end if;
  return value;
end;
$fn$;
revoke all on function private.item_properties(jsonb) from public, anon, authenticated;

-- Whether a character is attuned to an item: nobody can be to two copies, so any unit answers.
create or replace function private.is_attuned(target_character uuid, target_definition uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select exists (select 1 from public.inventory_items i where i.character_id = target_character
    and i.definition_id = target_definition and i.quantity > 0 and i.attunement = 'attuned'));
end;
$fn$;
revoke all on function private.is_attuned(uuid, uuid) from public, anon, authenticated;

-- What is on the character: worn, or working without a place of its own once attuned. `works` is false
-- for an item that asks for an attunement it does not have: its armour and its dice count, its magic does not.
-- Nobody is attuned to two copies: with two on, the first in the order of the places works.
create or replace function private.worn_items(target_campaign uuid, target_character uuid)
returns table (slot text, category text, properties jsonb, works boolean)
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return query select i.equipped_slot, d.category, d.properties,
      coalesce(d.properties -> 'attunement' <> 'true'::jsonb, true) or (private.is_attuned(target_character, d.id)
        and row_number() over (partition by d.id order by i.equipped_slot collate "C", i.id) = 1)
    from public.inventory_items i
    join public.item_definitions d on d.campaign_id = i.campaign_id and d.id = i.definition_id
   where i.campaign_id = target_campaign and i.character_id = target_character and i.quantity > 0
     and (i.equipped_slot is not null or (i.attunement = 'attuned' and d.slot_kind = 'none'
       and d.properties -> 'attunement' = 'true'::jsonb));
end;
$fn$;
revoke all on function private.worn_items(uuid, uuid) from public, anon, authenticated;

-- An ability score with what is worn: a bonus stops at 20 and never lowers, a fixed score only raises.
create or replace function private.worn_ability(build jsonb, worn jsonb, ability text, with_worn boolean) returns integer
language plpgsql immutable set search_path = '' as $fn$
declare score integer; added integer; fixed integer;
begin
  score := least(30, private.rest_int(build #> array['baseAbilities', ability], 10)
    + private.rest_int(build #> array['bonuses', ability], 0));
  if not with_worn then return greatest(1, score); end if;
  select coalesce(sum(private.rest_int(w #> array['effects', 'abilityBonus', ability], 0)), 0),
      coalesce(max(private.rest_int(w #> array['effects', 'abilitySet', ability], 0)), 0)
    into added, fixed from jsonb_array_elements(worn) w;
  return greatest(case when added > 0 then greatest(score, least(20, score + added)) else score + added end, fixed, 1);
end;
$fn$;
revoke all on function private.worn_ability(jsonb, jsonb, text, boolean) from public, anon, authenticated;

-- The score a character has now, for the rules that only need one.
create or replace function private.worn_score(target_campaign uuid, target_character uuid, ability text) returns integer
language plpgsql stable security definer set search_path = '' as $fn$
declare b jsonb; working jsonb;
begin
  select case when jsonb_typeof(s.build) = 'object' then s.build end into b from public.character_sheets s
    where s.campaign_id = target_campaign and s.character_id = target_character;
  select coalesce(jsonb_agg(w.properties), '[]'::jsonb) into working
    from private.worn_items(target_campaign, target_character) w where w.works;
  return private.worn_ability(coalesce(b, '{}'::jsonb), working, ability, true);
end;
$fn$;
revoke all on function private.worn_score(uuid, uuid, text) from public, anon, authenticated;

-- 20261210120000 with what is worn: a raised Dexterity and what adds to every check are in the sheet's initiative.
create or replace function private.initiative_cap(target_campaign uuid, target_character uuid) returns integer
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return coalesce((
    select floor((private.worn_score(target_campaign, target_character, 'dex') - 10) / 2.0)::integer
      + case when exists (select 1 from jsonb_array_elements(
            case when jsonb_typeof(s.build -> 'features') = 'array' then s.build -> 'features' else '[]'::jsonb end) f
          where lower(btrim(f ->> 'name')) in ('alert', 'alerta'))
        then 2 + (greatest(1, coalesce(s.level, 1)) - 1) / 4 else 0 end
      + coalesce((select sum(private.rest_int(w.properties #> '{effects,checkBonus}', 0))
          from private.worn_items(target_campaign, target_character) w where w.works), 0)::integer
    from public.character_sheets s where s.campaign_id = target_campaign and s.character_id = target_character), 0);
end;
$fn$;
revoke all on function private.initiative_cap(uuid, uuid) from public, anon, authenticated;

-- A shield gives its bonus to who is trained in it: what the sheet says, else the class. A class that is not
-- of the SRD says nothing, and then it counts.
create or replace function private.knows_shield(build jsonb) returns boolean
language plpgsql immutable set search_path = '' as $fn$
begin
  return (select coalesce(case when jsonb_typeof(build #> '{training,shield}') = 'boolean'
      then (build #>> '{training,shield}')::boolean end,
    coalesce(build ->> 'classKey', '') not in ('bard', 'monk', 'rogue', 'sorcerer', 'warlock', 'wizard')));
end;
$fn$;
revoke all on function private.knows_shield(jsonb) from public, anon, authenticated;

-- 20261118120000 (recompute_armor_class) with attunement, abilities and effects of what is worn, shield training,
-- and the hit points that a worn Constitution gives. Mirrored in src/features/characters/domain/worn.ts.
create or replace function private.recompute_worn(target_campaign uuid, target_character uuid, bump boolean) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  sheet public.character_sheets;
  worn jsonb; working jsonb;
  dex_mod integer; con_mod integer; wis_mod integer; cha_mod integer;
  armor jsonb; armor_works boolean; shield jsonb;
  has_shield boolean := false;
  shield_bonus integer := 0;
  extra_items integer := 0;
  robe integer;
  class_key text; subclass_key text; subclass_txt text;
  lvl integer; feats jsonb; rem jsonb;
  monk_ok boolean := false; barb_ok boolean := false; draconic_ok boolean := false;
  defense_ok boolean := false; dual_wield boolean := false;
  base_ac integer; ac integer; hp integer; hp_max integer; base_hp integer;
begin
  select * into sheet from public.character_sheets
    where campaign_id = target_campaign and character_id = target_character for update;
  if sheet.character_id is null or sheet.build -> 'baseAbilities' is null then return; end if;

  select coalesce(jsonb_agg(w.properties || jsonb_build_object('_slot', w.slot, '_category', w.category, '_works', w.works)), '[]'::jsonb)
    into worn from private.worn_items(target_campaign, target_character) w;
  select coalesce(jsonb_agg(w), '[]'::jsonb) into working from jsonb_array_elements(worn) w where (w ->> '_works')::boolean;

  class_key := coalesce(sheet.build ->> 'classKey', '');
  subclass_key := coalesce(sheet.build ->> 'subclassKey', '');
  subclass_txt := translate(lower(coalesce(sheet.build ->> 'subclass', '')), 'áéíóúüñàèìòù', 'aeiouunaeiou');
  lvl := coalesce(sheet.level, 1);
  feats := case when jsonb_typeof(sheet.build -> 'features') = 'array' then sheet.build -> 'features' else '[]'::jsonb end;
  rem := case when jsonb_typeof(sheet.build -> 'removed') = 'array' then sheet.build -> 'removed' else '[]'::jsonb end;
  con_mod := floor((private.worn_ability(sheet.build, working, 'con', true) - 10) / 2.0)::integer;
  hp := lvl * (con_mod - floor((private.worn_ability(sheet.build, working, 'con', false) - 10) / 2.0)::integer)
    + lvl * coalesce((select sum(private.rest_int(w #> '{effects,hpPerLevel}', 0)) from jsonb_array_elements(working) w), 0);
  -- What is stored is the part that was really added, so that taking it off gives back the same maximum.
  base_hp := greatest(1, sheet.max_hp - sheet.equipment_hp);
  hp_max := greatest(1, least(9999, base_hp + hp));
  hp := greatest(-9999, least(9999, hp_max - base_hp));
  if hp <> sheet.equipment_hp or hp_max <> sheet.max_hp then
    update public.character_sheets set max_hp = hp_max, equipment_hp = hp,
      revision = revision + case when bump then 1 else 0 end
      where campaign_id = target_campaign and character_id = target_character;
    update public.character_vitals set current_hp = hp_max, revision = revision + 1
      where campaign_id = target_campaign and character_id = target_character and current_hp > hp_max;
  end if;

  if jsonb_typeof(sheet.build -> 'acOverride') = 'number' then
    ac := greatest(0, least(99, private.rest_int(sheet.build -> 'acOverride', 10)));
    if ac is distinct from sheet.armor_class then
      update public.character_sheets set armor_class = ac
        where campaign_id = target_campaign and character_id = target_character;
    end if;
    return;
  end if;

  dex_mod := floor((private.worn_ability(sheet.build, working, 'dex', true) - 10) / 2.0)::integer;
  wis_mod := floor((private.worn_ability(sheet.build, working, 'wis', true) - 10) / 2.0)::integer;
  cha_mod := floor((private.worn_ability(sheet.build, working, 'cha', true) - 10) / 2.0)::integer;

  select w, (w ->> '_works')::boolean into armor, armor_works from jsonb_array_elements(worn) w
    where w ->> '_slot' = 'body' and w ->> '_category' = 'armor';
  select w into shield from jsonb_array_elements(worn) w
    where w ->> '_slot' = 'off_hand' and w ->> '_category' = 'shield';
  has_shield := shield is not null;
  shield_bonus := case when has_shield and private.knows_shield(sheet.build)
    then private.rest_int(shield -> 'acBonus', 2) else 0 end;

  if armor is not null then
    ac := private.rest_int(armor -> 'base', 10)
      + case when jsonb_typeof(armor -> 'dexCap') = 'number'
          then least(dex_mod, private.rest_int(armor -> 'dexCap', 0)) else dex_mod end
      + case when armor_works then private.rest_int(armor -> 'acBonus', 0) else 0 end
      + shield_bonus;

    select exists (
      select 1 from jsonb_array_elements(feats) f
      where translate(lower(coalesce(f ->> 'name', '')), 'áéíóúüñàèìòù', 'aeiouunaeiou')
          in ('defense', 'defensa', 'fighting style: defense', 'estilo de combate: defensa')
        or (coalesce(f ->> 'ref', '') in (
              'feature.fighter-fighting-style',
              'feature.paladin-fighting-style',
              'feature.ranger-fighting-style',
              'feature.fighter-champion-additional-fighting-style'
            )
            and translate(lower(coalesce(f ->> 'name', '') || ' ' || coalesce(f ->> 'description', '')),
              'áéíóúüñàèìòù', 'aeiouunaeiou') ~ '\y(defense|defensa)\y')
    ) into defense_ok;
    if defense_ok then ac := ac + 1; end if;
  else
    monk_ok := (not has_shield) and (
      exists (
        select 1 from jsonb_array_elements(feats) f
        where f ->> 'ref' = 'feature.monk-unarmored-defense'
          or (class_key = 'monk'
              and translate(lower(coalesce(f ->> 'name', '')), 'áéíóúüñàèìòù', 'aeiouunaeiou')
                in ('defensa sin armadura', 'unarmored defense'))
      )
      or (class_key = 'monk'
          and not (rem ? 'feature:feature.monk-unarmored-defense' or rem ? 'feature.monk-unarmored-defense'))
    );

    barb_ok := exists (
      select 1 from jsonb_array_elements(feats) f
      where f ->> 'ref' = 'feature.barbarian-unarmored-defense'
        or (class_key = 'barbarian'
            and translate(lower(coalesce(f ->> 'name', '')), 'áéíóúüñàèìòù', 'aeiouunaeiou')
              in ('defensa sin armadura', 'unarmored defense'))
    ) or (class_key = 'barbarian'
          and not (rem ? 'feature:feature.barbarian-unarmored-defense' or rem ? 'feature.barbarian-unarmored-defense'));

    draconic_ok := exists (
      select 1 from jsonb_array_elements(feats) f
      where f ->> 'ref' = 'feature.sorcerer-draconic-draconic-resilience'
        or translate(lower(coalesce(f ->> 'name', '')), 'áéíóúüñàèìòù', 'aeiouunaeiou')
          in ('draconic resilience', 'resiliencia draconica')
    ) or (class_key = 'sorcerer'
          and (subclass_key = 'draconic' or subclass_txt like '%drac%')
          and lvl >= 3
          and not (rem ? 'feature:feature.sorcerer-draconic-draconic-resilience'
                   or rem ? 'feature.sorcerer-draconic-draconic-resilience'));
    select max(private.rest_int(w #> '{effects,unarmoredBase}', 0)) into robe from jsonb_array_elements(working) w
      where w -> 'effects' ? 'unarmoredBase';
    base_ac := 10 + dex_mod + shield_bonus;
    ac := greatest(
      base_ac,
      case when robe is not null then robe + dex_mod + shield_bonus else -999 end,
      case when monk_ok then 10 + dex_mod + wis_mod else -999 end,
      case when barb_ok then 10 + dex_mod + con_mod + shield_bonus else -999 end,
      case when draconic_ok then 10 + dex_mod + cha_mod + shield_bonus else -999 end
    );
  end if;

  select coalesce(sum(
      case when w ->> '_slot' = 'body' and w ->> '_category' = 'armor' then 0
        when w ->> '_slot' = 'off_hand' and w ->> '_category' = 'shield' then 0
        else private.rest_int(w -> 'acBonus', 0) end
      + case when coalesce(w #> '{effects,unarmored}' = 'true'::jsonb, false) and (armor is not null or has_shield) then 0
          else private.rest_int(w #> '{effects,acBonus}', 0) end), 0)
    into extra_items from jsonb_array_elements(working) w;
  ac := ac + extra_items;

  select (not has_shield)
    and exists (
      select 1 from public.inventory_items i join public.item_definitions d
        on d.campaign_id = i.campaign_id and d.id = i.definition_id
      where i.campaign_id = target_campaign and i.character_id = target_character
        and i.equipped_slot = 'main_hand' and d.category = 'weapon'
        and coalesce(d.properties -> 'ranged' <> 'true'::jsonb, true)
    )
    and exists (
      select 1 from public.inventory_items i join public.item_definitions d
        on d.campaign_id = i.campaign_id and d.id = i.definition_id
      where i.campaign_id = target_campaign and i.character_id = target_character
        and i.equipped_slot = 'off_hand' and d.category = 'weapon'
        and coalesce(d.properties -> 'ranged' <> 'true'::jsonb, true)
    )
    and exists (
      select 1 from jsonb_array_elements(feats) f
      where translate(lower(coalesce(f ->> 'name', '')), 'áéíóúüñàèìòù', 'aeiouunaeiou')
        in ('dual wielder', 'combatiente con dos armas', 'lucha con dos armas')
    )
    into dual_wield;
  if dual_wield then ac := ac + 1; end if;

  if jsonb_typeof(sheet.build -> 'acBonus') = 'number' then
    ac := ac + private.rest_int(sheet.build -> 'acBonus', 0);
  end if;

  ac := greatest(0, least(99, ac));
  -- Derived value: no revision bump, so open sheet edits do not go stale.
  if ac is distinct from sheet.armor_class then
    update public.character_sheets set armor_class = ac
      where campaign_id = target_campaign and character_id = target_character;
  end if;
end;
$fn$;
revoke all on function private.recompute_worn(uuid, uuid, boolean) from public, anon, authenticated;

create or replace function private.recompute_armor_class(target_campaign uuid, target_character uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.recompute_worn(target_campaign, target_character, true);
end;
$fn$;
revoke all on function private.recompute_armor_class(uuid, uuid) from public, anon, authenticated;

-- A save of the sheet already moved its revision, and its answer says to which.
create or replace function private.sheet_armor_class_follows_equipment() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.recompute_worn(new.campaign_id, new.character_id, false);
  return null;
end;
$fn$;
revoke all on function private.sheet_armor_class_follows_equipment() from public, anon, authenticated;

-- The mark of an emptied or moved row goes to another unit of the same item, or ends with the last one.
create or replace function private.attunement_follows_units() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare heir uuid;
begin
  update public.inventory_items set attunement = null where id = new.id;
  select i.id into heir from public.inventory_items i
    where i.campaign_id = old.campaign_id and i.character_id = old.character_id
      and i.definition_id = old.definition_id and i.quantity > 0 and i.id <> old.id
    order by (i.equipped_slot is not null) desc, i.created_at, i.id limit 1;
  if heir is not null then
    update public.inventory_items set attunement = coalesce(attunement, old.attunement) where id = heir;
  elsif old.attunement = 'attuned' then
    perform private.recompute_worn(old.campaign_id, old.character_id, true);
  end if;
  return null;
end;
$fn$;
revoke all on function private.attunement_follows_units() from public, anon, authenticated;
drop trigger if exists attunement_follows_units on public.inventory_items;
create trigger attunement_follows_units after update of quantity, character_id on public.inventory_items
  for each row when (old.attunement is not null and (new.quantity = 0 or new.character_id <> old.character_id))
  execute function private.attunement_follows_units();

-- An edited item counts at once also where it works without being worn.
create or replace function private.worn_follows_definition() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare people uuid[];
begin
  select array_agg(distinct i.character_id) into people from public.inventory_items i
   where i.campaign_id = new.campaign_id and i.definition_id = new.id and i.quantity > 0
     and i.equipped_slot is null and i.attunement = 'attuned';
  -- An item that stops asking, or begins to, keeps nobody attuned: an old mark would pass the limit of three.
  if new.properties -> 'attunement' is distinct from old.properties -> 'attunement' then
    update public.inventory_items set attunement = null
      where campaign_id = new.campaign_id and definition_id = new.id and attunement is not null;
  end if;
  perform private.recompute_worn(new.campaign_id, p, true) from unnest(people) p;
  return null;
end;
$fn$;
revoke all on function private.worn_follows_definition() from public, anon, authenticated;
drop trigger if exists worn_follows_definition on public.item_definitions;
create trigger worn_follows_definition after update of properties, slot_kind on public.item_definitions
  for each row when (old.properties is distinct from new.properties or old.slot_kind is distinct from new.slot_kind)
  execute function private.worn_follows_definition();

-- 20270214120000, and the unit taken from a stack keeps the name and picture its Player gave it.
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
    insert into public.inventory_items(campaign_id, character_id, definition_id, quantity, equipped_slot, source, notes,
        custom_name, image_path)
      values (stack.campaign_id, stack.character_id, stack.definition_id, 1, target_slot, stack.source, stack.notes,
        stack.custom_name, stack.image_path)
      returning * into equipped;
  end if;
  insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
    before_value, after_value, request_id)
    values (stack.campaign_id, stack.character_id, equipped.id, auth.uid(), 'equip', 0,
      before, private.item_snapshot(equipped), event_request) returning id into event_id;
  return jsonb_build_object('item_id', equipped.id, 'event_id', event_id, 'revision', equipped.revision);
end;
$fn$;
revoke all on function private.equip_stack(uuid, uuid, text, uuid) from public, anon, authenticated;

-- One worn unit back to the satchel, with the units that are like it.
create or replace function private.unequip_stack(target_campaign uuid, target_item uuid, event_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare stack public.inventory_items; merged public.inventory_items; before jsonb; event_id uuid;
begin
  select * into stack from public.inventory_items i
    where i.campaign_id = target_campaign and i.id = target_item for update;
  if stack.id is null or stack.equipped_slot is null then return jsonb_build_object('error', 'Not equipped'); end if;
  before := private.item_snapshot(stack);
  select * into merged from public.inventory_items i
    where i.character_id = stack.character_id and i.definition_id = stack.definition_id and i.source = stack.source
      and i.equipped_slot is null and i.id <> stack.id and i.quantity > 0
      and i.custom_name is not distinct from stack.custom_name and i.image_path is not distinct from stack.image_path
      and i.notes = stack.notes
    order by i.created_at, i.id limit 1 for update;
  if merged.id is null then
    update public.inventory_items set equipped_slot = null, revision = revision + 1
      where id = stack.id returning * into merged;
  else
    update public.inventory_items set quantity = quantity + 1, revision = revision + 1
      where id = merged.id returning * into merged;
    update public.inventory_items set quantity = 0, equipped_slot = null, revision = revision + 1 where id = stack.id;
  end if;
  insert into public.inventory_events(campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
    before_value, after_value, request_id)
    values (stack.campaign_id, stack.character_id, stack.id, auth.uid(), 'unequip', 0,
      before, jsonb_build_object('merged_into', merged.id) || private.item_snapshot(merged), event_request)
    returning id into event_id;
  return jsonb_build_object('item_id', merged.id, 'event_id', event_id, 'revision', merged.revision);
end;
$fn$;
revoke all on function private.unequip_stack(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.unequip_item(target_campaign uuid, target_item uuid, expected_revision bigint, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('unequip', target_campaign, target_item, expected_revision);
  replay jsonb; stack public.inventory_items; result jsonb;
begin
  select * into stack from public.inventory_items where campaign_id = target_campaign and id = target_item;
  replay := private.inventory_begin(target_campaign, stack.character_id, request_id, payload);
  if replay is not null then return replay; end if;
  select * into stack from public.inventory_items where id = target_item for update;
  if stack.revision is distinct from expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  result := private.unequip_stack(target_campaign, target_item, request_id);
  if result ? 'error' then raise exception 'Not equipped' using errcode = '22023'; end if;
  perform private.recompute_armor_class(stack.campaign_id, stack.character_id);
  return private.inventory_finish(request_id, payload, result);
end;
$fn$;
revoke all on function public.unequip_item(uuid, uuid, bigint, uuid) from public, anon;
grant execute on function public.unequip_item(uuid, uuid, bigint, uuid) to authenticated;

-- Wears an item and puts away what was in its place: one step, one answer. A two-handed weapon puts away what
-- the other hand holds, and what goes to the other hand puts away a two-handed weapon.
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
  perform private.recompute_armor_class(target_campaign, stack.character_id);
  return private.inventory_finish(request_id, payload, result || jsonb_build_object('away', away));
end;
$fn$;
revoke all on function public.wear_item(uuid, uuid, bigint, text, uuid) from public, anon;
grant execute on function public.wear_item(uuid, uuid, bigint, text, uuid) to authenticated;

-- How many items a character is attuned to, of those that still ask for it.
create or replace function private.attuned_count(target_campaign uuid, target_character uuid) returns integer
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select count(distinct i.definition_id)::integer from public.inventory_items i
    join public.item_definitions d on d.campaign_id = i.campaign_id and d.id = i.definition_id
   where i.campaign_id = target_campaign and i.character_id = target_character and i.quantity > 0
     and i.attunement = 'attuned' and d.properties -> 'attunement' = 'true'::jsonb);
end;
$fn$;
revoke all on function private.attuned_count(uuid, uuid) from public, anon, authenticated;

-- Marks one row, writes it in the ledger and counts it. The caller holds the campaign lock.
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
  perform private.recompute_worn(stack.campaign_id, stack.character_id, true);
  return jsonb_build_object('item_id', stack.id, 'event_id', event_id, 'revision', stack.revision);
end;
$fn$;
revoke all on function private.attune(uuid, uuid, boolean, uuid) from public, anon, authenticated;

-- step: 'ask' waits for the next rest, 'cancel' stops waiting, 'finish' (DM) needs no rest, 'end' breaks it.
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
      where campaign_id = target_campaign and character_id = stack.character_id and attunement = 'pending' and id <> stack.id;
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
revoke all on function public.set_attunement(uuid, uuid, bigint, text, uuid) from public, anon;
grant execute on function public.set_attunement(uuid, uuid, bigint, text, uuid) to authenticated;

-- What a character knows how to wear or wield, when it is not what its class says. Null goes back to the class.
create or replace function public.set_character_training(target_campaign uuid, target_character uuid,
  training_key text, known boolean) returns bigint
language plpgsql security definer set search_path = '' as $fn$
declare new_revision bigint; same boolean;
begin
  perform 1 from public.campaigns where id = target_campaign for update;
  if not private.can_play_character(target_campaign, target_character) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if training_key is null or training_key not in ('light', 'medium', 'heavy', 'shield', 'simple', 'martial') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  -- A sheet that is not begun knows nothing yet; what is already so changes nothing, so a repeated call is one.
  select case when jsonb_typeof(s.build -> 'baseAbilities') = 'object' then s.revision end,
      s.build #> array['training', training_key] is not distinct from to_jsonb(known)
    into new_revision, same from public.character_sheets s
    where s.campaign_id = target_campaign and s.character_id = target_character for update;
  if new_revision is null then raise exception 'Character unavailable' using errcode = '42501'; end if;
  if same then return new_revision; end if;
  update public.character_sheets s set revision = s.revision + 1, updated_at = now(), build = case
      when known is null then jsonb_set(s.build, '{training}', coalesce(s.build -> 'training', '{}'::jsonb) - training_key)
      else jsonb_set(s.build, '{training}', coalesce(s.build -> 'training', '{}'::jsonb)
        || jsonb_build_object(training_key, known)) end
    where s.campaign_id = target_campaign and s.character_id = target_character returning s.revision into new_revision;
  return new_revision;
end;
$fn$;
revoke all on function public.set_character_training(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.set_character_training(uuid, uuid, text, boolean) to authenticated;

-- 20261203120000 plus the attunement that was waiting for a rest. The outcome keeps only which row it was: what
-- it is called is for its owner and the DM (private.rest_told).
create or replace function private.rest_apply(target_campaign uuid, target_character uuid, rest_kind text,
  spent integer, roll integer)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare e jsonb; w jsonb; waiting record;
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
  return e - 'vitals';
end;
$fn$;
revoke all on function private.rest_apply(uuid, uuid, text, integer, integer) from public, anon, authenticated;

-- What a rest did to somebody, as one member reads it: the item they are attuned to now by its name alone, and
-- only for the Player it belongs to and the DM.
create or replace function private.rest_told(target_campaign uuid, effect jsonb, whole boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare called text; in_en text; in_es text;
begin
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
revoke all on function private.rest_told(uuid, jsonb, boolean) from public, anon, authenticated;

-- A member reads the row of a rest to know that it moved. What it did to each character comes from get_rest_state,
-- which leaves out who does not share.
revoke select on public.rest_requests from authenticated;
grant select (id, campaign_id, kind, status, requested_by, requester_character, created_at, expires_at, resolved_at,
  resolved_by, revision) on public.rest_requests to authenticated;
$ddl$;
begin
  if to_regprocedure('private.equip_stack(uuid,uuid,text,uuid)') is null
      or to_regprocedure('private.slot_allows(text,text)') is null then
    raise exception 'Apply 20270214120000_starting_kits.sql first'; end if;
  if to_regclass('pre.inventory_items') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.equip_stack(uuid,uuid,text,uuid)') is null
        or to_regprocedure('pre_private.slot_allows(text,text)') is null
        or to_regprocedure('pre_private.rest_apply(uuid,uuid,text,integer,integer)') is null then
      raise exception 'Incomplete PRE prerequisites for the rules of what is worn';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- The place for bracers in the function that reads a draft, whatever else it has learnt since.
do $patches$
declare helper text; fn regprocedure; def text; anchor constant text := '''body'', ''hands''';
begin
  foreach helper in array array['private', 'pre_private'] loop
    fn := to_regprocedure(helper || '.item_draft(jsonb)');
    if fn is null then
      if helper = 'private' then raise exception 'private.item_draft missing'; end if;
      continue;
    end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '''wrists''') > 0 then continue; end if;
    if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
      raise exception '%.item_draft changed: one anchor expected', helper; end if;
    execute replace(def, anchor, '''body'', ''wrists'', ''hands''');
  end loop;
end;
$patches$;

-- Lines of functions that exist: the Constitution that heals with hit dice is the one the sheet shows; the closed
-- rest is read through rest_told; units that join others when two items are made one take their attunement with
-- them; and no loop over a satchel misses a unit to which an attunement passed.
do $lines$
declare env text; helper text; one record; fn regprocedure; def text; old_text text;
begin
  foreach env in array array['public', 'pre'] loop
    helper := case env when 'public' then 'private' else 'pre_private' end;
    if env = 'pre' and to_regclass('pre.inventory_items') is null then continue; end if;
    for one in select * from (values
      (helper || '.rest_effect(uuid,uuid,text,integer,integer)',
       $old$con := floor((least(30, private.rest_int(b -> 'baseAbilities' -> 'con', 10)
    + private.rest_int(b -> 'bonuses' -> 'con', 0)) - 10) / 2.0)::integer;$old$,
       $new$con := floor((private.worn_score(target_campaign, target_character, 'con') - 10) / 2.0)::integer;$new$),
      (helper || '.rest_state(uuid,uuid)',
       $old$or coalesce((o ->> 'shares')::boolean, false) then o -> 'effect' end)$old$,
       $new$or coalesce((o ->> 'shares')::boolean, false) then private.rest_told(req.campaign_id, o -> 'effect',
            dm or coalesce((o ->> 'user_id') = viewer::text, false)) end)$new$),
      (env || '.merge_item_definitions(uuid,uuid,uuid,bigint,bigint,uuid)',
       $old$update public.inventory_items set quantity = quantity + units, revision = revision + 1$old$,
       $new$update public.inventory_items set quantity = quantity + units, attunement = case
            when dst.properties -> 'attunement' is distinct from 'true'::jsonb then null
            when 'attuned' in (attunement, stack.attunement) then 'attuned' else coalesce(attunement, stack.attunement) end,
            revision = revision + 1$new$),
      -- Emptying a row passes its mark to another one, and a loop that locks as it goes skips, without a word, a
      -- row that changed after it began. The three hold the lock of the campaign, which is the one that counts.
      (env || '.merge_item_definitions(uuid,uuid,uuid,bigint,bigint,uuid)',
       'order by character_id, (equipped_slot is not null), created_at, id for update loop',
       'order by character_id, (equipped_slot is not null), created_at, id loop'),
      (env || '.stash_all_of(uuid,uuid,uuid)', 'order by i.id for update loop', 'order by i.id loop'),
      (helper || '.shop_take_units(uuid,uuid,uuid,integer,boolean,text)',
       'order by (equipped_slot is not null), created_at, id for update loop',
       'order by (equipped_slot is not null), created_at, id loop')) v(signature, was, becomes) loop
      fn := to_regprocedure(one.signature);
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

-- Nobody is attuned yet and no item has effects: only a shield in hands that do not know it changes a number.
do $recompute$
begin
  perform private.recompute_worn(s.campaign_id, s.character_id, true) from public.character_sheets s
    where s.build -> 'baseAbilities' is not null;
  if to_regprocedure('pre_private.recompute_worn(uuid,uuid,boolean)') is not null then
    execute 'select count(*) from (select pre_private.recompute_worn(s.campaign_id, s.character_id, true)
      from pre.character_sheets s where s.build -> ''baseAbilities'' is not null) x';
  end if;
end;
$recompute$;
