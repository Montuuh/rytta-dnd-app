-- RYT-225, RYT-234 (ADR 067): a Player reads only the basics of a teammate's sheet.
--
-- Owner, 17 December 2026, after a Player's AI app read a teammate's inventory through the MCP
-- server: "el oráculo tiene que tener el inventario del jugador que lo llama, pero no el del
-- resto. Igual que la información de la ficha, toda la info de la ficha la tiene el jugador que
-- lo llama, pero tiene info básica del resto de fichas de la campaña, las stats, el nivel, la
-- vida, la AC y poco más". This replaces P11 A of 3 December 2026 (every full sheet).
--
-- What. public.get_party_sheets(target_campaign), same signature and access:
--   - The campaign DM (or admin access, as private.is_campaign_dm) and the owner of a character
--     read its full sheet, as before: build without notes/removed/layout/origin, spells without
--     notes, vitals and inventory (item kind, properties, description; never price or notes).
--   - Any other member reads a teammate's basic sheet, marked `basic: true`: name, status, level,
--     class, subclass and species (text fields only), the six ability scores (base and bonuses,
--     numbers only), maximum hit points and armor class (the owner asked for "la vida, la AC").
--     Current hit points, temporary hit points, conditions and concentration only when its
--     player shares them live (characters.shares_live), exactly as get_party_overview shows them
--     in the app. No inventory, spells, features, saves, skills, resources, appearance or prose.
--   The Oracle (ai and ai-pre functions) and the MCP server's party_sheets read this function, so
--   both follow it.
--
-- Actor matrix. anon: no execution. Outsider, former member, DM of another campaign: Forbidden.
-- Player: own characters in full, teammates basic. DM of the campaign (or admin access): full.
--
-- Data. No tables; read only. At most 200 stacks per character, as before.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create or replace function public.get_party_sheets(target_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); dm boolean;
begin
  if viewer is null or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  dm := private.is_campaign_dm(target_campaign);
  return coalesce((
    select jsonb_agg(case when dm or c.user_id = viewer then jsonb_build_object(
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
      else jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'basic', true,
        'status', s.status,
        'level', s.level,
        'max_hp', s.max_hp,
        'armor_class', s.armor_class,
        'build', (select coalesce(jsonb_object_agg(f.key, f.value), '{}'::jsonb)
            from (select k as key, s.build->k as value
                    from unnest(array['classKey', 'classLabel', 'subclass', 'speciesKey',
                      'speciesLabel']) k
                   where jsonb_typeof(s.build->k) = 'string'
                  union all
                  select g, (select jsonb_object_agg(a, s.build->g->a)
                               from unnest(array['str', 'dex', 'con', 'int', 'wis', 'cha']) a
                              where jsonb_typeof(s.build->g->a) = 'number')
                    from unnest(array['baseAbilities', 'bonuses']) g
                   where jsonb_typeof(s.build->g) = 'object') f
           where f.value is not null),
        'vitals', case when v.character_id is null or not c.shares_live then null
          else jsonb_build_object('current_hp', v.current_hp, 'temp_hp', v.temp_hp,
            'conditions', to_jsonb(v.conditions), 'concentration', v.concentration) end)
      end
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
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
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
