-- Chronicles threads map: two carry rules of map arrangements (20270124120000).
--
-- What. 1) Tie-break. The zone a point stands in is the smallest holding it; zones of equal area
-- (new zones are all 520 x 360) now go to the lower id instead of the older zone. The map cannot
-- see when a zone was made, so it broke ties by id while the server broke them by age, and a
-- zone drag could move different elements on screen and in the database. 2) Plot cards follow
-- their people. "Reordenar" places plot cards between their people but clear of every zone, so a
-- dragged zone no longer took its plot cards along. A plot card not named in the payload still
-- follows the zone its anchor (x + 118, y + 40) stands in; when it stands in none, it follows the
-- zone where most of its people stand (each person by their anchor, x + 66, y + mark/2, in the
-- smallest zone holding it, as the map was before the call). Ties go to the smaller zone, then
-- the lower id; no person in a zone, no carry. The card moves as its people do: by the zone's
-- move ('shift') or by the same mapping from the old rectangle into the new one ('scale').
--
-- Visibility. The card's own anchor goes by the zones the caller would carry by, as for every
-- other carry (a Player's visible element by the zones they see). The count of people goes by the
-- card, whoever arranges: a card Players can see counts only the people they can see
-- (private.chronicle_person_visible with dm false) and the zones they can see (not DM-only), so a
-- visible card lands in the same place whether a Player or the DM drags, and where it lands never
-- tells a Player about a hidden person or zone. A DM-only card counts every person and every
-- zone, so it stays with its hidden zone.
--
-- Changes. New private helpers chronicle_zone_at (the zone a point stands in), chronicle_zone_delta
-- (how far a zone's carry moves a point) and chronicle_plot_carry_delta (the plot rule above).
-- private.chronicle_carry_delta is recreated on top of them with the same signature, and
-- public.arrange_chronicle_map is recreated with the same signature, grants and behaviour except
-- that its plot loop calls chronicle_plot_carry_delta. undo_chronicle_arrangement is unchanged:
-- it replays the recorded positions.
--
-- Actor matrix unchanged (see 20270124120000): anon has no execute; outsiders, inactive members
-- and another campaign's DM are Forbidden; a Player names only what they can see; the DM names
-- everything. The new helpers are revoked from public, anon and authenticated.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Only function bodies change; no data is written. To go back, re-run the
-- chronicle_carry_delta and arrange_chronicle_map definitions of 20270124120000 (in production and,
-- remapped, in PRE) and drop the three new helpers.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** The zone a point stands in as the map is now: the smallest holding it, equal areas going to
    the lower id. uuid order is byte order, which for the canonical lowercase hex text the map
    receives is the same as comparing the ids as strings, as the map's zoneAt does. visible_only
    leaves DM-only zones out. Null when no zone holds the point. */
create or replace function private.chronicle_zone_at(target_campaign uuid, ax double precision,
  ay double precision, visible_only boolean) returns uuid
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select z.id from public.chronicle_zones z
   where z.campaign_id = target_campaign and not (visible_only and z.dm_only)
     and ax >= z.x::double precision and ax <= z.x::double precision + z.width::double precision
     and ay >= z.y::double precision and ay <= z.y::double precision + z.height::double precision
   order by z.width::double precision * z.height::double precision, z.id
   limit 1);
end;
$fn$;

/** How far a point moves with a zone: the zone's move when carry holds it as 'shift', the mapping
    from its old rectangle into the new one when 'scale', nothing when the zone is null or not
    carried. carry maps a zone id to {carry, ox, oy, ow, oh, nx, ny, nw, nh}. */
create or replace function private.chronicle_zone_delta(home uuid, ax double precision,
  ay double precision, carry jsonb) returns double precision[]
language plpgsql immutable set search_path = '' as $fn$
declare rule jsonb; ox double precision; oy double precision;
begin
  if home is null then return array[0, 0]::double precision[]; end if;
  rule := carry->(home::text);
  if rule is null then return array[0, 0]::double precision[]; end if;
  ox := (rule->>'ox')::double precision;
  oy := (rule->>'oy')::double precision;
  if rule->>'carry' = 'shift' then
    return array[(rule->>'nx')::double precision - ox, (rule->>'ny')::double precision - oy];
  end if;
  return array[
    (rule->>'nx')::double precision + (ax - ox) * (rule->>'nw')::double precision
      / (rule->>'ow')::double precision - ax,
    (rule->>'ny')::double precision + (ay - oy) * (rule->>'nh')::double precision
      / (rule->>'oh')::double precision - ay];
end;
$fn$;

/** How far a point moves with the zone it stands in (chronicle_zone_at), when the arrangement
    carries that zone. Reads zones as they are before the arrangement writes any. visible_only
    leaves DM-only zones out: a Player's arrangement places what they can see by the zones they
    can see, so which visible elements follow a zone never tells them where a hidden zone lies. */
create or replace function private.chronicle_carry_delta(target_campaign uuid, ax double precision,
  ay double precision, carry jsonb, visible_only boolean) returns double precision[]
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if carry = '{}'::jsonb then return array[0, 0]::double precision[]; end if;
  return private.chronicle_zone_delta(private.chronicle_zone_at(target_campaign, ax, ay, visible_only),
    ax, ay, carry);
end;
$fn$;

/** How far a plot card moves when the arrangement does not name it: with the zone its anchor
    (ax, ay) stands in, else with the zone where most of its people stand (by their anchors, as
    the map is before the call; ties to the smaller zone, then the lower id). The anchor goes by
    the zones the caller carries by (DM-only ones left out of a Player's visible card). The count
    goes by the card, not the caller: a card Players can see counts only people and zones they can
    see, even in the DM's arrangement, so its place never reveals a hidden person or zone; a
    DM-only card counts all of them, so it stays with its hidden zone. */
create or replace function private.chronicle_plot_carry_delta(target_campaign uuid, plot uuid,
  ax double precision, ay double precision, carry jsonb, dm boolean) returns double precision[]
language plpgsql stable security definer set search_path = '' as $fn$
declare card_visible boolean; home uuid;
begin
  if carry = '{}'::jsonb then return array[0, 0]::double precision[]; end if;
  select not p.dm_only into card_visible
    from public.chronicle_plots p where p.id = plot and p.campaign_id = target_campaign;
  if not found then return array[0, 0]::double precision[]; end if;
  home := private.chronicle_zone_at(target_campaign, ax, ay, not dm and card_visible);
  if home is null then
    select h.zone into home
      from (select private.chronicle_zone_at(target_campaign, pos.x::double precision + 66,
                pos.y::double precision
                  + (case when c.size <= 1 then 44 when c.size >= 3 then 76 else 58 end)::double precision / 2,
                card_visible) as zone
              from (select distinct unnest(p.people) as person_id from public.chronicle_plots p
                     where p.id = plot and p.campaign_id = target_campaign) named
              join public.chronicle_positions pos
                on pos.person_id = named.person_id and pos.campaign_id = target_campaign
              join public.chronicle_people c
                on c.id = named.person_id and c.campaign_id = target_campaign
             where not card_visible
                or private.chronicle_person_visible(target_campaign, named.person_id, false)) h
      join public.chronicle_zones z on z.id = h.zone and z.campaign_id = target_campaign
     group by h.zone, z.width, z.height
     order by count(*) desc, z.width::double precision * z.height::double precision, h.zone
     limit 1;
  end if;
  return private.chronicle_zone_delta(home, ax, ay, carry);
end;
$fn$;

/** Moves people, zones, plot cards and notes at once, all or nothing, carrying what stands inside
    a zone moved with carry 'shift' or 'scale' (hidden elements included), as one undoable step.
    A plot card standing in no zone follows the zone of most of its people. */
create or replace function public.arrange_chronicle_map(target_campaign uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  wanted jsonb := '{}'::jsonb;
  carry jsonb := '{}'::jsonb;
  section text; kind text; part jsonb; want jsonb; total integer := 0; listed integer; distinct_ids integer;
  element uuid; expected bigint; current_revision bigint;
  zone_row public.chronicle_zones; plot_row public.chronicle_plots; note_row public.chronicle_stickies;
  moved record; target real[]; delta double precision[]; new_x real; new_y real; revision_after bigint;
  changes jsonb[] := '{}';
  visible_change boolean := false;
begin
  if jsonb_typeof(payload) is distinct from 'object' or exists (select 1 from jsonb_object_keys(payload) k
      where k not in ('people', 'zones', 'plots', 'stickies')) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  foreach section in array array['people', 'zones', 'plots', 'stickies'] loop
    part := coalesce(payload->section, '[]'::jsonb);
    if jsonb_typeof(part) <> 'array' then raise exception 'Invalid request' using errcode = '22023'; end if;
    total := total + jsonb_array_length(part);
  end loop;
  if total not between 1 and 2000 then raise exception 'Invalid request' using errcode = '22023'; end if;
  foreach section in array array['people', 'zones', 'plots', 'stickies'] loop
    kind := case section when 'people' then 'person' when 'zones' then 'zone' when 'plots' then 'plot'
      else 'sticky' end;
    select coalesce(jsonb_object_agg(n->>'id', n), '{}'::jsonb), count(*), count(distinct n->>'id')
      into want, listed, distinct_ids
      from (select private.chronicle_arrange_item(e, kind) as n
        from jsonb_array_elements(coalesce(payload->section, '[]'::jsonb)) e) items;
    if listed <> distinct_ids then raise exception 'Invalid request' using errcode = '22023'; end if;
    wanted := wanted || jsonb_build_object(kind, want);
  end loop;

  perform 1 from public.campaigns c where c.id = target_campaign for update;

  -- Every named element: visible to the caller and at the revision they saw.
  for want in select w.value from jsonb_each(wanted->'person') w order by w.key loop
    element := (want->>'id')::uuid;
    expected := (want->>'revision')::bigint;
    if not private.chronicle_person_visible(target_campaign, element, dm) then
      raise exception 'Unavailable' using errcode = 'P0002'; end if;
    select p.revision into current_revision from public.chronicle_positions p
      where p.person_id = element for update;
    if (found and current_revision is distinct from expected) or (not found and expected is not null) then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
  end loop;
  for want in select w.value from jsonb_each(wanted->'zone') w order by w.key loop
    element := (want->>'id')::uuid;
    select * into zone_row from public.chronicle_zones z
      where z.id = element and z.campaign_id = target_campaign for update;
    if not found or (zone_row.dm_only and not dm) then
      raise exception 'Unavailable' using errcode = 'P0002'; end if;
    if zone_row.revision <> (want->>'revision')::bigint then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if want->>'carry' <> 'none' then
      carry := carry || jsonb_build_object(element::text, jsonb_build_object('carry', want->>'carry',
        'ox', zone_row.x, 'oy', zone_row.y, 'ow', zone_row.width, 'oh', zone_row.height,
        'nx', want->'x', 'ny', want->'y', 'nw', want->'width', 'nh', want->'height'));
    end if;
  end loop;
  for want in select w.value from jsonb_each(wanted->'plot') w order by w.key loop
    element := (want->>'id')::uuid;
    select * into plot_row from public.chronicle_plots p
      where p.id = element and p.campaign_id = target_campaign for update;
    if not found or (plot_row.dm_only and not dm) then
      raise exception 'Unavailable' using errcode = 'P0002'; end if;
    if plot_row.revision <> (want->>'revision')::bigint then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
  end loop;
  for want in select w.value from jsonb_each(wanted->'sticky') w order by w.key loop
    element := (want->>'id')::uuid;
    select * into note_row from public.chronicle_stickies s
      where s.id = element and s.campaign_id = target_campaign for update;
    if not found or (not dm and private.chronicle_sticky_secret(element)) then
      raise exception 'Unavailable' using errcode = 'P0002'; end if;
    if note_row.revision <> (want->>'revision')::bigint then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
  end loop;

  -- Notes first: a note on a person follows where that person goes, read before people move.
  for moved in select s.id, s.x, s.y, s.person_id from public.chronicle_stickies s
      where s.campaign_id = target_campaign order by s.id for update loop
    want := wanted->'sticky'->(moved.id::text);
    target := null;
    if want is not null then
      new_x := (want->>'x')::real; new_y := (want->>'y')::real;
    else
      if moved.person_id is not null then
        target := private.chronicle_arranged_person(target_campaign, moved.person_id, wanted->'person',
          carry, dm);
      end if;
      if target is not null then
        new_x := private.chronicle_shifted(moved.x, target[1]::double precision - target[3]);
        new_y := private.chronicle_shifted(moved.y, target[2]::double precision - target[4]);
      else
        delta := private.chronicle_carry_delta(target_campaign, moved.x::double precision + 80,
          moved.y::double precision + 40, carry, not dm and not private.chronicle_sticky_secret(moved.id));
        new_x := private.chronicle_shifted(moved.x, delta[1]);
        new_y := private.chronicle_shifted(moved.y, delta[2]);
      end if;
    end if;
    continue when new_x = moved.x and new_y = moved.y;
    revision_after := private.chronicle_arrange_write(target_campaign, 'sticky', moved.id,
      jsonb_build_object('x', new_x, 'y', new_y));
    changes := changes || jsonb_build_object('kind', 'sticky', 'id', moved.id,
      'before', jsonb_build_object('x', moved.x, 'y', moved.y),
      'after', jsonb_build_object('x', new_x, 'y', new_y), 'revision', revision_after);
    visible_change := visible_change or private.chronicle_arranged_visible(target_campaign, 'sticky', moved.id);
  end loop;

  -- Plot cards before people: the people's zones are read from where they stand before the call.
  for moved in select p.id, p.x, p.y from public.chronicle_plots p
      where p.campaign_id = target_campaign order by p.id for update loop
    want := wanted->'plot'->(moved.id::text);
    if want is not null then
      new_x := (want->>'x')::real; new_y := (want->>'y')::real;
    else
      delta := private.chronicle_plot_carry_delta(target_campaign, moved.id,
        moved.x::double precision + 118, moved.y::double precision + 40, carry, dm);
      new_x := private.chronicle_shifted(moved.x, delta[1]);
      new_y := private.chronicle_shifted(moved.y, delta[2]);
    end if;
    continue when new_x = moved.x and new_y = moved.y;
    revision_after := private.chronicle_arrange_write(target_campaign, 'plot', moved.id,
      jsonb_build_object('x', new_x, 'y', new_y));
    changes := changes || jsonb_build_object('kind', 'plot', 'id', moved.id,
      'before', jsonb_build_object('x', moved.x, 'y', moved.y),
      'after', jsonb_build_object('x', new_x, 'y', new_y), 'revision', revision_after);
    visible_change := visible_change or private.chronicle_arranged_visible(target_campaign, 'plot', moved.id);
  end loop;

  for moved in select p.person_id as id, p.x, p.y from public.chronicle_positions p
      where p.campaign_id = target_campaign order by p.person_id for update loop
    target := private.chronicle_arranged_person(target_campaign, moved.id, wanted->'person', carry, dm);
    continue when target[1] = moved.x and target[2] = moved.y;
    revision_after := private.chronicle_arrange_write(target_campaign, 'person', moved.id,
      jsonb_build_object('x', target[1], 'y', target[2]));
    changes := changes || jsonb_build_object('kind', 'person', 'id', moved.id,
      'before', jsonb_build_object('x', moved.x, 'y', moved.y),
      'after', jsonb_build_object('x', target[1], 'y', target[2]), 'revision', revision_after);
    visible_change := visible_change or private.chronicle_arranged_visible(target_campaign, 'person', moved.id);
  end loop;
  -- People placed for the first time (their revision was null and they had no place).
  for want in select w.value from jsonb_each(wanted->'person') w
      where w.value->'revision' = 'null'::jsonb order by w.key loop
    element := (want->>'id')::uuid;
    revision_after := private.chronicle_arrange_write(target_campaign, 'person', element,
      jsonb_build_object('x', want->'x', 'y', want->'y'));
    changes := changes || jsonb_build_object('kind', 'person', 'id', element, 'before', null,
      'after', jsonb_build_object('x', want->'x', 'y', want->'y'), 'revision', revision_after);
    visible_change := visible_change or private.chronicle_arranged_visible(target_campaign, 'person', element);
  end loop;

  -- Zones last: every carry above read their rectangles from before the call.
  for want in select w.value from jsonb_each(wanted->'zone') w order by w.key loop
    element := (want->>'id')::uuid;
    select * into zone_row from public.chronicle_zones z where z.id = element;
    continue when zone_row.x = (want->>'x')::real and zone_row.y = (want->>'y')::real
      and zone_row.width = (want->>'width')::real and zone_row.height = (want->>'height')::real;
    revision_after := private.chronicle_arrange_write(target_campaign, 'zone', element, want);
    changes := changes || jsonb_build_object('kind', 'zone', 'id', element,
      'before', jsonb_build_object('x', zone_row.x, 'y', zone_row.y, 'width', zone_row.width,
        'height', zone_row.height),
      'after', jsonb_build_object('x', want->'x', 'y', want->'y', 'width', want->'width',
        'height', want->'height'),
      'revision', revision_after);
    visible_change := visible_change or not zone_row.dm_only;
  end loop;

  return private.chronicle_arrangement_finish(target_campaign, to_jsonb(changes), dm, visible_change);
end;
$fn$;

revoke all on function private.chronicle_zone_at(uuid, double precision, double precision, boolean),
  private.chronicle_zone_delta(uuid, double precision, double precision, jsonb),
  private.chronicle_carry_delta(uuid, double precision, double precision, jsonb, boolean),
  private.chronicle_plot_carry_delta(uuid, uuid, double precision, double precision, jsonb, boolean)
  from public, anon, authenticated;
revoke all on function public.arrange_chronicle_map(uuid, jsonb) from public, anon;
grant execute on function public.arrange_chronicle_map(uuid, jsonb) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre.arrange_chronicle_map(uuid,jsonb)') is null
        or to_regprocedure('pre_private.chronicle_carry_delta(uuid,double precision,double precision,jsonb,boolean)') is null
        or to_regprocedure('pre_private.chronicle_arrangement_finish(uuid,jsonb,boolean,boolean)') is null
        or to_regprocedure('pre_private.chronicle_person_visible(uuid,uuid,boolean)') is null then
      raise exception 'Incomplete PRE arrangement prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
