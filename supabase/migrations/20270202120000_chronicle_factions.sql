-- RYT-238: factions in Crónicas, ADR 068 decisions 1, 2, 7 (the conversion function) and 8.
--
-- What.
--   public.chronicle_people.kind is 'person' or 'faction'. A faction is a cast entry like a person,
--   so threads, notes, plot threads, positions, mentions, history and hiding already work with it:
--   a thread to a faction is an ordinary thread whose end is a faction.
--   public.chronicle_memberships holds who belongs to a faction, from one episode until another,
--   whether it is the person's main faction and whether it is DM only. A
--   membership joins a person ('person' entry) and a faction ('faction' entry), never a faction to a
--   faction. Memberships are written one at a time through save_chronicle_membership and
--   delete_chronicle_membership with a revision check, logged in private.chronicle_revisions as
--   element kind 'membership', listed by list_chronicle_history and restored by
--   restore_chronicle_revision. get_chronicles returns the memberships the caller may see.
--   save_chronicle_person reads payload->'kind': missing keeps the current kind ('person' when
--   creating), so clients from before this change keep working. Only the DM changes the kind of an
--   existing entry; an entry with members cannot become a person and a member cannot become a
--   faction ('Faction in use'). Saving a main membership makes the person's other main ones not
--   main; a Player's save only touches the ones the Player sees, so a person may keep a hidden main
--   faction beside a visible one (the earliest wins where one is needed).
--   private.chronicle_convert_faction_texts(campaign) turns each person's faction text into a
--   faction entry and a main membership from the person's first episode (or 1). It is not run here:
--   a later migration runs it for every campaign with the release that draws factions, so the web
--   now in production never shows faction entries as people. The faction text column is kept.
--
-- Actor matrix (the RYT-213 gate: the DM, or an active member while the DM has 'chronicles' in the
-- campaign's player modules).
--   anon: no table access, no function execution.
--   outsider, inactive member, DM of another campaign: every RPC raises Forbidden.
--   Player: get_chronicles returns memberships that are not DM only and whose person and faction are
--     not DM only. The Player creates, edits, deletes and restores those; a Player can never set
--     dm_only, name a DM-only entry, or touch a hidden membership (Forbidden or Unavailable). The
--     overlap check only weighs memberships the caller can see, so it reveals nothing hidden.
--   DM (also through admin access): everything, whatever the module switch says.
--   Hiding a person or a faction hides its memberships and their history, as it hides threads.
--   private.chronicle_convert_faction_texts: no grant; maintenance and migrations only.
--
-- Limits: 3000 memberships per campaign. Text is plain.
--
-- Account deletion. Authors are references to auth.users with on delete set null; in PRE,
-- delete_my_account clears them too.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing existing is deleted or rewritten. To undo: drop the new functions, triggers and
-- table, drop chronicle_people.kind, restore the revision kinds check without 'membership', and
-- apply again the earlier definitions of the replaced functions (named in each comment below).
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.chronicle_people add column if not exists kind text not null default 'person';
alter table public.chronicle_people drop constraint if exists chronicle_people_kind;
alter table public.chronicle_people add constraint chronicle_people_kind check (kind in ('person', 'faction'));

create table if not exists public.chronicle_memberships (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  person_id uuid not null,
  faction_id uuid not null,
  from_episode smallint not null check (from_episode between 1 and 999),
  until_episode smallint check (until_episode between 2 and 1000),
  main boolean not null default false,
  dm_only boolean not null default false,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, id),
  foreign key (campaign_id, person_id) references public.chronicle_people (campaign_id, id) on delete cascade,
  foreign key (campaign_id, faction_id) references public.chronicle_people (campaign_id, id) on delete cascade,
  check (person_id <> faction_id),
  check (until_episode is null or until_episode > from_episode)
);
create index if not exists chronicle_memberships_faction on public.chronicle_memberships (campaign_id, faction_id);
create index if not exists chronicle_memberships_person on public.chronicle_memberships (campaign_id, person_id);
create index if not exists chronicle_memberships_created_by on public.chronicle_memberships (created_by);
create index if not exists chronicle_memberships_updated_by on public.chronicle_memberships (updated_by);
alter table public.chronicle_memberships enable row level security;
revoke all on public.chronicle_memberships from public, anon, authenticated;
comment on table public.chronicle_memberships is
  'RYT-238 who belongs to a chronicle faction and when. No client grants: chronicle RPCs only.';

alter table private.chronicle_revisions drop constraint if exists chronicle_revisions_element_kind_check;
alter table private.chronicle_revisions add constraint chronicle_revisions_element_kind_check
  check (element_kind in ('episode', 'person', 'fact', 'note', 'kind', 'thread', 'sticky', 'zone', 'plot',
    'membership'));

/** A membership joins a person and a faction, whatever writes it. */
create or replace function private.chronicle_membership_guard() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if not exists (select 1 from public.chronicle_people p where p.id = new.faction_id and p.kind = 'faction' for share)
      or not exists (select 1 from public.chronicle_people p where p.id = new.person_id and p.kind = 'person' for share) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  return new;
end;
$fn$;
drop trigger if exists chronicle_membership_guard on public.chronicle_memberships;
create trigger chronicle_membership_guard before insert or update of person_id, faction_id
  on public.chronicle_memberships for each row execute function private.chronicle_membership_guard();

/** An entry with members stays a faction; a member stays a person. */
create or replace function private.chronicle_people_kind_guard() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if (new.kind = 'person' and exists (select 1 from public.chronicle_memberships m where m.faction_id = new.id))
      or (new.kind = 'faction' and exists (select 1 from public.chronicle_memberships m where m.person_id = new.id)) then
    raise exception 'Faction in use' using errcode = 'P0001'; end if;
  return new;
end;
$fn$;
drop trigger if exists chronicle_people_kind_guard on public.chronicle_people;
create trigger chronicle_people_kind_guard before update of kind on public.chronicle_people
  for each row when (old.kind is distinct from new.kind)
  execute function private.chronicle_people_kind_guard();

/** Replaces 20270121120000_chronicle_person_description.sql: adds kind. */
create or replace function private.chronicle_person_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('name', p.name, 'kind', p.kind, 'aliases', to_jsonb(p.aliases),
    'role', p.role, 'description', p.description, 'faction', p.faction, 'place', p.place,
    'played_by', p.played_by, 'shape', p.shape, 'size', p.size, 'first_episode', p.first_episode,
    'dm_only', p.dm_only, 'archived', p.archived_at is not null)
    from public.chronicle_people p where p.id = target);
end;
$fn$;

/** Saves a person or a faction. payload->'kind' missing keeps the current kind ('person' when
    creating). Replaces 20270121120000_chronicle_person_description.sql. */
create or replace function public.save_chronicle_person(target_campaign uuid, target_person uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_people;
  saved public.chronicle_people;
  new_name text; new_role text; new_faction text; new_place text; new_played text;
  new_description text; new_kind text;
  new_aliases text[] := '{}';
  alias jsonb;
  new_shape text; new_size smallint; new_first smallint; new_secret boolean;
begin
  if target_person is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'aliases') is distinct from 'array'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean'
      or jsonb_typeof(payload->'size') is distinct from 'number' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if payload ? 'kind' and (jsonb_typeof(payload->'kind') <> 'string'
      or payload->>'kind' not in ('person', 'faction')) then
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
  new_kind := coalesce(payload->>'kind', current.kind, 'person');
  -- Only the DM turns an existing entry into a faction or back: the 'Faction in use' answer depends
  -- on memberships a Player may not see.
  if found and not dm and new_kind <> current.kind then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_people p where p.campaign_id = target_campaign) >= 500 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_people (id, campaign_id, name, kind, aliases, role, description, faction,
        place, played_by, shape, size, first_episode, dm_only, created_by, updated_by)
      values (target_person, target_campaign, new_name, new_kind, new_aliases, new_role, new_description,
        new_faction, new_place, new_played, new_shape, new_size, new_first, new_secret,
        (select auth.uid()), (select auth.uid()))
      returning * into saved;
    perform private.chronicle_log(target_campaign, 'person', target_person, 'create', new_secret,
      private.chronicle_person_snapshot(saved.id), new_secret);
  else
    if expected_revision is null then
      if current.revision = 1 and current.name = new_name and current.kind = new_kind
          and current.aliases = new_aliases
          and current.role = new_role and current.description = new_description
          and current.faction = new_faction and current.place = new_place
          and current.played_by = new_played and current.shape = new_shape and current.size = new_size
          and current.first_episode is not distinct from new_first and current.dm_only = new_secret then
        return private.chronicle_person_json(target_person, dm); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_people p set name = new_name, kind = new_kind, aliases = new_aliases,
        role = new_role, description = new_description,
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

/** What a membership's history keeps. */
create or replace function private.chronicle_membership_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('person_id', m.person_id, 'faction_id', m.faction_id,
      'from_episode', m.from_episode, 'until_episode', m.until_episode, 'main', m.main,
      'dm_only', m.dm_only)
    from public.chronicle_memberships m where m.id = target);
end;
$fn$;

/** Whether a membership is hidden from Players: DM only, or its person or faction is. */
create or replace function private.chronicle_membership_secret(target uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return coalesce((select m.dm_only
      or exists (select 1 from public.chronicle_people p where p.id in (m.person_id, m.faction_id) and p.dm_only)
    from public.chronicle_memberships m where m.id = target), false);
end;
$fn$;

create or replace function private.chronicle_membership_json(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_membership_snapshot(m.id) || jsonb_build_object('id', m.id,
      'revision', m.revision, 'updated_at', m.updated_at, 'updated_by', private.chronicle_author(m.updated_by))
    from public.chronicle_memberships m where m.id = target);
end;
$fn$;

/** Creates or edits a membership. A main membership makes the person's other ones not main. */
create or replace function public.save_chronicle_membership(target_campaign uuid, target_membership uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_memberships;
  new_person uuid; new_faction uuid; new_start smallint; new_until smallint;
  new_main boolean; new_secret boolean;
  was_secret boolean := false; now_secret boolean;
  other record;
  is_new boolean;
begin
  if target_membership is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean'
      or (payload ? 'main' and jsonb_typeof(payload->'main') is distinct from 'boolean') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_person := private.chronicle_uuid(payload->'person_id');
  new_faction := private.chronicle_uuid(payload->'faction_id');
  if new_person = new_faction then raise exception 'Invalid request' using errcode = '22023'; end if;
  new_start := private.chronicle_episode_number(payload->'from_episode', false);
  new_until := private.chronicle_episode_number(payload->'until_episode', true);
  if new_start > 999 or (new_until is not null and new_until <= new_start) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_main := coalesce((payload->>'main')::boolean, false);
  new_secret := (payload->>'dm_only')::boolean;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_memberships m where m.id = target_membership for update;
  is_new := not found;
  if not is_new and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if not is_new then was_secret := private.chronicle_membership_secret(target_membership); end if;
  if was_secret and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if new_secret and not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if not private.chronicle_person_visible(target_campaign, new_person, dm)
      or not private.chronicle_person_visible(target_campaign, new_faction, dm) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.chronicle_people p where p.id = new_person and p.kind = 'person')
      or not exists (select 1 from public.chronicle_people p where p.id = new_faction and p.kind = 'faction') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if exists (select 1 from public.chronicle_memberships m
      where m.campaign_id = target_campaign and m.person_id = new_person and m.faction_id = new_faction
        and m.id <> target_membership
        and (dm or not private.chronicle_membership_secret(m.id))
        and m.from_episode < coalesce(new_until, 1001) and new_start < coalesce(m.until_episode, 1001)) then
    raise exception 'Membership overlaps' using errcode = 'P0001'; end if;
  now_secret := new_secret or exists (select 1 from public.chronicle_people p
    where p.id in (new_person, new_faction) and p.dm_only);
  if is_new then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_memberships m where m.campaign_id = target_campaign) >= 3000 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
  else
    if expected_revision is null then
      if current.revision = 1 and current.person_id = new_person and current.faction_id = new_faction
          and current.from_episode = new_start and current.until_episode is not distinct from new_until
          and current.main = new_main and current.dm_only = new_secret then
        return private.chronicle_membership_json(target_membership); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  end if;
  if new_main then
    -- A Player only changes memberships they can see; a hidden main one stays as the DM left it.
    for other in select m.id from public.chronicle_memberships m
        where m.person_id = new_person and m.main and m.id <> target_membership
          and (dm or not private.chronicle_membership_secret(m.id)) for update loop
      update public.chronicle_memberships m set main = false, revision = m.revision + 1,
          updated_by = (select auth.uid()), updated_at = now()
        where m.id = other.id;
      perform private.chronicle_log(target_campaign, 'membership', other.id, 'update',
        private.chronicle_membership_secret(other.id), private.chronicle_membership_snapshot(other.id),
        private.chronicle_membership_secret(other.id));
    end loop;
  end if;
  if is_new then
    insert into public.chronicle_memberships (id, campaign_id, person_id, faction_id, from_episode,
        until_episode, main, dm_only, created_by, updated_by)
      values (target_membership, target_campaign, new_person, new_faction, new_start, new_until, new_main,
        new_secret, (select auth.uid()), (select auth.uid()));
    perform private.chronicle_log(target_campaign, 'membership', target_membership, 'create', now_secret,
      private.chronicle_membership_snapshot(target_membership), now_secret);
  else
    update public.chronicle_memberships m set person_id = new_person, faction_id = new_faction,
        from_episode = new_start, until_episode = new_until, main = new_main, dm_only = new_secret,
        revision = m.revision + 1, updated_by = (select auth.uid()), updated_at = now()
      where m.id = target_membership;
    perform private.chronicle_log(target_campaign, 'membership', target_membership, 'update', now_secret,
      private.chronicle_membership_snapshot(target_membership), was_secret);
  end if;
  return private.chronicle_membership_json(target_membership);
end;
$fn$;

create or replace function public.delete_chronicle_membership(target_campaign uuid, target_membership uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_memberships;
  secret boolean; snap jsonb;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_memberships m
    where m.id = target_membership and m.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_membership, 'deleted', true); end if;
  secret := private.chronicle_membership_secret(target_membership);
  if secret and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  snap := private.chronicle_membership_snapshot(target_membership);
  delete from public.chronicle_memberships m where m.id = target_membership;
  perform private.chronicle_log(target_campaign, 'membership', target_membership, 'delete', secret, snap, secret);
  return jsonb_build_object('id', target_membership, 'deleted', true);
end;
$fn$;

/** The cast with the memberships the caller may see. Replaces 20270110120000_chronicles_cast.sql. */
create or replace function public.get_chronicles(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  return jsonb_build_object('dm', dm,
    'revision', coalesce((select s.revision from public.chronicle_signals s
      where s.campaign_id = target_campaign), 0),
    'episodes', coalesce((select jsonb_agg(private.chronicle_episode_json(e.id) order by e.number)
      from public.chronicle_episodes e where e.campaign_id = target_campaign), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(private.chronicle_person_json(p.id, dm) order by p.name, p.id)
      from public.chronicle_people p
     where p.campaign_id = target_campaign and (dm or not p.dm_only)), '[]'::jsonb),
    'memberships', coalesce((select jsonb_agg(private.chronicle_membership_json(m.id)
        order by m.faction_id, m.from_episode, m.id)
      from public.chronicle_memberships m
     where m.campaign_id = target_campaign and (dm or not private.chronicle_membership_secret(m.id))),
      '[]'::jsonb));
end;
$fn$;

/** Replaces 20270123120000_chronicle_audit_fixes.sql: adds memberships. */
create or replace function private.chronicle_element_visible(target_campaign uuid, kind text,
  element uuid, dm boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if dm then return true; end if;
  if kind = 'note' then return false; end if;
  if kind = 'person' and exists (select 1 from public.chronicle_people p
      where p.id = element and p.campaign_id = target_campaign) then
    return not exists (select 1 from public.chronicle_people p
      where p.id = element and p.campaign_id = target_campaign and p.dm_only);
  end if;
  if kind = 'fact' and exists (select 1 from public.chronicle_facts f
      where f.id = element and f.campaign_id = target_campaign) then
    return not exists (select 1 from public.chronicle_facts f join public.chronicle_people p on p.id = f.person_id
      where f.id = element and f.campaign_id = target_campaign and (f.dm_only or p.dm_only));
  end if;
  if kind = 'thread' and exists (select 1 from public.chronicle_threads t
      where t.id = element and t.campaign_id = target_campaign) then
    return not private.chronicle_thread_secret(element);
  end if;
  if kind = 'membership' and exists (select 1 from public.chronicle_memberships m
      where m.id = element and m.campaign_id = target_campaign) then
    return not private.chronicle_membership_secret(element);
  end if;
  if kind = 'sticky' and exists (select 1 from public.chronicle_stickies s
      where s.id = element and s.campaign_id = target_campaign) then
    return not private.chronicle_sticky_secret(element);
  end if;
  if kind = 'plot' and exists (select 1 from public.chronicle_plots p
      where p.id = element and p.campaign_id = target_campaign) then
    return not exists (select 1 from public.chronicle_plots p where p.id = element and p.dm_only);
  end if;
  if kind = 'kind' and exists (select 1 from public.chronicle_thread_kinds k
      where k.id = element and k.campaign_id = target_campaign) then
    return not exists (select 1 from public.chronicle_thread_kinds k where k.id = element and k.dm_only);
  end if;
  if kind = 'zone' and exists (select 1 from public.chronicle_zones z
      where z.id = element and z.campaign_id = target_campaign) then
    return not exists (select 1 from public.chronicle_zones z where z.id = element and z.dm_only);
  end if;
  return coalesce((select not r.dm_only from private.chronicle_revisions r
    where r.campaign_id = target_campaign and r.element_kind = kind and r.element_id = element
    order by r.id desc limit 1), false);
end;
$fn$;

/** Replaces 20270112120000_chronicles_threads.sql: adds memberships. */
create or replace function public.list_chronicle_history(target_campaign uuid, kind text, element uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  if kind is null or kind not in ('episode', 'person', 'fact', 'note', 'kind', 'thread', 'sticky', 'zone', 'plot',
      'membership') or element is null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if not private.chronicle_element_visible(target_campaign, kind, element, dm) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'action', r.action,
      'snapshot', private.chronicle_snapshot_view(r.element_kind, r.snapshot, dm),
      'author', private.chronicle_author(r.author), 'at', r.created_at,
      'dm_only', r.dm_only) order by r.id desc)
    from private.chronicle_revisions r
   where r.campaign_id = target_campaign and r.element_kind = kind and r.element_id = element
     and (dm or not r.dm_only)), '[]'::jsonb);
end;
$fn$;

/** Reapplies a logged snapshot as a new change; an erased one cannot be restored.
    Replaces 20270123120000_chronicle_audit_fixes.sql: adds memberships. */
create or replace function public.restore_chronicle_revision(target_campaign uuid, target_revision bigint)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  entry private.chronicle_revisions;
  current_revision bigint;
  snap jsonb;
  result jsonb;
  last_logged bigint;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into entry from private.chronicle_revisions r
    where r.id = target_revision and r.campaign_id = target_campaign;
  if not found or (entry.dm_only and not dm) or entry.snapshot ? 'redacted'
      or not private.chronicle_element_visible(target_campaign, entry.element_kind, entry.element_id, dm) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  snap := private.chronicle_snapshot_view(entry.element_kind, entry.snapshot, dm);
  select coalesce(max(r.id), 0) into last_logged from private.chronicle_revisions r
    where r.campaign_id = target_campaign;
  if entry.element_kind = 'episode' then
    select e.revision into current_revision from public.chronicle_episodes e where e.id = entry.element_id;
    result := public.save_chronicle_episode(target_campaign, entry.element_id, current_revision, snap);
  elsif entry.element_kind = 'person' then
    select p.revision into current_revision from public.chronicle_people p where p.id = entry.element_id;
    if current_revision is null then raise exception 'Unavailable' using errcode = 'P0002'; end if;
    result := public.save_chronicle_person(target_campaign, entry.element_id, current_revision,
      snap - 'archived');
    select p.revision into current_revision from public.chronicle_people p where p.id = entry.element_id;
    result := public.archive_chronicle_person(target_campaign, entry.element_id, current_revision,
      coalesce((snap->>'archived')::boolean, false));
  elsif entry.element_kind = 'fact' then
    select f.revision into current_revision from public.chronicle_facts f where f.id = entry.element_id;
    result := public.save_chronicle_fact(target_campaign, entry.element_id, current_revision, snap);
  elsif entry.element_kind = 'kind' then
    select k.revision into current_revision from public.chronicle_thread_kinds k where k.id = entry.element_id;
    result := public.save_chronicle_kind(target_campaign, entry.element_id, current_revision, snap);
  elsif entry.element_kind = 'thread' then
    select t.revision into current_revision from public.chronicle_threads t where t.id = entry.element_id;
    result := public.save_chronicle_thread(target_campaign, entry.element_id, current_revision, snap);
  elsif entry.element_kind = 'membership' then
    select m.revision into current_revision from public.chronicle_memberships m where m.id = entry.element_id;
    result := public.save_chronicle_membership(target_campaign, entry.element_id, current_revision, snap);
  elsif entry.element_kind = 'sticky' then
    select s.revision into current_revision from public.chronicle_stickies s where s.id = entry.element_id;
    result := public.save_chronicle_sticky(target_campaign, entry.element_id, current_revision, snap);
  elsif entry.element_kind = 'zone' then
    select z.revision into current_revision from public.chronicle_zones z where z.id = entry.element_id;
    result := public.save_chronicle_zone(target_campaign, entry.element_id, current_revision, snap);
  elsif entry.element_kind = 'plot' then
    select p.revision into current_revision from public.chronicle_plots p where p.id = entry.element_id;
    result := public.save_chronicle_plot(target_campaign, entry.element_id, current_revision, snap);
  else
    result := public.save_chronicle_note(target_campaign, entry.element_id, snap->>'body');
  end if;
  update private.chronicle_revisions r set action = 'restore'
   where r.id > last_logged and r.campaign_id = target_campaign
     and r.element_kind = entry.element_kind and r.element_id = entry.element_id;
  -- A deleted DM-only kind or zone comes back DM-only (its save recreates it visible).
  if entry.dm_only and current_revision is null and entry.element_kind in ('kind', 'zone') then
    if entry.element_kind = 'kind' then
      update public.chronicle_thread_kinds k set dm_only = true where k.id = entry.element_id;
      result := private.chronicle_kind_json(entry.element_id);
    else
      update public.chronicle_zones z set dm_only = true where z.id = entry.element_id;
      result := private.chronicle_zone_json(entry.element_id);
    end if;
    update private.chronicle_revisions r set dm_only = true
     where r.id > last_logged and r.campaign_id = target_campaign
       and r.element_kind = entry.element_kind and r.element_id = entry.element_id;
  end if;
  return result;
end;
$fn$;

/** The log; hiding a person or a faction also hides the history of its memberships.
    Replaces 20270123120000_chronicle_audit_fixes.sql. */
create or replace function private.chronicle_log(target_campaign uuid, kind text, element uuid,
  verb text, secret boolean, snap jsonb, was_secret boolean) returns void
language plpgsql security definer set search_path = '' as $fn$
declare hidden boolean;
begin
  if kind in ('kind', 'zone') and not secret then
    hidden := coalesce(
      case when kind = 'kind' then (select k.dm_only from public.chronicle_thread_kinds k where k.id = element)
        else (select z.dm_only from public.chronicle_zones z where z.id = element) end,
      (select r.dm_only from private.chronicle_revisions r
        where r.campaign_id = target_campaign and r.element_kind = kind and r.element_id = element
        order by r.id desc limit 1),
      false);
    if hidden then secret := true; was_secret := true; end if;
  end if;
  -- Revision ids count per campaign; the campaign row lock serialises concurrent writers.
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  insert into private.chronicle_revisions (campaign_id, id, element_kind, element_id, action, dm_only,
      snapshot, author)
    values (target_campaign, coalesce((select max(r.id) from private.chronicle_revisions r
        where r.campaign_id = target_campaign), 0) + 1,
      kind, element, verb, secret, snap, (select auth.uid()));
  delete from private.chronicle_revisions r
   where r.campaign_id = target_campaign and r.element_kind = kind and r.element_id = element
     and r.id not in (select r2.id from private.chronicle_revisions r2
        where r2.campaign_id = target_campaign and r2.element_kind = kind and r2.element_id = element
        order by r2.id desc limit 50);
  -- A campaign keeps its newest 20000 changes, so deleted ids cannot grow the log without end.
  delete from private.chronicle_revisions r
   where r.campaign_id = target_campaign and r.id <= (select max(r2.id) from private.chronicle_revisions r2
     where r2.campaign_id = target_campaign) - 20000;
  if secret and not was_secret then
    update private.chronicle_revisions r set dm_only = true
     where r.campaign_id = target_campaign and not r.dm_only
       and ((r.element_kind = kind and r.element_id = element)
         or (kind = 'person' and r.element_kind in ('fact', 'sticky')
           and r.snapshot->>'person_id' = element::text)
         or (kind = 'person' and r.element_kind = 'thread'
           and element::text in (r.snapshot->>'from_person', r.snapshot->>'to_person'))
         or (kind = 'person' and r.element_kind = 'membership'
           and element::text in (r.snapshot->>'person_id', r.snapshot->>'faction_id'))
         or (kind = 'thread' and r.element_kind = 'sticky' and r.snapshot->>'thread_id' = element::text));
    if kind = 'person' then
      update private.chronicle_revisions r set dm_only = true
       where r.campaign_id = target_campaign and not r.dm_only and r.element_kind = 'sticky'
         and r.snapshot->>'thread_id' in (select t.element_id::text from private.chronicle_revisions t
           where t.campaign_id = target_campaign and t.element_kind = 'thread'
             and element::text in (t.snapshot->>'from_person', t.snapshot->>'to_person'));
    end if;
  end if;
  if not (secret and was_secret) then perform private.chronicle_signal(target_campaign); end if;
end;
$fn$;

/** ADR 068 decision 7 (P11 A): each person's faction text becomes a faction entry and a main
    membership from the person's first episode (or 1). An entry named like its own faction text is
    that faction and becomes it. Runs again without changing anything. Returns the memberships
    created. Maintenance only: called by a migration, never by a client. */
create or replace function private.chronicle_convert_faction_texts(target_campaign uuid) returns integer
language plpgsql security definer set search_path = '' as $fn$
declare
  grp record;
  member record;
  target_faction uuid;
  created integer := 0;
  membership uuid;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  for grp in select min(btrim(p.faction)) as name, lower(btrim(p.faction)) as key
      from public.chronicle_people p
     where p.campaign_id = target_campaign and p.kind = 'person' and btrim(p.faction) <> ''
     group by lower(btrim(p.faction)) order by 2 loop
    target_faction := null;
    select p.id into target_faction from public.chronicle_people p
     where p.campaign_id = target_campaign and p.kind = 'faction' and lower(p.name) = grp.key
     order by p.created_at, p.id limit 1;
    if target_faction is null then
      select p.id into target_faction from public.chronicle_people p
       where p.campaign_id = target_campaign and p.kind = 'person' and lower(p.name) = grp.key
         and lower(btrim(p.faction)) = grp.key
         and not exists (select 1 from public.chronicle_memberships m where m.person_id = p.id)
       order by p.created_at, p.id limit 1;
      if target_faction is not null then
        update public.chronicle_people p set kind = 'faction', revision = p.revision + 1, updated_at = now()
          where p.id = target_faction;
        perform private.chronicle_log(target_campaign, 'person', target_faction, 'update',
          (select p.dm_only from public.chronicle_people p where p.id = target_faction),
          private.chronicle_person_snapshot(target_faction),
          (select p.dm_only from public.chronicle_people p where p.id = target_faction));
      end if;
    end if;
    if target_faction is null then
      target_faction := gen_random_uuid();
      insert into public.chronicle_people (id, campaign_id, name, kind, shape, size, first_episode, dm_only)
        values (target_faction, target_campaign, grp.name, 'faction', 'hexagon', 2,
          (select min(p.first_episode) from public.chronicle_people p
            where p.campaign_id = target_campaign and p.kind = 'person' and lower(btrim(p.faction)) = grp.key),
          not exists (select 1 from public.chronicle_people p
            where p.campaign_id = target_campaign and p.kind = 'person' and lower(btrim(p.faction)) = grp.key
              and not p.dm_only));
      perform private.chronicle_log(target_campaign, 'person', target_faction, 'create',
        (select p.dm_only from public.chronicle_people p where p.id = target_faction),
        private.chronicle_person_snapshot(target_faction),
        (select p.dm_only from public.chronicle_people p where p.id = target_faction));
    end if;
    for member in select p.id, coalesce(p.first_episode, 1) as start from public.chronicle_people p
        where p.campaign_id = target_campaign and p.kind = 'person' and lower(btrim(p.faction)) = grp.key
          and p.id <> target_faction
          and not exists (select 1 from public.chronicle_memberships m
            where m.person_id = p.id and m.faction_id = target_faction)
        order by p.name, p.id loop
      membership := gen_random_uuid();
      insert into public.chronicle_memberships (id, campaign_id, person_id, faction_id, from_episode, main)
        values (membership, target_campaign, member.id, target_faction, least(member.start, 999),
          not exists (select 1 from public.chronicle_memberships m where m.person_id = member.id and m.main));
      perform private.chronicle_log(target_campaign, 'membership', membership, 'create',
        private.chronicle_membership_secret(membership), private.chronicle_membership_snapshot(membership),
        private.chronicle_membership_secret(membership));
      created := created + 1;
    end loop;
  end loop;
  return created;
end;
$fn$;

revoke all on function private.chronicle_membership_guard(), private.chronicle_people_kind_guard(),
  private.chronicle_membership_snapshot(uuid), private.chronicle_membership_secret(uuid),
  private.chronicle_membership_json(uuid), private.chronicle_convert_faction_texts(uuid),
  private.chronicle_person_snapshot(uuid), private.chronicle_element_visible(uuid, text, uuid, boolean),
  private.chronicle_log(uuid, text, uuid, text, boolean, jsonb, boolean)
  from public, anon, authenticated;
revoke all on function public.save_chronicle_membership(uuid, uuid, bigint, jsonb),
  public.delete_chronicle_membership(uuid, uuid, bigint), public.save_chronicle_person(uuid, uuid, bigint, jsonb),
  public.get_chronicles(uuid), public.list_chronicle_history(uuid, text, uuid),
  public.restore_chronicle_revision(uuid, bigint) from public, anon;
grant execute on function public.save_chronicle_membership(uuid, uuid, bigint, jsonb),
  public.delete_chronicle_membership(uuid, uuid, bigint), public.save_chronicle_person(uuid, uuid, bigint, jsonb),
  public.get_chronicles(uuid), public.list_chronicle_history(uuid, text, uuid),
  public.restore_chronicle_revision(uuid, bigint) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_people') is null
        or to_regclass('pre.chronicle_threads') is null
        or to_regclass('pre_private.chronicle_revisions') is null
        or to_regprocedure('pre_private.chronicle_sticky_secret(uuid)') is null
        or to_regprocedure('pre.save_chronicle_plot(uuid,uuid,bigint,jsonb)') is null then
      raise exception 'Incomplete PRE chronicle prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account also clears them as an author of memberships, in production and in PRE
-- (where the shared Auth user is not deleted).
do $deletion$
declare env text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null or to_regclass(env || '.chronicle_memberships') is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.chronicle_memberships') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.chronicle_memberships set created_by = null where created_by = viewer; '
      'update %1$s.chronicle_memberships set updated_by = null where updated_by = viewer; %2$s',
      env, anchor));
  end loop;
end;
$deletion$;
