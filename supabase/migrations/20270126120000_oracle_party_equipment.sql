-- Owner, 15 December 2026: the Oracle also reads the equipment and tools of the active party.
--
-- What.
--   - public.get_party_sheets(target_campaign) is recreated with the same signature, access and
--     party (20270112130000). Every inventory stack now carries, besides the item name, quantity
--     and equipped slot, what the item is: category (weapon, armor, shield, gear, consumable,
--     ammo, tool, treasure, quest), rarity, weight in lb, the game properties (damage dice and
--     type, armour base and Dexterity cap, bonuses, range, mastery...), the description (first
--     2000 characters) and the English/Spanish translations of name and description (same cut).
--   - The stack's own notes stay out, as before. Item definitions have no DM-only field; a
--     Player who reads a teammate's sheet now reads what the teammate's items are, which the
--     owner decided (P11 A, 3 December 2026, and 15 December 2026).
--
-- Actor matrix (unchanged).
--   anon: no execution.
--   outsider, inactive or former member, DM of another campaign: Forbidden (42501).
--   active Player or active DM of the campaign: every party sheet.
--
-- Data. No tables, sequences or types; read only. At most 200 stacks per character, as before.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create or replace function public.get_party_sheets(target_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'status', s.status,
        'level', s.level,
        'max_hp', s.max_hp,
        'armor_class', s.armor_class,
        'build', (coalesce(s.build, '{}'::jsonb) - 'notes' - 'removed' - 'layout' - 'origin')
          || jsonb_build_object('spells', coalesce((
            select jsonb_agg(spell - 'notes' order by n)
              from jsonb_array_elements(
                case when jsonb_typeof(s.build->'spells') = 'array' then s.build->'spells'
                  else '[]'::jsonb end) with ordinality x(spell, n)), '[]'::jsonb)),
        'vitals', case when v.character_id is null then null else jsonb_build_object(
          'current_hp', v.current_hp, 'temp_hp', v.temp_hp, 'conditions', to_jsonb(v.conditions),
          'concentration', v.concentration, 'slots_used', to_jsonb(v.slots_used),
          'heroic_inspiration', v.heroic_inspiration, 'exhaustion', r.exhaustion) end,
        'inventory', coalesce((
          select jsonb_agg(jsonb_build_object('item', d.name, 'quantity', i.quantity,
              'equipped', i.equipped_slot, 'category', d.category, 'rarity', d.rarity,
              'weight_lb', d.weight_lb, 'properties', d.properties,
              'description', left(d.description, 2000),
              'translations', case when jsonb_typeof(d.translations) = 'object' then (
                select jsonb_object_agg(t.lang, jsonb_build_object('name', left(t.body->>'name', 100),
                    'description', left(t.body->>'description', 2000)))
                  from jsonb_each(d.translations) t(lang, body)
                 where t.lang in ('en', 'es') and jsonb_typeof(t.body) = 'object') end)
            order by i.equipped_slot nulls last, d.name, i.id)
            from (select * from public.inventory_items i0
                   where i0.campaign_id = c.campaign_id and i0.character_id = c.id
                     and i0.quantity > 0
                   order by i0.equipped_slot nulls last, i0.id limit 200) i
            join public.item_definitions d on d.campaign_id = i.campaign_id and d.id = i.definition_id),
          '[]'::jsonb))
      order by c.created_at, c.id)
    from public.characters c
    left join public.character_sheets s on s.campaign_id = c.campaign_id and s.character_id = c.id
    left join public.character_vitals v on v.campaign_id = c.campaign_id and v.character_id = c.id
    left join public.character_resources r on r.campaign_id = c.campaign_id and r.character_id = c.id
    where c.campaign_id = target_campaign and c.is_active and c.user_id is not null
      and c.archived_at is null), '[]'::jsonb);
end;
$fn$;
revoke all on function public.get_party_sheets(uuid) from public, anon;
grant execute on function public.get_party_sheets(uuid) to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.is_campaign_member(uuid)') is null
        or to_regclass('pre.characters') is null
        or to_regclass('pre.character_sheets') is null
        or to_regclass('pre.character_vitals') is null
        or to_regclass('pre.character_resources') is null
        or to_regclass('pre.inventory_items') is null
        or to_regclass('pre.item_definitions') is null then
      raise exception 'Incomplete PRE party sheet prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
