-- RYT-225: the Oracle reads the full sheets of the active party (owner answer P11 A, 3 December
-- 2026: "creo que no pasa nada si se comparten datos").
--
-- What.
--   - public.get_party_sheets(target_campaign): for every active, assigned, not archived character
--     of the campaign, its name, sheet status, level, maximum hit points, armour class, the build
--     without its private parts, the play state (hit points, temporary hit points, conditions,
--     concentration, spell slots used, heroic inspiration, exhaustion) and the inventory (item
--     name, quantity, equipped slot; at most 200 stacks). The build leaves out `notes`, every
--     spell's `notes`, `removed`, `layout` and `origin`. Unassigned characters (the DM's free
--     characters) are not part of the party and are not returned.
--   - It is read by the Oracle's party_sheets tool. The browser does not call it.
--
-- Actor matrix.
--   anon: no execution.
--   outsider, inactive or former member, DM of another campaign: Forbidden (42501).
--   active Player or active DM of the campaign (and a super admin with open admin access, as
--     private.is_campaign_member allows): every party sheet as described above.
--
-- Data. No tables, sequences or types; read only. Sheets of other Players were readable only by
-- the DM (sheets_read); this function widens what an active member reads to the party sheets
-- without the private fields, as the owner decided.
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
              'equipped', i.equipped_slot) order by i.equipped_slot nulls last, d.name, i.id)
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
