-- Chronicles threads map: map arrangements (owner's choices of 8 December 2026, O3 A, O4 B and O5 A).
--
-- What. public.arrange_chronicle_map moves people, zones, plot cards and notes in one transaction:
-- "Reordenar" places the whole map at once and dragging a zone carries what stands inside it. Each
-- call is recorded in private.chronicle_arrangements, so public.undo_chronicle_arrangement reverts
-- it as one step; the undo is recorded too, so undoing the undo redoes it.
--
-- Payload. An object with optional arrays people [{person_id, x, y, revision}], zones [{id, x, y,
-- width, height, revision, carry}], plots and stickies [{id, x, y, revision}]; 1 to 2000 items in
-- all, no other keys, no id twice. A person's revision is null when they have no place yet; every
-- other revision is required. carry is 'shift', 'scale' or 'none'.
--
-- Carry. An element not named in the payload moves with the smallest zone its anchor stood in
-- before the call, when that zone is in the payload with carry 'shift' (by the zone's move) or
-- 'scale' (mapped from the old rectangle into the new one). Anchors: a person (x + 66, y + mark/2)
-- with mark 44, 58 or 76 for size 1, 2 or 3; a plot card (x + 118, y + 40); a note (x + 80, y + 40).
-- A note on a person who stood on the map follows that person instead. Zones themselves are only
-- moved when named. Elements hidden from the caller are carried too and never returned to them.
-- In a Player's arrangement what they can see goes with the smallest zone they can see (DM-only
-- zones are left out), so which elements follow never reveals a hidden zone; hidden elements go
-- with the smallest of all zones, so they stay with their hidden zone.
--
-- Actor matrix (the RYT-213 gate: the DM, or an active member while the DM has the module on).
--   anon: no execute. Outsider, inactive member, another campaign's DM: Forbidden.
--   Player: names only people, zones, plot cards and notes they can see (Unavailable otherwise,
--     also for a DM-only zone); carries hidden ones inside a moved zone without seeing them; undoes
--     only their own arrangements (Unavailable otherwise).
--   DM (also through admin access): everything, and undoes anyone's arrangement.
-- A stale revision on any named element refuses the whole call (Stale revision); an undo is refused
-- whole when any element it touched changed since; an element deleted since is skipped, and so
-- is, in a Player's undo, a hidden element changed since (refusing would reveal it). A call that
-- moves nothing records nothing and returns arrangement null.
--
-- Writes bump revision, updated_by and updated_at on every row that moves, and send one signal
-- unless only DM-only things moved. Positions keep no history and neither does this: the layout's
-- history is the arrangement record. A campaign keeps its newest 30 arrangements.
--
-- Data. private.chronicle_arrangements (RLS on, no client grants). Its author references
-- auth.users with on delete set null; delete_my_account clears it in production and in PRE.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing existing is changed except delete_my_account (one more statement). To undo:
-- drop the two public functions, the private helpers and private.chronicle_arrangements.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table if not exists private.chronicle_arrangements (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  author uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  changes jsonb not null check (jsonb_typeof(changes) = 'array')
);
create index if not exists chronicle_arrangements_campaign
  on private.chronicle_arrangements (campaign_id, created_at);
create index if not exists chronicle_arrangements_author on private.chronicle_arrangements (author);
alter table private.chronicle_arrangements enable row level security;
revoke all on private.chronicle_arrangements from public, anon, authenticated;

/** One item of an arrangement, checked and normalised to {id, x, y, revision} plus a zone's width,
    height and carry. */
create or replace function private.chronicle_arrange_item(item jsonb, kind text) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
declare allowed text[]; rev jsonb;
begin
  allowed := case kind
    when 'person' then array['person_id', 'x', 'y', 'revision']
    when 'zone' then array['id', 'x', 'y', 'width', 'height', 'revision', 'carry']
    else array['id', 'x', 'y', 'revision'] end;
  if jsonb_typeof(item) is distinct from 'object' or not item ? 'revision'
      or exists (select 1 from jsonb_object_keys(item) k where not k = any(allowed)) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  rev := item->'revision';
  if jsonb_typeof(rev) = 'null' then
    if kind <> 'person' then raise exception 'Invalid request' using errcode = '22023'; end if;
  elsif jsonb_typeof(rev) <> 'number' or (rev #>> '{}') !~ '^[0-9]{1,15}$' then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  if kind = 'zone' and (jsonb_typeof(item->'carry') is distinct from 'string'
      or item->>'carry' not in ('shift', 'scale', 'none')) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  return jsonb_build_object(
      'id', private.chronicle_uuid(item->(case when kind = 'person' then 'person_id' else 'id' end)),
      'x', private.chronicle_coordinate(item->'x', -100000, 100000),
      'y', private.chronicle_coordinate(item->'y', -100000, 100000),
      'revision', rev)
    || case when kind = 'zone' then jsonb_build_object(
      'width', private.chronicle_coordinate(item->'width', 80, 20000),
      'height', private.chronicle_coordinate(item->'height', 80, 20000),
      'carry', item->>'carry') else '{}'::jsonb end;
end;
$fn$;

/** A coordinate moved by an offset, rounded to a tenth and kept on the map. */
create or replace function private.chronicle_shifted(value real, offset_by double precision) returns real
language plpgsql immutable set search_path = '' as $fn$
begin
  if offset_by = 0 then return value; end if;
  return greatest(-100000, least(100000, round((value::double precision + offset_by)::numeric, 1)))::real;
end;
$fn$;

/** How far a point moves with the zone it stands in: the smallest zone holding it as the map is
    now (before the arrangement writes any zone), when the arrangement carries that zone. carry maps
    a zone id to {carry, ox, oy, ow, oh, nx, ny, nw, nh}. visible_only leaves DM-only zones out: a
    Player's arrangement places what they can see by the zones they can see, so which visible
    elements follow a zone never tells them where a hidden zone lies. */
create or replace function private.chronicle_carry_delta(target_campaign uuid, ax double precision,
  ay double precision, carry jsonb, visible_only boolean) returns double precision[]
language plpgsql stable security definer set search_path = '' as $fn$
declare home uuid; rule jsonb; ox double precision; oy double precision;
begin
  if carry = '{}'::jsonb then return array[0, 0]::double precision[]; end if;
  select z.id into home from public.chronicle_zones z
   where z.campaign_id = target_campaign and not (visible_only and z.dm_only)
     and ax >= z.x::double precision and ax <= z.x::double precision + z.width::double precision
     and ay >= z.y::double precision and ay <= z.y::double precision + z.height::double precision
   order by z.width::double precision * z.height::double precision, z.created_at, z.id
   limit 1;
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

/** Where an arrangement puts a person standing on the map, as {new x, new y, old x, old y}: the
    place sent for them, else where their zone carries them. Null when they have no place. Reads
    positions and zones as they were before the arrangement wrote them. dm is whether the caller
    is the DM (see chronicle_carry_delta). */
create or replace function private.chronicle_arranged_person(target_campaign uuid, person uuid,
  people jsonb, carry jsonb, dm boolean) returns real[]
language plpgsql stable security definer set search_path = '' as $fn$
declare px real; py real; mark double precision; hidden boolean; want jsonb; delta double precision[];
begin
  select p.x, p.y, case when c.size <= 1 then 44 when c.size >= 3 then 76 else 58 end, c.dm_only
    into px, py, mark, hidden
    from public.chronicle_positions p join public.chronicle_people c on c.id = p.person_id
   where p.person_id = person and p.campaign_id = target_campaign;
  if not found then return null; end if;
  want := people->(person::text);
  if want is not null then return array[(want->>'x')::real, (want->>'y')::real, px, py]; end if;
  delta := private.chronicle_carry_delta(target_campaign, px::double precision + 66,
    py::double precision + mark / 2, carry, not dm and not hidden);
  return array[private.chronicle_shifted(px, delta[1]), private.chronicle_shifted(py, delta[2]), px, py];
end;
$fn$;

/** Writes one element's place ({x, y}, a zone's width and height too) for an arrangement: the
    revision goes up and the caller is its last editor. A person without a place (null) goes back
    to the row. Returns the revision after the write, null for a person back in the row. */
create or replace function private.chronicle_arrange_write(target_campaign uuid, kind text, element uuid,
  place jsonb) returns bigint
language plpgsql security definer set search_path = '' as $fn$
declare me uuid := (select auth.uid()); after bigint;
begin
  if kind = 'person' then
    if place is null or jsonb_typeof(place) = 'null' then
      delete from public.chronicle_positions p where p.person_id = element and p.campaign_id = target_campaign;
      return null;
    end if;
    insert into public.chronicle_positions as p (person_id, campaign_id, x, y, updated_by)
      values (element, target_campaign, (place->>'x')::real, (place->>'y')::real, me)
      on conflict (person_id) do update set x = excluded.x, y = excluded.y, revision = p.revision + 1,
        updated_by = excluded.updated_by, updated_at = now()
      returning p.revision into after;
  elsif kind = 'zone' then
    update public.chronicle_zones z set x = (place->>'x')::real, y = (place->>'y')::real,
        width = (place->>'width')::real, height = (place->>'height')::real, revision = z.revision + 1,
        updated_by = me, updated_at = now()
      where z.id = element and z.campaign_id = target_campaign returning z.revision into after;
  elsif kind = 'plot' then
    update public.chronicle_plots p set x = (place->>'x')::real, y = (place->>'y')::real,
        revision = p.revision + 1, updated_by = me, updated_at = now()
      where p.id = element and p.campaign_id = target_campaign returning p.revision into after;
  else
    update public.chronicle_stickies s set x = (place->>'x')::real, y = (place->>'y')::real,
        revision = s.revision + 1, updated_by = me, updated_at = now()
      where s.id = element and s.campaign_id = target_campaign returning s.revision into after;
  end if;
  return after;
end;
$fn$;

/** Whether Players can see a moved element (so the move is signalled). */
create or replace function private.chronicle_arranged_visible(target_campaign uuid, kind text,
  element uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return case kind
    when 'person' then private.chronicle_person_visible(target_campaign, element, false)
    when 'zone' then exists (select 1 from public.chronicle_zones z
      where z.id = element and z.campaign_id = target_campaign and not z.dm_only)
    when 'plot' then exists (select 1 from public.chronicle_plots p
      where p.id = element and p.campaign_id = target_campaign and not p.dm_only)
    else exists (select 1 from public.chronicle_stickies s
      where s.id = element and s.campaign_id = target_campaign) and not private.chronicle_sticky_secret(element)
  end;
end;
$fn$;

/** Records an arrangement, keeps the campaign's newest 30, signals, and returns what moved as the
    caller may see it, in the shapes get_chronicle_map uses (a person back in the row reads
    {person_id, removed: true}, as move_chronicle_people answers). When nothing moved nothing is
    recorded or signalled, and the arrangement is null: there is nothing to undo. */
create or replace function private.chronicle_arrangement_finish(target_campaign uuid, changes jsonb,
  dm boolean, visible_change boolean) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare arrangement uuid;
begin
  if jsonb_array_length(changes) > 0 then
    arrangement := gen_random_uuid();
    insert into private.chronicle_arrangements (id, campaign_id, author, changes)
      values (arrangement, target_campaign, (select auth.uid()), changes);
    delete from private.chronicle_arrangements a
     where a.campaign_id = target_campaign
       and a.id not in (select a2.id from private.chronicle_arrangements a2
         where a2.campaign_id = target_campaign order by a2.created_at desc, a2.id desc limit 30);
    if visible_change then perform private.chronicle_signal(target_campaign); end if;
  end if;
  return jsonb_build_object('arrangement', arrangement,
    'people', coalesce((select jsonb_agg(coalesce(private.chronicle_position_json(t.id),
        jsonb_build_object('person_id', t.id, 'removed', true)) order by t.id)
      from (select distinct (e->>'id')::uuid as id from jsonb_array_elements(changes) e
        where e->>'kind' = 'person') t
      where private.chronicle_person_visible(target_campaign, t.id, dm)), '[]'::jsonb),
    'zones', coalesce((select jsonb_agg(private.chronicle_zone_json(z.id) order by z.id)
      from public.chronicle_zones z
     where z.campaign_id = target_campaign and (dm or not z.dm_only)
       and z.id in (select (e->>'id')::uuid from jsonb_array_elements(changes) e
         where e->>'kind' = 'zone')), '[]'::jsonb),
    'plots', coalesce((select jsonb_agg(private.chronicle_plot_json(p.id, dm) order by p.id)
      from public.chronicle_plots p
     where p.campaign_id = target_campaign and (dm or not p.dm_only)
       and p.id in (select (e->>'id')::uuid from jsonb_array_elements(changes) e
         where e->>'kind' = 'plot')), '[]'::jsonb),
    'stickies', coalesce((select jsonb_agg(private.chronicle_sticky_json(s.id, dm) order by s.id)
      from public.chronicle_stickies s
     where s.campaign_id = target_campaign and (dm or not private.chronicle_sticky_secret(s.id))
       and s.id in (select (e->>'id')::uuid from jsonb_array_elements(changes) e
         where e->>'kind' = 'sticky')), '[]'::jsonb));
end;
$fn$;

/** Moves people, zones, plot cards and notes at once, all or nothing, carrying what stands inside
    a zone moved with carry 'shift' or 'scale' (hidden elements included), as one undoable step. */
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

  for moved in select p.id, p.x, p.y, p.dm_only from public.chronicle_plots p
      where p.campaign_id = target_campaign order by p.id for update loop
    want := wanted->'plot'->(moved.id::text);
    if want is not null then
      new_x := (want->>'x')::real; new_y := (want->>'y')::real;
    else
      delta := private.chronicle_carry_delta(target_campaign, moved.x::double precision + 118,
        moved.y::double precision + 40, carry, not dm and not moved.dm_only);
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

/** Reverts an arrangement as one step, if every element it moved is still where it left it (an
    element deleted since is skipped). Its author or the DM only. The revert is an arrangement too,
    so undoing it redoes the first. */
create or replace function public.undo_chronicle_arrangement(target_campaign uuid, target_arrangement uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  entry private.chronicle_arrangements;
  change jsonb; kind text; element uuid; place jsonb; current_revision bigint; revision_after bigint;
  changes jsonb[] := '{}';
  visible_change boolean := false;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into entry from private.chronicle_arrangements a
    where a.id = target_arrangement and a.campaign_id = target_campaign for update;
  if not found or not (dm or entry.author = (select auth.uid())) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  for change in select e from jsonb_array_elements(entry.changes) e loop
    kind := change->>'kind';
    element := (change->>'id')::uuid;
    if kind = 'person' then
      continue when not exists (select 1 from public.chronicle_people p
        where p.id = element and p.campaign_id = target_campaign);
      select jsonb_build_object('x', p.x, 'y', p.y), p.revision into place, current_revision
        from public.chronicle_positions p where p.person_id = element for update;
      if not found then place := null; current_revision := null; end if;
    elsif kind = 'zone' then
      select jsonb_build_object('x', z.x, 'y', z.y, 'width', z.width, 'height', z.height), z.revision
        into place, current_revision
        from public.chronicle_zones z where z.id = element and z.campaign_id = target_campaign for update;
      continue when not found;
    elsif kind = 'plot' then
      select jsonb_build_object('x', p.x, 'y', p.y), p.revision into place, current_revision
        from public.chronicle_plots p where p.id = element and p.campaign_id = target_campaign for update;
      continue when not found;
    else
      select jsonb_build_object('x', s.x, 'y', s.y), s.revision into place, current_revision
        from public.chronicle_stickies s where s.id = element and s.campaign_id = target_campaign for update;
      continue when not found;
    end if;
    if current_revision is distinct from (change->>'revision')::bigint then
      -- What a Player cannot see is left where it is: refusing would tell them it changed.
      continue when not dm and not private.chronicle_arranged_visible(target_campaign, kind, element);
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    revision_after := private.chronicle_arrange_write(target_campaign, kind, element, change->'before');
    changes := changes || jsonb_build_object('kind', kind, 'id', element, 'before', place,
      'after', change->'before', 'revision', revision_after);
    visible_change := visible_change or private.chronicle_arranged_visible(target_campaign, kind, element);
  end loop;
  return private.chronicle_arrangement_finish(target_campaign, to_jsonb(changes), dm, visible_change);
end;
$fn$;

revoke all on function private.chronicle_arrange_item(jsonb, text),
  private.chronicle_shifted(real, double precision),
  private.chronicle_carry_delta(uuid, double precision, double precision, jsonb, boolean),
  private.chronicle_arranged_person(uuid, uuid, jsonb, jsonb, boolean),
  private.chronicle_arrange_write(uuid, text, uuid, jsonb),
  private.chronicle_arranged_visible(uuid, text, uuid),
  private.chronicle_arrangement_finish(uuid, jsonb, boolean, boolean)
  from public, anon, authenticated;
revoke all on function public.arrange_chronicle_map(uuid, jsonb),
  public.undo_chronicle_arrangement(uuid, uuid) from public, anon;
grant execute on function public.arrange_chronicle_map(uuid, jsonb),
  public.undo_chronicle_arrangement(uuid, uuid) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_zones') is null
        or to_regclass('pre.chronicle_positions') is null
        or to_regprocedure('pre.set_chronicle_zone_secret(uuid,uuid,bigint,boolean)') is null
        or to_regprocedure('pre_private.chronicle_sticky_secret(uuid)') is null
        or to_regprocedure('pre_private.chronicle_coordinate(jsonb,numeric,numeric)') is null then
      raise exception 'Incomplete PRE arrangement prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account also clears them as the author of arrangements, in production and in PRE
-- (where the shared Auth user is not deleted).
do $deletion$
declare env text; priv text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    priv := case when env = 'public' then 'private' else 'pre_private' end;
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null or to_regclass(priv || '.chronicle_arrangements') is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.chronicle_arrangements') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.chronicle_arrangements set author = null where author = viewer; %2$s', priv, anchor));
  end loop;
end;
$deletion$;
