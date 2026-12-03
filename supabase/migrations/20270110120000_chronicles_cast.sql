-- RYT-213: Crónicas foundation, the cast and its timeline (ADR 065).
--
-- What. The cast of a campaign's chronicle: people (name, aliases, role, faction, place, who plays
-- them, shape and size on the map, the episode they first appear), the facts of their life valid
-- by episode (a status valid from one episode until another, exclusive; a milestone at one
-- episode), episodes (number, title, date), a DM note per person, and a revision log of every
-- change with its author and time. Owner choices on 2026-12-03: the whole table writes (P2 A),
-- suspicions and rumours are marked (P3 A), validity by episode (P9 A), the whole table edits with
-- history and restore (M10 A).
--
-- Data. public.chronicle_episodes, public.chronicle_people and public.chronicle_facts hold what
-- the table writes; private.chronicle_notes holds the DM note per person; private.chronicle_revisions
-- keeps, per element, its newest 50 snapshots with the action, author and time. A person or a fact
-- marked dm_only is the DM's: it never leaves the server for a Player, nor does its history. None
-- of these tables has a client grant: every read and write goes through security definer
-- functions with search_path ''. public.chronicle_signals is the only table clients can SELECT:
-- one secret-free row per campaign (a revision and a time) that realtime follows; it changes only
-- when something a Player can see changes.
--
-- Actor matrix.
--   anon: no table access, no function execution.
--   outsider, inactive member, DM of another campaign: every RPC raises Forbidden; no signal row.
--   Player (active member) while the DM has 'chronicles' in the campaign's player modules:
--     get_chronicles returns episodes, people and facts that are not dm_only, archived people
--     flagged so references resolve, and never a DM note. The Player creates and edits episodes,
--     people and facts, archives and unarchives people, deletes facts, reads the history of what
--     they can see and restores it. A Player can never set dm_only, touch a dm_only row, read or
--     write a DM note, or delete an episode (Forbidden or Unavailable). With the module off,
--     every RPC raises Forbidden and the signal row is hidden.
--   active DM of the campaign (also through admin access): everything above, plus dm_only rows,
--     DM notes, their history and deleting episodes, whatever the module switch says.
--
-- Writes. Every save carries the element's revision (optimistic concurrency); a stale revision
-- raises 'Stale revision'. Creation is idempotent on the client-generated id: a retried create
-- with the same content returns the stored row. Deleting a person archives it (archived_at), so
-- every reference keeps resolving; archived people are listed with the flag and restored by
-- unarchiving. Limits per campaign: 500 people, 5000 facts, 500 episodes. Text is plain; clients
-- never render it as HTML. Restore reapplies a logged snapshot as a new change (a deleted fact is
-- created again with its id), checked by the same rules as a save.
--
-- Account deletion. Authors are kept as references to auth.users with on delete set null; in PRE,
-- where the shared Auth user is not deleted, delete_my_account clears them too.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
do $migration$
declare ddl text := $ddl$
alter table public.campaigns drop constraint if exists campaigns_player_modules_valid;
alter table public.campaigns add constraint campaigns_player_modules_valid check (
  player_modules <@ array['party', 'inventory', 'shops', 'quests', 'combat', 'atlas', 'glossary',
    'memories', 'stronghold', 'workshop', 'tabletop', 'chronicles']::text[]);

create table if not exists public.chronicle_episodes (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  number smallint not null check (number between 1 and 999),
  title text not null default '' check (char_length(title) <= 120 and title = btrim(title)),
  played_on date,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, number),
  unique (campaign_id, id)
);
create index if not exists chronicle_episodes_created_by on public.chronicle_episodes (created_by);
create index if not exists chronicle_episodes_updated_by on public.chronicle_episodes (updated_by);
alter table public.chronicle_episodes enable row level security;
revoke all on public.chronicle_episodes from public, anon, authenticated;
comment on table public.chronicle_episodes is
  'RYT-213 chronicle episodes. No client grants: get_chronicles and save_chronicle_episode only.';

create table if not exists public.chronicle_people (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80 and name = btrim(name)),
  aliases text[] not null default '{}' check (cardinality(aliases) <= 8),
  role text not null default '' check (char_length(role) <= 120),
  faction text not null default '' check (char_length(faction) <= 60),
  place text not null default '' check (char_length(place) <= 60),
  played_by text not null default '' check (char_length(played_by) <= 60),
  shape text not null default 'circle' check (shape in ('circle', 'square', 'diamond', 'hexagon')),
  size smallint not null default 2 check (size between 1 and 3),
  first_episode smallint check (first_episode between 1 and 999),
  dm_only boolean not null default false,
  archived_at timestamptz,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, id)
);
create index if not exists chronicle_people_campaign on public.chronicle_people (campaign_id, name);
create index if not exists chronicle_people_created_by on public.chronicle_people (created_by);
create index if not exists chronicle_people_updated_by on public.chronicle_people (updated_by);
alter table public.chronicle_people enable row level security;
revoke all on public.chronicle_people from public, anon, authenticated;
comment on table public.chronicle_people is
  'RYT-213 the cast of a chronicle; dm_only rows never reach Players. No client grants.';

create table if not exists public.chronicle_facts (
  id uuid primary key,
  campaign_id uuid not null,
  person_id uuid not null,
  kind text not null check (kind in ('status', 'milestone')),
  status text check (status in ('alive', 'dead', 'missing', 'other')),
  body text not null default '' check (char_length(body) <= 280),
  certainty text not null default 'confirmed' check (certainty in ('confirmed', 'suspected', 'rumour')),
  from_episode smallint not null check (from_episode between 1 and 999),
  until_episode smallint check (until_episode between 2 and 1000),
  dm_only boolean not null default false,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campaign_id, person_id) references public.chronicle_people (campaign_id, id) on delete cascade,
  check (until_episode is null or until_episode > from_episode),
  check ((kind = 'status' and status is not null and (status <> 'other' or body <> ''))
    or (kind = 'milestone' and status is null and until_episode is null and body <> ''))
);
create index if not exists chronicle_facts_person on public.chronicle_facts (campaign_id, person_id, from_episode);
create index if not exists chronicle_facts_created_by on public.chronicle_facts (created_by);
create index if not exists chronicle_facts_updated_by on public.chronicle_facts (updated_by);
alter table public.chronicle_facts enable row level security;
revoke all on public.chronicle_facts from public, anon, authenticated;
comment on table public.chronicle_facts is
  'RYT-213 statuses and milestones of a person by episode; dm_only rows never reach Players.';

create table if not exists private.chronicle_notes (
  person_id uuid primary key,
  campaign_id uuid not null,
  body text not null check (char_length(body) between 1 and 4000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (campaign_id, person_id) references public.chronicle_people (campaign_id, id) on delete cascade
);
create index if not exists chronicle_notes_person on private.chronicle_notes (campaign_id, person_id);
create index if not exists chronicle_notes_updated_by on private.chronicle_notes (updated_by);
alter table private.chronicle_notes enable row level security;
revoke all on private.chronicle_notes from public, anon, authenticated;

create table if not exists private.chronicle_revisions (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  id bigint not null check (id between 1 and 9007199254740991),
  element_kind text not null check (element_kind in ('episode', 'person', 'fact', 'note')),
  element_id uuid not null,
  action text not null check (action in ('create', 'update', 'archive', 'unarchive', 'delete', 'restore')),
  dm_only boolean not null,
  snapshot jsonb not null,
  author uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (campaign_id, id)
);
create index if not exists chronicle_revisions_element
  on private.chronicle_revisions (campaign_id, element_kind, element_id, id desc);
create index if not exists chronicle_revisions_author on private.chronicle_revisions (author);
alter table private.chronicle_revisions enable row level security;
revoke all on private.chronicle_revisions from public, anon, authenticated;

create table if not exists public.chronicle_signals (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  updated_at timestamptz not null default now()
);
alter table public.chronicle_signals enable row level security;
revoke all on public.chronicle_signals from public, anon, authenticated;
grant select on public.chronicle_signals to authenticated;
drop policy if exists chronicle_signals_read on public.chronicle_signals;
create policy chronicle_signals_read on public.chronicle_signals for select to authenticated
  using (campaign_id in (select private.my_module_campaign_ids('chronicles')));
comment on table public.chronicle_signals is
  'RYT-213 realtime signal per campaign: a revision bumped on Player-visible chronicle changes only.';

/** The DM, or an active member while the DM has the chronicles module on for Players. */
create or replace function private.can_use_chronicles(target_campaign uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return target_campaign is not null
    and target_campaign in (select private.my_module_campaign_ids('chronicles'));
end;
$fn$;

/** Raises Forbidden unless the caller may use the campaign's chronicle; returns whether DM. */
create or replace function private.chronicle_gate(target_campaign uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if not private.can_use_chronicles(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return private.is_campaign_dm(target_campaign);
end;
$fn$;

create or replace function private.chronicle_signal(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  insert into public.chronicle_signals (campaign_id) values (target_campaign)
    on conflict (campaign_id) do update
      set revision = public.chronicle_signals.revision + 1, updated_at = now();
end;
$fn$;

/** Logs a snapshot, keeps the element's newest 50, and signals Player-visible changes.
    secret is whether the element is hidden after this change, was_secret whether it was before.
    Hiding an element hides its whole history (and a person's facts' history) from Players. */
create or replace function private.chronicle_log(target_campaign uuid, kind text, element uuid,
  verb text, secret boolean, snap jsonb, was_secret boolean) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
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
         or (kind = 'person' and r.element_kind = 'fact' and r.snapshot->>'person_id' = element::text));
  end if;
  if not (secret and was_secret) then perform private.chronicle_signal(target_campaign); end if;
end;
$fn$;

create or replace function private.chronicle_author(author uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select case when author is null then null else jsonb_build_object('id', author,
    'name', (select p.username from public.profiles p where p.user_id = author)) end);
end;
$fn$;

create or replace function private.chronicle_episode_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('number', e.number, 'title', e.title, 'played_on', e.played_on)
    from public.chronicle_episodes e where e.id = target);
end;
$fn$;

create or replace function private.chronicle_person_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('name', p.name, 'aliases', to_jsonb(p.aliases), 'role', p.role,
    'faction', p.faction, 'place', p.place, 'played_by', p.played_by, 'shape', p.shape,
    'size', p.size, 'first_episode', p.first_episode, 'dm_only', p.dm_only,
    'archived', p.archived_at is not null)
    from public.chronicle_people p where p.id = target);
end;
$fn$;

create or replace function private.chronicle_fact_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('person_id', f.person_id, 'kind', f.kind, 'status', f.status,
    'body', f.body, 'certainty', f.certainty, 'from_episode', f.from_episode,
    'until_episode', f.until_episode, 'dm_only', f.dm_only)
    from public.chronicle_facts f where f.id = target);
end;
$fn$;

create or replace function private.chronicle_episode_json(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_episode_snapshot(e.id) || jsonb_build_object('id', e.id,
      'revision', e.revision, 'updated_at', e.updated_at,
      'updated_by', private.chronicle_author(e.updated_by))
    from public.chronicle_episodes e where e.id = target);
end;
$fn$;

create or replace function private.chronicle_fact_json(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_fact_snapshot(f.id) || jsonb_build_object('id', f.id,
      'revision', f.revision, 'updated_at', f.updated_at,
      'updated_by', private.chronicle_author(f.updated_by))
    from public.chronicle_facts f where f.id = target);
end;
$fn$;

/** A person as the viewer may read it: facts filtered and the DM note only for the DM. */
create or replace function private.chronicle_person_json(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_person_snapshot(p.id) || jsonb_build_object('id', p.id,
      'revision', p.revision, 'created_at', p.created_at, 'updated_at', p.updated_at,
      'archived_at', p.archived_at, 'updated_by', private.chronicle_author(p.updated_by),
      'note', case when dm then (select n.body from private.chronicle_notes n where n.person_id = p.id) end,
      'facts', coalesce((select jsonb_agg(private.chronicle_fact_json(f.id)
          order by f.from_episode, f.kind desc, f.created_at)
        from public.chronicle_facts f where f.person_id = p.id and (dm or not f.dm_only)), '[]'::jsonb))
    from public.chronicle_people p where p.id = target and (dm or not p.dm_only));
end;
$fn$;

/** The campaign's chronicle cast and episodes, as the caller may read them. */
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
     where p.campaign_id = target_campaign and (dm or not p.dm_only)), '[]'::jsonb));
end;
$fn$;

create or replace function private.chronicle_uuid(value jsonb) returns uuid
language plpgsql immutable set search_path = '' as $fn$
begin
  if jsonb_typeof(value) is distinct from 'string' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  return (value #>> '{}')::uuid;
exception when invalid_text_representation then
  raise exception 'Invalid request' using errcode = '22023';
end;
$fn$;

create or replace function private.chronicle_episode_number(value jsonb, allow_null boolean) returns smallint
language plpgsql immutable set search_path = '' as $fn$
declare n numeric;
begin
  if value is null or jsonb_typeof(value) = 'null' then
    if allow_null then return null; end if;
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if jsonb_typeof(value) <> 'number' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  n := (value #>> '{}')::numeric;
  if n <> trunc(n) or n < 1 or n > 1000 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  return n::smallint;
end;
$fn$;

/** Creates or edits an episode. Any writer; the number is unique in the campaign. */
create or replace function public.save_chronicle_episode(target_campaign uuid, target_episode uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_episodes;
  saved public.chronicle_episodes;
  new_number smallint;
  new_title text;
  new_date date;
begin
  if target_episode is null or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_number := private.chronicle_episode_number(payload->'number', false);
  if new_number > 999 then raise exception 'Invalid request' using errcode = '22023'; end if;
  new_title := private.check_text(payload->>'title', 120, true);
  if payload->'played_on' is null or jsonb_typeof(payload->'played_on') = 'null' then new_date := null;
  elsif jsonb_typeof(payload->'played_on') <> 'string' or payload->>'played_on' !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Invalid request' using errcode = '22023';
  else
    begin new_date := (payload->>'played_on')::date;
    exception when others then raise exception 'Invalid request' using errcode = '22023'; end;
  end if;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_episodes e where e.id = target_episode for update;
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if exists (select 1 from public.chronicle_episodes e where e.campaign_id = target_campaign
      and e.number = new_number and e.id <> target_episode) then
    raise exception 'Episode taken' using errcode = 'P0001'; end if;
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_episodes e where e.campaign_id = target_campaign) >= 500 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_episodes (id, campaign_id, number, title, played_on, created_by, updated_by)
      values (target_episode, target_campaign, new_number, new_title, new_date, (select auth.uid()), (select auth.uid()))
      returning * into saved;
    perform private.chronicle_log(target_campaign, 'episode', target_episode, 'create', false,
      private.chronicle_episode_snapshot(saved.id), false);
  else
    if expected_revision is null then
      if current.revision = 1 and current.number = new_number and current.title = new_title
          and current.played_on is not distinct from new_date then
        return private.chronicle_episode_json(target_episode); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_episodes e set number = new_number, title = new_title, played_on = new_date,
        revision = e.revision + 1, updated_by = (select auth.uid()), updated_at = now()
      where e.id = target_episode returning * into saved;
    perform private.chronicle_log(target_campaign, 'episode', target_episode, 'update', false,
      private.chronicle_episode_snapshot(saved.id), false);
  end if;
  return private.chronicle_episode_json(target_episode);
end;
$fn$;

/** Deletes an episode (DM only). Facts keep their episode numbers. */
create or replace function public.delete_chronicle_episode(target_campaign uuid, target_episode uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_episodes;
  snap jsonb;
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into current from public.chronicle_episodes e
    where e.id = target_episode and e.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_episode, 'deleted', true); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  snap := private.chronicle_episode_snapshot(target_episode);
  delete from public.chronicle_episodes e where e.id = target_episode;
  perform private.chronicle_log(target_campaign, 'episode', target_episode, 'delete', false, snap, false);
  return jsonb_build_object('id', target_episode, 'deleted', true);
end;
$fn$;

/** Creates or edits a person. Players never set dm_only nor reach a dm_only person. */
create or replace function public.save_chronicle_person(target_campaign uuid, target_person uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_people;
  saved public.chronicle_people;
  new_name text; new_role text; new_faction text; new_place text; new_played text;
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
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_people p where p.campaign_id = target_campaign) >= 500 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_people (id, campaign_id, name, aliases, role, faction, place, played_by,
        shape, size, first_episode, dm_only, created_by, updated_by)
      values (target_person, target_campaign, new_name, new_aliases, new_role, new_faction, new_place,
        new_played, new_shape, new_size, new_first, new_secret, (select auth.uid()), (select auth.uid()))
      returning * into saved;
    perform private.chronicle_log(target_campaign, 'person', target_person, 'create', new_secret,
      private.chronicle_person_snapshot(saved.id), new_secret);
  else
    if expected_revision is null then
      if current.revision = 1 and current.name = new_name and current.aliases = new_aliases
          and current.role = new_role and current.faction = new_faction and current.place = new_place
          and current.played_by = new_played and current.shape = new_shape and current.size = new_size
          and current.first_episode is not distinct from new_first and current.dm_only = new_secret then
        return private.chronicle_person_json(target_person, dm); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_people p set name = new_name, aliases = new_aliases, role = new_role,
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

/** Archives (deletes from lists) or unarchives a person; references keep resolving. */
create or replace function public.archive_chronicle_person(target_campaign uuid, target_person uuid,
  expected_revision bigint, archived boolean) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_people;
  saved public.chronicle_people;
begin
  if archived is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select * into current from public.chronicle_people p
    where p.id = target_person and p.campaign_id = target_campaign for update;
  if not found or (current.dm_only and not dm) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if (current.archived_at is not null) = archived then return private.chronicle_person_json(target_person, dm); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  update public.chronicle_people p set archived_at = case when archived then now() end,
      revision = p.revision + 1, updated_by = (select auth.uid()), updated_at = now()
    where p.id = target_person returning * into saved;
  perform private.chronicle_log(target_campaign, 'person', target_person,
    case when archived then 'archive' else 'unarchive' end, current.dm_only,
    private.chronicle_person_snapshot(saved.id), current.dm_only);
  return private.chronicle_person_json(target_person, dm);
end;
$fn$;

/** Writes or clears the DM note of a person (DM only). */
create or replace function public.save_chronicle_note(target_campaign uuid, target_person uuid,
  body text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); new_body text;
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  new_body := nullif(private.check_text(body, 4000, true), '');
  if not exists (select 1 from public.chronicle_people p
      where p.id = target_person and p.campaign_id = target_campaign) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if new_body is not distinct from (select n.body from private.chronicle_notes n where n.person_id = target_person) then
    return private.chronicle_person_json(target_person, true); end if;
  if new_body is null then
    delete from private.chronicle_notes n where n.person_id = target_person;
  else
    insert into private.chronicle_notes (person_id, campaign_id, body, updated_by)
      values (target_person, target_campaign, new_body, (select auth.uid()))
      on conflict (person_id) do update set body = excluded.body, updated_by = excluded.updated_by,
        updated_at = now();
  end if;
  perform private.chronicle_log(target_campaign, 'note', target_person,
    case when new_body is null then 'delete' else 'update' end, true,
    jsonb_build_object('person_id', target_person, 'body', coalesce(new_body, '')), true);
  return private.chronicle_person_json(target_person, true);
end;
$fn$;

/** Creates or edits a status or milestone of a person, valid by episode. */
create or replace function public.save_chronicle_fact(target_campaign uuid, target_fact uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_facts;
  saved public.chronicle_facts;
  owner public.chronicle_people;
  new_person uuid; new_kind text; new_status text; new_body text; new_certainty text;
  new_from smallint; new_until smallint; new_secret boolean;
begin
  if target_fact is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_person := private.chronicle_uuid(payload->'person_id');
  new_kind := payload->>'kind';
  if new_kind is null or new_kind not in ('status', 'milestone') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_status := case when new_kind = 'status' then payload->>'status' end;
  if new_kind = 'status' and (new_status is null or new_status not in ('alive', 'dead', 'missing', 'other')) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_body := private.check_text(payload->>'body', 280, new_kind = 'status' and new_status <> 'other');
  new_certainty := coalesce(payload->>'certainty', 'confirmed');
  if new_certainty not in ('confirmed', 'suspected', 'rumour') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_from := private.chronicle_episode_number(payload->'from_episode', false);
  new_until := case when new_kind = 'status' then private.chronicle_episode_number(payload->'until_episode', true) end;
  if new_from > 999 or (new_until is not null and new_until <= new_from) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_secret := (payload->>'dm_only')::boolean;
  if new_secret and not dm then raise exception 'Forbidden' using errcode = '42501'; end if;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into owner from public.chronicle_people p where p.id = new_person and p.campaign_id = target_campaign;
  if not found or (owner.dm_only and not dm) then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  select * into current from public.chronicle_facts f where f.id = target_fact for update;
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if found and not dm and (current.dm_only or exists (select 1 from public.chronicle_people p
      where p.id = current.person_id and p.dm_only)) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_facts f where f.campaign_id = target_campaign) >= 5000 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_facts (id, campaign_id, person_id, kind, status, body, certainty,
        from_episode, until_episode, dm_only, created_by, updated_by)
      values (target_fact, target_campaign, new_person, new_kind, new_status, new_body, new_certainty,
        new_from, new_until, new_secret, (select auth.uid()), (select auth.uid()))
      returning * into saved;
    perform private.chronicle_log(target_campaign, 'fact', target_fact, 'create',
      new_secret or owner.dm_only, private.chronicle_fact_snapshot(saved.id), new_secret or owner.dm_only);
  else
    if expected_revision is null then
      if current.revision = 1 and current.person_id = new_person and current.kind = new_kind
          and current.status is not distinct from new_status and current.body = new_body
          and current.certainty = new_certainty and current.from_episode = new_from
          and current.until_episode is not distinct from new_until and current.dm_only = new_secret then
        return private.chronicle_fact_json(target_fact); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_facts f set person_id = new_person, kind = new_kind, status = new_status,
        body = new_body, certainty = new_certainty, from_episode = new_from, until_episode = new_until,
        dm_only = new_secret, revision = f.revision + 1, updated_by = (select auth.uid()), updated_at = now()
      where f.id = target_fact returning * into saved;
    perform private.chronicle_log(target_campaign, 'fact', target_fact, 'update',
      new_secret or owner.dm_only, private.chronicle_fact_snapshot(saved.id),
      current.dm_only or exists (select 1 from public.chronicle_people p
        where p.id = current.person_id and p.dm_only));
  end if;
  return private.chronicle_fact_json(target_fact);
end;
$fn$;

/** Deletes a status or milestone; it stays in the history and can be restored. */
create or replace function public.delete_chronicle_fact(target_campaign uuid, target_fact uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_facts;
  secret boolean; snap jsonb;
begin
  select * into current from public.chronicle_facts f
    where f.id = target_fact and f.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_fact, 'deleted', true); end if;
  secret := current.dm_only or exists (select 1 from public.chronicle_people p
    where p.id = current.person_id and p.dm_only);
  if secret and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  snap := private.chronicle_fact_snapshot(target_fact);
  delete from public.chronicle_facts f where f.id = target_fact;
  perform private.chronicle_log(target_campaign, 'fact', target_fact, 'delete', secret, snap, secret);
  return jsonb_build_object('id', target_fact, 'deleted', true);
end;
$fn$;

/** Whether the viewer may read an element's history now. */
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
  -- A deleted element is as visible as its last logged state.
  return coalesce((select not r.dm_only from private.chronicle_revisions r
    where r.campaign_id = target_campaign and r.element_kind = kind and r.element_id = element
    order by r.id desc limit 1), false);
end;
$fn$;

/** The newest changes of one element, newest first, as the viewer may read them. */
create or replace function public.list_chronicle_history(target_campaign uuid, kind text, element uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  if kind is null or kind not in ('episode', 'person', 'fact', 'note') or element is null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if not private.chronicle_element_visible(target_campaign, kind, element, dm) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'action', r.action,
      'snapshot', r.snapshot, 'author', private.chronicle_author(r.author), 'at', r.created_at,
      'dm_only', r.dm_only) order by r.id desc)
    from private.chronicle_revisions r
   where r.campaign_id = target_campaign and r.element_kind = kind and r.element_id = element
     and (dm or not r.dm_only)), '[]'::jsonb);
end;
$fn$;

/** The history of every fact of a person, deleted ones included, for restoring them. */
create or replace function public.list_chronicle_person_history(target_campaign uuid, target_person uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  if target_person is null or not private.chronicle_element_visible(target_campaign, 'person', target_person, dm) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.element_kind,
      'element_id', r.element_id, 'action', r.action, 'snapshot', r.snapshot,
      'author', private.chronicle_author(r.author), 'at', r.created_at, 'dm_only', r.dm_only)
      order by r.id desc)
    from (select * from private.chronicle_revisions r
      where r.campaign_id = target_campaign
        and (dm or (not r.dm_only and r.element_kind <> 'note'
          and (r.element_kind <> 'fact'
            or private.chronicle_element_visible(target_campaign, 'fact', r.element_id, false))))
        and ((r.element_kind in ('person', 'note') and r.element_id = target_person)
          or (r.element_kind = 'fact' and r.snapshot->>'person_id' = target_person::text))
      order by r.id desc limit 200) r), '[]'::jsonb);
end;
$fn$;

/** Reapplies a logged snapshot as a new change, through the same rules as a save. */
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
  -- Lock the campaign first, so the relabel below only touches this restore's own changes.
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into entry from private.chronicle_revisions r
    where r.id = target_revision and r.campaign_id = target_campaign;
  if not found or (entry.dm_only and not dm)
      or not private.chronicle_element_visible(target_campaign, entry.element_kind, entry.element_id, dm) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  snap := entry.snapshot;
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
  else
    result := public.save_chronicle_note(target_campaign, entry.element_id, snap->>'body');
  end if;
  -- The changes this restore wrote are labelled as a restore.
  update private.chronicle_revisions r set action = 'restore'
   where r.id > last_logged and r.campaign_id = target_campaign
     and r.element_kind = entry.element_kind and r.element_id = entry.element_id;
  return result;
end;
$fn$;

revoke all on function private.can_use_chronicles(uuid), private.chronicle_gate(uuid),
  private.chronicle_signal(uuid), private.chronicle_log(uuid, text, uuid, text, boolean, jsonb, boolean),
  private.chronicle_author(uuid), private.chronicle_episode_snapshot(uuid),
  private.chronicle_person_snapshot(uuid), private.chronicle_fact_snapshot(uuid), private.chronicle_episode_json(uuid),
  private.chronicle_fact_json(uuid), private.chronicle_person_json(uuid, boolean),
  private.chronicle_uuid(jsonb), private.chronicle_episode_number(jsonb, boolean),
  private.chronicle_element_visible(uuid, text, uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.get_chronicles(uuid),
  public.save_chronicle_episode(uuid, uuid, bigint, jsonb), public.delete_chronicle_episode(uuid, uuid, bigint),
  public.save_chronicle_person(uuid, uuid, bigint, jsonb),
  public.archive_chronicle_person(uuid, uuid, bigint, boolean), public.save_chronicle_note(uuid, uuid, text),
  public.save_chronicle_fact(uuid, uuid, bigint, jsonb), public.delete_chronicle_fact(uuid, uuid, bigint),
  public.list_chronicle_history(uuid, text, uuid), public.list_chronicle_person_history(uuid, uuid),
  public.restore_chronicle_revision(uuid, bigint)
  from public, anon;
grant execute on function public.get_chronicles(uuid),
  public.save_chronicle_episode(uuid, uuid, bigint, jsonb), public.delete_chronicle_episode(uuid, uuid, bigint),
  public.save_chronicle_person(uuid, uuid, bigint, jsonb),
  public.archive_chronicle_person(uuid, uuid, bigint, boolean), public.save_chronicle_note(uuid, uuid, text),
  public.save_chronicle_fact(uuid, uuid, bigint, jsonb), public.delete_chronicle_fact(uuid, uuid, bigint),
  public.list_chronicle_history(uuid, text, uuid), public.list_chronicle_person_history(uuid, uuid),
  public.restore_chronicle_revision(uuid, bigint)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.check_text(text,integer,boolean)') is null
        or to_regprocedure('pre_private.my_module_campaign_ids(text)') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null then
      raise exception 'Incomplete PRE chronicles prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account also clears them as an author of chronicle rows and history, in
-- production and in PRE (where the shared Auth user is not deleted).
do $deletion$
declare env text; fn regprocedure; def text; anchor text; priv text;
begin
  foreach env in array array['public', 'pre'] loop
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null or to_regclass(env || '.chronicle_people') is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.chronicle_revisions') > 0 then continue; end if;
    priv := case env when 'public' then 'private' else 'pre_private' end;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.chronicle_revisions set author = null where author = viewer; '
      'update %1$s.chronicle_notes set updated_by = null where updated_by = viewer; '
      'update %2$s.chronicle_episodes set created_by = null where created_by = viewer; '
      'update %2$s.chronicle_episodes set updated_by = null where updated_by = viewer; '
      'update %2$s.chronicle_people set created_by = null where created_by = viewer; '
      'update %2$s.chronicle_people set updated_by = null where updated_by = viewer; '
      'update %2$s.chronicle_facts set created_by = null where created_by = viewer; '
      'update %2$s.chronicle_facts set updated_by = null where updated_by = viewer; %3$s',
      priv, env, anchor));
  end loop;
end;
$deletion$;

-- Realtime follows the secret-free signal in both environments.
do $$
declare env text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach env in array array['public', 'pre'] loop
    if to_regclass(format('%I.chronicle_signals', env)) is not null and not exists (
        select 1 from pg_publication_tables where pubname = 'supabase_realtime'
          and schemaname = env and tablename = 'chronicle_signals') then
      execute format('alter publication supabase_realtime add table %I.chronicle_signals', env);
    end if;
  end loop;
end;
$$;
