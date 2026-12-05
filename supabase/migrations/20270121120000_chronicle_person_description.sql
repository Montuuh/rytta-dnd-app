-- RYT-219: a description on each person of the cast (owner, 4 December 2026: the Eryndor record
-- describes every person, and the card shows it under the role).
--
-- What. public.chronicle_people gains description, plain text of up to 600 characters. The person
-- snapshot (history, restore) and the person payload carry it. save_chronicle_person reads it from
-- payload->'description': a string replaces it, a missing key keeps the current one (an empty one
-- on creation), so clients and history snapshots from before this change keep working.
--
-- Actor matrix: unchanged. The description follows its person: DM-only people never reach Players.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing is deleted or rewritten. To undo: apply the RYT-213 definitions of the two
-- functions again (20270110120000_chronicles_cast.sql) and drop the column.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.chronicle_people add column if not exists description text not null default '';
alter table public.chronicle_people drop constraint if exists chronicle_people_description;
alter table public.chronicle_people add constraint chronicle_people_description
  check (char_length(description) <= 600);

create or replace function private.chronicle_person_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('name', p.name, 'aliases', to_jsonb(p.aliases), 'role', p.role,
    'description', p.description, 'faction', p.faction, 'place', p.place, 'played_by', p.played_by,
    'shape', p.shape, 'size', p.size, 'first_episode', p.first_episode, 'dm_only', p.dm_only,
    'archived', p.archived_at is not null)
    from public.chronicle_people p where p.id = target);
end;
$fn$;

create or replace function public.save_chronicle_person(target_campaign uuid, target_person uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_people;
  saved public.chronicle_people;
  new_name text; new_role text; new_faction text; new_place text; new_played text;
  new_description text;
  new_aliases text[] := '{}';
  alias jsonb;
  new_shape text; new_size smallint; new_first smallint; new_secret boolean;
begin
  if target_person is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'aliases') is distinct from 'array'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean'
      or jsonb_typeof(payload->'size') is distinct from 'number' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_name := private.check_text(payload->>'name', 80, false);
  new_role := private.check_text(payload->>'role', 120, true);
  new_faction := private.check_text(payload->>'faction', 60, true);
  new_place := private.check_text(payload->>'place', 60, true);
  new_played := private.check_text(payload->>'played_by', 60, true);
  if payload ? 'description' and jsonb_typeof(payload->'description') <> 'string' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if jsonb_array_length(payload->'aliases') > 8 then raise exception 'Invalid request' using errcode = '22023'; end if;
  for alias in select * from jsonb_array_elements(payload->'aliases') loop
    if jsonb_typeof(alias) <> 'string' then raise exception 'Invalid request' using errcode = '22023'; end if;
    new_aliases := new_aliases || private.check_text(alias #>> '{}', 60, false);
  end loop;
  new_shape := payload->>'shape';
  if new_shape is null or new_shape not in ('circle', 'square', 'diamond', 'hexagon') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if (payload->>'size') not in ('1', '2', '3') then raise exception 'Invalid request' using errcode = '22023'; end if;
  new_size := (payload->>'size')::smallint;
  new_first := private.chronicle_episode_number(payload->'first_episode', true);
  if new_first > 999 then raise exception 'Invalid request' using errcode = '22023'; end if;
  new_secret := (payload->>'dm_only')::boolean;
  if new_secret and not dm then raise exception 'Forbidden' using errcode = '42501'; end if;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_people p where p.id = target_person for update;
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if found and current.dm_only and not dm then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  new_description := case when payload ? 'description'
    then private.check_text(payload->>'description', 600, true)
    else coalesce(current.description, '') end;
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_people p where p.campaign_id = target_campaign) >= 500 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_people (id, campaign_id, name, aliases, role, description, faction,
        place, played_by, shape, size, first_episode, dm_only, created_by, updated_by)
      values (target_person, target_campaign, new_name, new_aliases, new_role, new_description,
        new_faction, new_place, new_played, new_shape, new_size, new_first, new_secret,
        (select auth.uid()), (select auth.uid()))
      returning * into saved;
    perform private.chronicle_log(target_campaign, 'person', target_person, 'create', new_secret,
      private.chronicle_person_snapshot(saved.id), new_secret);
  else
    if expected_revision is null then
      if current.revision = 1 and current.name = new_name and current.aliases = new_aliases
          and current.role = new_role and current.description = new_description
          and current.faction = new_faction and current.place = new_place
          and current.played_by = new_played and current.shape = new_shape and current.size = new_size
          and current.first_episode is not distinct from new_first and current.dm_only = new_secret then
        return private.chronicle_person_json(target_person, dm); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_people p set name = new_name, aliases = new_aliases, role = new_role,
        description = new_description,
        faction = new_faction, place = new_place, played_by = new_played, shape = new_shape,
        size = new_size, first_episode = new_first, dm_only = new_secret,
        revision = p.revision + 1, updated_by = (select auth.uid()), updated_at = now()
      where p.id = target_person returning * into saved;
    perform private.chronicle_log(target_campaign, 'person', target_person, 'update',
      new_secret, private.chronicle_person_snapshot(saved.id), current.dm_only);
  end if;
  return private.chronicle_person_json(target_person, dm);
end;
$fn$;


revoke all on function private.chronicle_person_snapshot(uuid) from public, anon, authenticated;
revoke all on function public.save_chronicle_person(uuid, uuid, bigint, jsonb) from public, anon;
grant execute on function public.save_chronicle_person(uuid, uuid, bigint, jsonb) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_people') is null
        or to_regprocedure('pre_private.chronicle_person_snapshot(uuid)') is null
        or to_regprocedure('pre.save_chronicle_person(uuid,uuid,bigint,jsonb)') is null then
      raise exception 'Incomplete PRE chronicle prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
