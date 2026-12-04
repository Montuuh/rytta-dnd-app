-- RYT-214 / RYT-215: Crónicas Hilos, the map of threads (ADR 065, docs/chronicles-design.md sections
-- 4 and 7).
--
-- What. The map of a campaign's chronicle as small elements, each written on its own with a
-- revision check:
--   - thread kinds (name, colour, stroke, width, arrow, icon), campaign data the whole table edits;
--     seven suggested kinds are created the first time the map is read (H11 A), in the reader's
--     language;
--   - threads between two people of the cast (kind, motive, certainty, valid from one episode until
--     another, exclusive, an album picture, DM only);
--   - sticky notes on a person, on a thread or loose (colour, text, album picture, folded, DM only);
--   - zones (named colour frames);
--   - open plot threads (a line of text, its people, opened at an episode and closed at another,
--     DM only);
--   - the position of each person on the map. A person without a position waits in the row at the
--     foot of the map (H4 B).
-- Threads, kinds, notes, zones and plot threads keep their history in private.chronicle_revisions,
-- like the cast, and are restored through the same rules as a save. Positions are not history:
-- they carry a revision for concurrent moves and undo sends the inverse move.
--
-- Data. public.chronicle_thread_kinds, public.chronicle_threads, public.chronicle_stickies,
-- public.chronicle_zones, public.chronicle_plots and public.chronicle_positions, plus
-- private.chronicle_map_state (when the suggested kinds were created). None has a client grant:
-- every read and write goes through security definer functions with search_path ''.
--
-- Actor matrix (the RYT-213 gate: the DM, or an active member while the DM has 'chronicles' in the
-- campaign's player modules).
--   anon: no table access, no function execution.
--   outsider, inactive member, DM of another campaign: every RPC raises Forbidden.
--   Player: get_chronicle_map returns kinds, zones, positions of visible people, and the threads,
--     notes and plot threads that are not DM only, whose people are not DM only and (for a note) whose
--     thread is not hidden. A picture the DM keeps to themself is left out of a Player's element.
--     The Player creates, edits, moves, deletes and restores all of those, and kinds and zones. A
--     Player can never set dm_only, reference a DM-only person or picture, or touch a hidden
--     element (Forbidden or Unavailable); saving an element keeps what the DM hid in it.
--   DM (also through admin access): everything, whatever the module switch says.
--
-- Writes. Every save carries the element's revision; a stale one raises 'Stale revision'. Creation
-- is idempotent on the client-generated id. Deleting a kind that threads the caller can see use
-- needs the kind they move to ('Kind in use' otherwise); hidden threads follow them, or go to the
-- first other kind, so a Player learns nothing about them. The last kind cannot be deleted.
-- Deleting a hidden thread keeps its notes hidden, for good; deleting a kind moves hidden threads
-- too (kinds are table data). Hiding a person (or a thread) also hides the history of the threads
-- and notes that name them. Limits per campaign: 40 kinds, 3000 threads, 500 notes, 60 zones, 200
-- plot threads (a Player names up to 12 people, 30 in all); a move carries at most 500 people.
-- Text is plain; clients never render it as HTML. Coordinates are finite and within ±100000.
--
-- Account deletion. Authors are references to auth.users with on delete set null; in PRE,
-- delete_my_account clears them too.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing existing is deleted or rewritten except four history functions
-- (chronicle_log, chronicle_element_visible, list_chronicle_history, restore_chronicle_revision),
-- which keep their RYT-213 behaviour for the cast, and the revision kinds check. To undo: drop the
-- new functions and tables and restore those four functions and the check from 20270110120000.
do $migration$
declare ddl text := $ddl$
create table if not exists private.chronicle_map_state (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  seeded_at timestamptz not null default now()
);
alter table private.chronicle_map_state enable row level security;
revoke all on private.chronicle_map_state from public, anon, authenticated;

create table if not exists public.chronicle_thread_kinds (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40 and name = btrim(name)),
  colour text not null check (colour ~ '^#[0-9a-f]{6}$'),
  stroke text not null check (stroke in ('solid', 'dashed', 'dotted', 'double')),
  width smallint not null check (width between 1 and 3),
  arrow text not null check (arrow in ('none', 'end', 'both')),
  icon text check (icon in ('heart', 'swords', 'shield', 'crown', 'skull', 'eye', 'scroll', 'link',
    'handshake', 'flame', 'star', 'key')),
  position smallint not null default 0 check (position between 0 and 999),
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, id)
);
create unique index if not exists chronicle_thread_kinds_name
  on public.chronicle_thread_kinds (campaign_id, lower(name));
create index if not exists chronicle_thread_kinds_created_by on public.chronicle_thread_kinds (created_by);
create index if not exists chronicle_thread_kinds_updated_by on public.chronicle_thread_kinds (updated_by);
alter table public.chronicle_thread_kinds enable row level security;
revoke all on public.chronicle_thread_kinds from public, anon, authenticated;
comment on table public.chronicle_thread_kinds is
  'RYT-214 thread kinds of a chronicle map. No client grants: map RPCs only.';

create table if not exists public.chronicle_threads (
  id uuid primary key,
  campaign_id uuid not null,
  from_person uuid not null,
  to_person uuid not null,
  kind_id uuid not null,
  motive text not null default '' check (char_length(motive) <= 140),
  certainty text not null default 'confirmed' check (certainty in ('confirmed', 'suspected', 'rumour')),
  from_episode smallint not null check (from_episode between 1 and 999),
  until_episode smallint check (until_episode between 2 and 1000),
  picture_id uuid,
  dm_only boolean not null default false,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, id),
  foreign key (campaign_id, from_person) references public.chronicle_people (campaign_id, id) on delete cascade,
  foreign key (campaign_id, to_person) references public.chronicle_people (campaign_id, id) on delete cascade,
  foreign key (campaign_id, kind_id) references public.chronicle_thread_kinds (campaign_id, id),
  foreign key (campaign_id, picture_id) references public.chronicle_pictures (campaign_id, id)
    on delete set null (picture_id),
  check (from_person <> to_person),
  check (until_episode is null or until_episode > from_episode)
);
create index if not exists chronicle_threads_campaign on public.chronicle_threads (campaign_id, from_episode);
create index if not exists chronicle_threads_from on public.chronicle_threads (campaign_id, from_person);
create index if not exists chronicle_threads_to on public.chronicle_threads (campaign_id, to_person);
create index if not exists chronicle_threads_kind on public.chronicle_threads (campaign_id, kind_id);
create index if not exists chronicle_threads_picture on public.chronicle_threads (campaign_id, picture_id);
create index if not exists chronicle_threads_created_by on public.chronicle_threads (created_by);
create index if not exists chronicle_threads_updated_by on public.chronicle_threads (updated_by);
alter table public.chronicle_threads enable row level security;
revoke all on public.chronicle_threads from public, anon, authenticated;
comment on table public.chronicle_threads is
  'RYT-214 threads between two people; hidden ones never reach Players. No client grants.';

create table if not exists public.chronicle_stickies (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  person_id uuid,
  thread_id uuid,
  x real not null check (x between -100000 and 100000),
  y real not null check (y between -100000 and 100000),
  colour text not null check (colour in ('yellow', 'pink', 'blue', 'green')),
  body text not null check (char_length(body) between 1 and 280),
  picture_id uuid,
  folded boolean not null default false,
  dm_only boolean not null default false,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campaign_id, person_id) references public.chronicle_people (campaign_id, id) on delete cascade,
  foreign key (campaign_id, thread_id) references public.chronicle_threads (campaign_id, id)
    on delete set null (thread_id),
  foreign key (campaign_id, picture_id) references public.chronicle_pictures (campaign_id, id)
    on delete set null (picture_id),
  check (person_id is null or thread_id is null)
);
create index if not exists chronicle_stickies_campaign on public.chronicle_stickies (campaign_id);
create index if not exists chronicle_stickies_person on public.chronicle_stickies (campaign_id, person_id);
create index if not exists chronicle_stickies_thread on public.chronicle_stickies (campaign_id, thread_id);
create index if not exists chronicle_stickies_picture on public.chronicle_stickies (campaign_id, picture_id);
create index if not exists chronicle_stickies_created_by on public.chronicle_stickies (created_by);
create index if not exists chronicle_stickies_updated_by on public.chronicle_stickies (updated_by);
alter table public.chronicle_stickies enable row level security;
revoke all on public.chronicle_stickies from public, anon, authenticated;
comment on table public.chronicle_stickies is
  'RYT-214 sticky notes on the map; hidden ones never reach Players. No client grants.';

create table if not exists public.chronicle_zones (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60 and name = btrim(name)),
  colour text not null check (colour ~ '^#[0-9a-f]{6}$'),
  x real not null check (x between -100000 and 100000),
  y real not null check (y between -100000 and 100000),
  width real not null check (width between 80 and 20000),
  height real not null check (height between 80 and 20000),
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chronicle_zones_campaign on public.chronicle_zones (campaign_id);
create index if not exists chronicle_zones_created_by on public.chronicle_zones (created_by);
create index if not exists chronicle_zones_updated_by on public.chronicle_zones (updated_by);
alter table public.chronicle_zones enable row level security;
revoke all on public.chronicle_zones from public, anon, authenticated;
comment on table public.chronicle_zones is 'RYT-214 named colour frames on the map. No client grants.';

create table if not exists public.chronicle_plots (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 200 and body = btrim(body)),
  people uuid[] not null default '{}' check (cardinality(people) <= 30),
  from_episode smallint not null check (from_episode between 1 and 999),
  closed_episode smallint check (closed_episode between 1 and 999),
  x real not null check (x between -100000 and 100000),
  y real not null check (y between -100000 and 100000),
  dm_only boolean not null default false,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closed_episode is null or closed_episode >= from_episode)
);
create index if not exists chronicle_plots_campaign on public.chronicle_plots (campaign_id);
create index if not exists chronicle_plots_created_by on public.chronicle_plots (created_by);
create index if not exists chronicle_plots_updated_by on public.chronicle_plots (updated_by);
alter table public.chronicle_plots enable row level security;
revoke all on public.chronicle_plots from public, anon, authenticated;
comment on table public.chronicle_plots is
  'RYT-214 open plot threads on the map; hidden ones never reach Players. No client grants.';

create table if not exists public.chronicle_positions (
  person_id uuid primary key,
  campaign_id uuid not null,
  x real not null check (x between -100000 and 100000),
  y real not null check (y between -100000 and 100000),
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (campaign_id, person_id) references public.chronicle_people (campaign_id, id) on delete cascade
);
create index if not exists chronicle_positions_campaign on public.chronicle_positions (campaign_id, person_id);
create index if not exists chronicle_positions_updated_by on public.chronicle_positions (updated_by);
alter table public.chronicle_positions enable row level security;
revoke all on public.chronicle_positions from public, anon, authenticated;
comment on table public.chronicle_positions is
  'RYT-214 where each person sits on the map; DM-only people stay hidden. No client grants.';

alter table private.chronicle_revisions drop constraint if exists chronicle_revisions_element_kind_check;
alter table private.chronicle_revisions add constraint chronicle_revisions_element_kind_check
  check (element_kind in ('episode', 'person', 'fact', 'note', 'kind', 'thread', 'sticky', 'zone', 'plot'));

/** RYT-213's log, extended: hiding a person also hides the history of the threads and notes that
    name them (and of the notes on those threads); hiding a thread hides its notes' history. */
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
         or (kind = 'person' and r.element_kind in ('fact', 'sticky')
           and r.snapshot->>'person_id' = element::text)
         or (kind = 'person' and r.element_kind = 'thread'
           and element::text in (r.snapshot->>'from_person', r.snapshot->>'to_person'))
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

/** A finite map coordinate within ±100000. */
create or replace function private.chronicle_coordinate(value jsonb, low numeric, high numeric) returns real
language plpgsql immutable set search_path = '' as $fn$
declare n numeric;
begin
  if jsonb_typeof(value) is distinct from 'number' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  n := (value #>> '{}')::numeric;
  if n < low or n > high then raise exception 'Invalid request' using errcode = '22023'; end if;
  return round(n, 1)::real;
end;
$fn$;

/** An optional uuid: JSON null or missing is null. */
create or replace function private.chronicle_optional_uuid(value jsonb) returns uuid
language plpgsql immutable set search_path = '' as $fn$
begin
  if value is null or jsonb_typeof(value) = 'null' then return null; end if;
  return private.chronicle_uuid(value);
end;
$fn$;

/** A picture's link fields when the viewer may see it. */
create or replace function private.chronicle_picture_ref(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('id', pic.id, 'thumb_path', pic.thumb_path, 'full_path', pic.full_path,
      'caption', pic.caption, 'removed', pic.removed_at is not null)
    from public.chronicle_pictures pic where pic.id = target and (dm or not pic.dm_only));
end;
$fn$;

/** The picture a save may use: a visible one of the campaign; a Player keeps one the DM hid. */
create or replace function private.chronicle_picture_pick(target_campaign uuid, value jsonb, kept uuid,
  dm boolean) returns uuid
language plpgsql stable security definer set search_path = '' as $fn$
declare chosen uuid := private.chronicle_optional_uuid(value);
begin
  if not dm and kept is not null and exists (select 1 from public.chronicle_pictures pic
      where pic.id = kept and pic.dm_only) then return kept; end if;
  if chosen is null or chosen = kept then return chosen; end if;
  if not exists (select 1 from public.chronicle_pictures pic where pic.id = chosen
      and pic.campaign_id = target_campaign and (dm or not pic.dm_only)) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return chosen;
end;
$fn$;

/** Whether a person is visible to the viewer. */
create or replace function private.chronicle_person_visible(target_campaign uuid, target uuid, dm boolean)
returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return exists (select 1 from public.chronicle_people p
    where p.id = target and p.campaign_id = target_campaign and (dm or not p.dm_only));
end;
$fn$;

/** Whether a thread is hidden from Players: DM only, or one of its people is. */
create or replace function private.chronicle_thread_secret(target uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return coalesce((select t.dm_only or exists (select 1 from public.chronicle_people p
      where p.id in (t.from_person, t.to_person) and p.dm_only)
    from public.chronicle_threads t where t.id = target), false);
end;
$fn$;

/** Whether a note is hidden from Players: DM only, or its person or thread is hidden. */
create or replace function private.chronicle_sticky_secret(target uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return coalesce((select s.dm_only
      or exists (select 1 from public.chronicle_people p where p.id = s.person_id and p.dm_only)
      or (s.thread_id is not null and private.chronicle_thread_secret(s.thread_id))
    from public.chronicle_stickies s where s.id = target), false);
end;
$fn$;

create or replace function private.chronicle_kind_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('name', k.name, 'colour', k.colour, 'stroke', k.stroke,
      'width', k.width, 'arrow', k.arrow, 'icon', k.icon, 'position', k.position)
    from public.chronicle_thread_kinds k where k.id = target);
end;
$fn$;

create or replace function private.chronicle_kind_json(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_kind_snapshot(k.id) || jsonb_build_object('id', k.id,
      'revision', k.revision, 'updated_at', k.updated_at, 'updated_by', private.chronicle_author(k.updated_by))
    from public.chronicle_thread_kinds k where k.id = target);
end;
$fn$;

create or replace function private.chronicle_thread_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('from_person', t.from_person, 'to_person', t.to_person,
      'kind_id', t.kind_id, 'motive', t.motive, 'certainty', t.certainty, 'from_episode', t.from_episode,
      'until_episode', t.until_episode, 'picture_id', t.picture_id, 'dm_only', t.dm_only)
    from public.chronicle_threads t where t.id = target);
end;
$fn$;

create or replace function private.chronicle_thread_json(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_thread_snapshot(t.id) - 'picture_id' || jsonb_build_object('id', t.id,
      'picture', private.chronicle_picture_ref(t.picture_id, dm), 'revision', t.revision,
      'created_at', t.created_at, 'updated_at', t.updated_at,
      'created_by', private.chronicle_author(t.created_by), 'updated_by', private.chronicle_author(t.updated_by))
    from public.chronicle_threads t where t.id = target and (dm or not private.chronicle_thread_secret(t.id)));
end;
$fn$;

create or replace function private.chronicle_sticky_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('person_id', s.person_id, 'thread_id', s.thread_id, 'x', s.x, 'y', s.y,
      'colour', s.colour, 'body', s.body, 'picture_id', s.picture_id, 'folded', s.folded, 'dm_only', s.dm_only)
    from public.chronicle_stickies s where s.id = target);
end;
$fn$;

create or replace function private.chronicle_sticky_json(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_sticky_snapshot(s.id) - 'picture_id' || jsonb_build_object('id', s.id,
      'picture', private.chronicle_picture_ref(s.picture_id, dm), 'revision', s.revision,
      'updated_at', s.updated_at, 'updated_by', private.chronicle_author(s.updated_by))
    from public.chronicle_stickies s where s.id = target and (dm or not private.chronicle_sticky_secret(s.id)));
end;
$fn$;

create or replace function private.chronicle_zone_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('name', z.name, 'colour', z.colour, 'x', z.x, 'y', z.y,
      'width', z.width, 'height', z.height)
    from public.chronicle_zones z where z.id = target);
end;
$fn$;

create or replace function private.chronicle_zone_json(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_zone_snapshot(z.id) || jsonb_build_object('id', z.id,
      'revision', z.revision, 'updated_at', z.updated_at, 'updated_by', private.chronicle_author(z.updated_by))
    from public.chronicle_zones z where z.id = target);
end;
$fn$;

create or replace function private.chronicle_plot_snapshot(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('body', p.body, 'people', to_jsonb(p.people),
      'from_episode', p.from_episode, 'closed_episode', p.closed_episode, 'x', p.x, 'y', p.y,
      'dm_only', p.dm_only)
    from public.chronicle_plots p where p.id = target);
end;
$fn$;

/** A plot thread as the viewer may read it: people hidden from Players are left out. */
create or replace function private.chronicle_plot_json(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_plot_snapshot(p.id) || jsonb_build_object('id', p.id,
      'people', coalesce((select jsonb_agg(x order by x) from unnest(p.people) x
        where dm or not exists (select 1 from public.chronicle_people c where c.id = x and c.dm_only)),
        '[]'::jsonb),
      'revision', p.revision, 'updated_at', p.updated_at, 'updated_by', private.chronicle_author(p.updated_by))
    from public.chronicle_plots p where p.id = target and (dm or not p.dm_only));
end;
$fn$;

create or replace function private.chronicle_position_json(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('person_id', p.person_id, 'x', p.x, 'y', p.y, 'revision', p.revision,
      'updated_at', p.updated_at, 'updated_by', private.chronicle_author(p.updated_by))
    from public.chronicle_positions p where p.person_id = target);
end;
$fn$;

/** Creates the seven suggested kinds once per campaign, named in the reader's language. */
create or replace function private.chronicle_seed_kinds(target_campaign uuid, locale text) returns void
language plpgsql security definer set search_path = '' as $fn$
declare english boolean := locale = 'en'; seeded record;
begin
  if exists (select 1 from private.chronicle_map_state m where m.campaign_id = target_campaign) then
    return; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  insert into private.chronicle_map_state (campaign_id) values (target_campaign)
    on conflict (campaign_id) do nothing;
  if not found then return; end if;
  if exists (select 1 from public.chronicle_thread_kinds k where k.campaign_id = target_campaign) then
    return; end if;
  for seeded in insert into public.chronicle_thread_kinds (id, campaign_id, name, colour, stroke, width, arrow,
      icon, position, created_by, updated_by)
  select gen_random_uuid(), target_campaign, case when english then s.en else s.es end, s.colour, s.stroke,
      s.width, s.arrow, s.icon, s.position, (select auth.uid()), (select auth.uid())
    from (values
      ('Familia', 'Family', '#9fd0a8', 'solid', 2, 'none', 'link', 0),
      ('Amor', 'Love', '#f08aa8', 'solid', 2, 'end', 'heart', 1),
      ('Alianza', 'Alliance', '#8fb6f0', 'solid', 2, 'both', 'handshake', 2),
      ('Enemistad', 'Enmity', '#f0705a', 'solid', 3, 'end', 'swords', 3),
      ('Pacto o deuda', 'Pact or debt', '#e8c46a', 'double', 2, 'none', 'scroll', 4),
      ('Trama', 'Plot', '#c3a8ee', 'dotted', 2, 'end', 'eye', 5),
      ('Opinión', 'Opinion', '#cbb699', 'dashed', 1, 'end', null, 6)
    ) as s(es, en, colour, stroke, width, arrow, icon, position)
  returning id loop
    perform private.chronicle_log(target_campaign, 'kind', seeded.id, 'create', false,
      private.chronicle_kind_snapshot(seeded.id), false);
  end loop;
end;
$fn$;

/** The campaign's map as the caller may read it. The first read creates the suggested kinds. */
create or replace function public.get_chronicle_map(target_campaign uuid, locale text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  perform private.chronicle_seed_kinds(target_campaign, case when locale = 'en' then 'en' else 'es' end);
  return jsonb_build_object('dm', dm,
    'revision', coalesce((select s.revision from public.chronicle_signals s
      where s.campaign_id = target_campaign), 0),
    'kinds', coalesce((select jsonb_agg(private.chronicle_kind_json(k.id) order by k.position, k.name)
      from public.chronicle_thread_kinds k where k.campaign_id = target_campaign), '[]'::jsonb),
    'threads', coalesce((select jsonb_agg(private.chronicle_thread_json(t.id, dm) order by t.from_episode, t.id)
      from public.chronicle_threads t where t.campaign_id = target_campaign
        and (dm or not private.chronicle_thread_secret(t.id))), '[]'::jsonb),
    'stickies', coalesce((select jsonb_agg(private.chronicle_sticky_json(s.id, dm) order by s.created_at, s.id)
      from public.chronicle_stickies s where s.campaign_id = target_campaign
        and (dm or not private.chronicle_sticky_secret(s.id))), '[]'::jsonb),
    'zones', coalesce((select jsonb_agg(private.chronicle_zone_json(z.id) order by z.created_at, z.id)
      from public.chronicle_zones z where z.campaign_id = target_campaign), '[]'::jsonb),
    'plots', coalesce((select jsonb_agg(private.chronicle_plot_json(p.id, dm) order by p.from_episode, p.id)
      from public.chronicle_plots p where p.campaign_id = target_campaign and (dm or not p.dm_only)), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(private.chronicle_position_json(p.person_id) order by p.person_id)
      from public.chronicle_positions p where p.campaign_id = target_campaign
        and private.chronicle_person_visible(target_campaign, p.person_id, dm)), '[]'::jsonb));
end;
$fn$;

/** Creates or edits a thread kind. Any writer; names are unique in the campaign, ignoring case. */
create or replace function public.save_chronicle_kind(target_campaign uuid, target_kind uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_thread_kinds;
  new_name text; new_colour text; new_stroke text; new_width smallint; new_arrow text; new_icon text;
  new_position smallint;
begin
  if target_kind is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'width') is distinct from 'number'
      or jsonb_typeof(payload->'position') is distinct from 'number' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_name := private.check_text(payload->>'name', 40, false);
  new_colour := payload->>'colour';
  if new_colour is null or new_colour !~ '^#[0-9a-f]{6}$' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_stroke := payload->>'stroke';
  if new_stroke is null or new_stroke not in ('solid', 'dashed', 'dotted', 'double') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if (payload->>'width') not in ('1', '2', '3') then raise exception 'Invalid request' using errcode = '22023'; end if;
  new_width := (payload->>'width')::smallint;
  new_arrow := payload->>'arrow';
  if new_arrow is null or new_arrow not in ('none', 'end', 'both') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_icon := case when jsonb_typeof(payload->'icon') = 'string' then payload->>'icon' end;
  if payload->'icon' is not null and jsonb_typeof(payload->'icon') not in ('string', 'null') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if new_icon is not null and new_icon not in ('heart', 'swords', 'shield', 'crown', 'skull', 'eye', 'scroll',
      'link', 'handshake', 'flame', 'star', 'key') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_position := private.chronicle_coordinate(payload->'position', 0, 999)::smallint;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_thread_kinds k where k.id = target_kind for update;
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if exists (select 1 from public.chronicle_thread_kinds k where k.campaign_id = target_campaign
      and lower(k.name) = lower(new_name) and k.id <> target_kind) then
    raise exception 'Name taken' using errcode = 'P0001'; end if;
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_thread_kinds k where k.campaign_id = target_campaign) >= 40 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_thread_kinds (id, campaign_id, name, colour, stroke, width, arrow, icon,
        position, created_by, updated_by)
      values (target_kind, target_campaign, new_name, new_colour, new_stroke, new_width, new_arrow, new_icon,
        new_position, (select auth.uid()), (select auth.uid()));
    perform private.chronicle_log(target_campaign, 'kind', target_kind, 'create', false,
      private.chronicle_kind_snapshot(target_kind), false);
  else
    if expected_revision is null then
      if current.revision = 1 and current.name = new_name and current.colour = new_colour
          and current.stroke = new_stroke and current.width = new_width and current.arrow = new_arrow
          and current.icon is not distinct from new_icon and current.position = new_position then
        return private.chronicle_kind_json(target_kind); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_thread_kinds k set name = new_name, colour = new_colour, stroke = new_stroke,
        width = new_width, arrow = new_arrow, icon = new_icon, position = new_position,
        revision = k.revision + 1, updated_by = (select auth.uid()), updated_at = now()
      where k.id = target_kind;
    perform private.chronicle_log(target_campaign, 'kind', target_kind, 'update', false,
      private.chronicle_kind_snapshot(target_kind), false);
  end if;
  return private.chronicle_kind_json(target_kind);
end;
$fn$;

/** Deletes a kind. Threads that use it move to move_to first; without one, 'Kind in use'. */
create or replace function public.delete_chronicle_kind(target_campaign uuid, target_kind uuid,
  expected_revision bigint, move_to uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_thread_kinds;
  thread record; snap jsonb; secret boolean;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_thread_kinds k
    where k.id = target_kind and k.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_kind, 'deleted', true); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if move_to is not null and (move_to = target_kind or not exists (select 1
      from public.chronicle_thread_kinds k where k.id = move_to and k.campaign_id = target_campaign)) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  -- The map always keeps one kind, so threads can always move.
  if not exists (select 1 from public.chronicle_thread_kinds k
      where k.campaign_id = target_campaign and k.id <> target_kind) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  -- In use means used by a thread the caller can see. Hidden threads go where the visible ones go,
  -- or (when none is visible) to the first other kind, so a Player learns nothing about them.
  if exists (select 1 from public.chronicle_threads t where t.kind_id = target_kind
      and (dm or not private.chronicle_thread_secret(t.id))) and move_to is null then
    raise exception 'Kind in use' using errcode = 'P0001'; end if;
  if exists (select 1 from public.chronicle_threads t where t.kind_id = target_kind) then
    move_to := coalesce(move_to, (select k.id from public.chronicle_thread_kinds k
      where k.campaign_id = target_campaign and k.id <> target_kind order by k.position, k.name, k.id limit 1));
    for thread in select t.id from public.chronicle_threads t where t.kind_id = target_kind for update loop
      secret := private.chronicle_thread_secret(thread.id);
      update public.chronicle_threads t set kind_id = move_to, revision = t.revision + 1,
          updated_by = (select auth.uid()), updated_at = now()
        where t.id = thread.id;
      perform private.chronicle_log(target_campaign, 'thread', thread.id, 'update', secret,
        private.chronicle_thread_snapshot(thread.id), secret);
    end loop;
  end if;
  snap := private.chronicle_kind_snapshot(target_kind);
  delete from public.chronicle_thread_kinds k where k.id = target_kind;
  perform private.chronicle_log(target_campaign, 'kind', target_kind, 'delete', false, snap, false);
  return jsonb_build_object('id', target_kind, 'deleted', true);
end;
$fn$;

/** Creates or edits a thread between two people. Players never reach hidden people or threads. */
create or replace function public.save_chronicle_thread(target_campaign uuid, target_thread uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_threads;
  new_from uuid; new_to uuid; new_kind uuid; new_motive text; new_certainty text;
  new_start smallint; new_until smallint; new_picture uuid; new_secret boolean;
  was_secret boolean := false; now_secret boolean;
begin
  if target_thread is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_from := private.chronicle_uuid(payload->'from_person');
  new_to := private.chronicle_uuid(payload->'to_person');
  new_kind := private.chronicle_uuid(payload->'kind_id');
  if new_from = new_to then raise exception 'Invalid request' using errcode = '22023'; end if;
  new_motive := private.check_text(payload->>'motive', 140, true);
  new_certainty := coalesce(payload->>'certainty', 'confirmed');
  if new_certainty not in ('confirmed', 'suspected', 'rumour') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_start := private.chronicle_episode_number(payload->'from_episode', false);
  new_until := private.chronicle_episode_number(payload->'until_episode', true);
  if new_start > 999 or (new_until is not null and new_until <= new_start) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_secret := (payload->>'dm_only')::boolean;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_threads t where t.id = target_thread for update;
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if found then was_secret := private.chronicle_thread_secret(target_thread); end if;
  if was_secret and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if new_secret and not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if not private.chronicle_person_visible(target_campaign, new_from, dm)
      or not private.chronicle_person_visible(target_campaign, new_to, dm)
      or not exists (select 1 from public.chronicle_thread_kinds k
        where k.id = new_kind and k.campaign_id = target_campaign) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  new_picture := private.chronicle_picture_pick(target_campaign, payload->'picture_id',
    case when found then current.picture_id end, dm);
  now_secret := new_secret or exists (select 1 from public.chronicle_people p
    where p.id in (new_from, new_to) and p.dm_only);
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_threads t where t.campaign_id = target_campaign) >= 3000 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_threads (id, campaign_id, from_person, to_person, kind_id, motive, certainty,
        from_episode, until_episode, picture_id, dm_only, created_by, updated_by)
      values (target_thread, target_campaign, new_from, new_to, new_kind, new_motive, new_certainty,
        new_start, new_until, new_picture, new_secret, (select auth.uid()), (select auth.uid()));
    perform private.chronicle_log(target_campaign, 'thread', target_thread, 'create', now_secret,
      private.chronicle_thread_snapshot(target_thread), now_secret);
  else
    if expected_revision is null then
      if current.revision = 1 and current.from_person = new_from and current.to_person = new_to
          and current.kind_id = new_kind and current.motive = new_motive and current.certainty = new_certainty
          and current.from_episode = new_start and current.until_episode is not distinct from new_until
          and current.picture_id is not distinct from new_picture and current.dm_only = new_secret then
        return private.chronicle_thread_json(target_thread, dm); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_threads t set from_person = new_from, to_person = new_to, kind_id = new_kind,
        motive = new_motive, certainty = new_certainty, from_episode = new_start, until_episode = new_until,
        picture_id = new_picture, dm_only = new_secret, revision = t.revision + 1,
        updated_by = (select auth.uid()), updated_at = now()
      where t.id = target_thread;
    perform private.chronicle_log(target_campaign, 'thread', target_thread, 'update', now_secret,
      private.chronicle_thread_snapshot(target_thread), was_secret);
  end if;
  return private.chronicle_thread_json(target_thread, dm);
end;
$fn$;

/** Deletes a thread; it stays in the history and can be restored. Its notes become loose. */
create or replace function public.delete_chronicle_thread(target_campaign uuid, target_thread uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_threads;
  secret boolean; snap jsonb; note record;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_threads t
    where t.id = target_thread and t.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_thread, 'deleted', true); end if;
  secret := private.chronicle_thread_secret(target_thread);
  if secret and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  snap := private.chronicle_thread_snapshot(target_thread);
  -- Its notes become loose; those the thread hid stay hidden.
  if secret then
    for note in select s.id from public.chronicle_stickies s
        where s.thread_id = target_thread and not s.dm_only for update loop
      update public.chronicle_stickies s set dm_only = true, revision = s.revision + 1,
          updated_by = (select auth.uid()), updated_at = now()
        where s.id = note.id;
      perform private.chronicle_log(target_campaign, 'sticky', note.id, 'update', true,
        private.chronicle_sticky_snapshot(note.id) || jsonb_build_object('thread_id', null), true);
    end loop;
  end if;
  delete from public.chronicle_threads t where t.id = target_thread;
  perform private.chronicle_log(target_campaign, 'thread', target_thread, 'delete', secret, snap, secret);
  return jsonb_build_object('id', target_thread, 'deleted', true);
end;
$fn$;

/** Creates or edits a sticky note: on a person, on a thread or loose. */
create or replace function public.save_chronicle_sticky(target_campaign uuid, target_sticky uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_stickies;
  new_person uuid; new_thread uuid; new_x real; new_y real; new_colour text; new_body text;
  new_picture uuid; new_folded boolean; new_secret boolean; was_secret boolean := false; now_secret boolean;
begin
  if target_sticky is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean'
      or jsonb_typeof(payload->'folded') is distinct from 'boolean' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_person := private.chronicle_optional_uuid(payload->'person_id');
  new_thread := private.chronicle_optional_uuid(payload->'thread_id');
  if new_person is not null and new_thread is not null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_x := private.chronicle_coordinate(payload->'x', -100000, 100000);
  new_y := private.chronicle_coordinate(payload->'y', -100000, 100000);
  new_colour := payload->>'colour';
  if new_colour is null or new_colour not in ('yellow', 'pink', 'blue', 'green') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_body := private.check_text(payload->>'body', 280, false);
  new_folded := (payload->>'folded')::boolean;
  new_secret := (payload->>'dm_only')::boolean;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_stickies s where s.id = target_sticky for update;
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if found then was_secret := private.chronicle_sticky_secret(target_sticky); end if;
  if was_secret and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if new_secret and not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if (new_person is not null and not private.chronicle_person_visible(target_campaign, new_person, dm))
      or (new_thread is not null and (not exists (select 1 from public.chronicle_threads t
        where t.id = new_thread and t.campaign_id = target_campaign)
        or (not dm and private.chronicle_thread_secret(new_thread)))) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  new_picture := private.chronicle_picture_pick(target_campaign, payload->'picture_id',
    case when found then current.picture_id end, dm);
  now_secret := new_secret
    or exists (select 1 from public.chronicle_people p where p.id = new_person and p.dm_only)
    or (new_thread is not null and private.chronicle_thread_secret(new_thread));
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_stickies s where s.campaign_id = target_campaign) >= 500 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_stickies (id, campaign_id, person_id, thread_id, x, y, colour, body,
        picture_id, folded, dm_only, created_by, updated_by)
      values (target_sticky, target_campaign, new_person, new_thread, new_x, new_y, new_colour, new_body,
        new_picture, new_folded, new_secret, (select auth.uid()), (select auth.uid()));
    perform private.chronicle_log(target_campaign, 'sticky', target_sticky, 'create', now_secret,
      private.chronicle_sticky_snapshot(target_sticky), now_secret);
  else
    if expected_revision is null then
      if current.revision = 1 and current.person_id is not distinct from new_person
          and current.thread_id is not distinct from new_thread and current.x = new_x and current.y = new_y
          and current.colour = new_colour and current.body = new_body
          and current.picture_id is not distinct from new_picture and current.folded = new_folded
          and current.dm_only = new_secret then
        return private.chronicle_sticky_json(target_sticky, dm); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_stickies s set person_id = new_person, thread_id = new_thread, x = new_x, y = new_y,
        colour = new_colour, body = new_body, picture_id = new_picture, folded = new_folded,
        dm_only = new_secret, revision = s.revision + 1, updated_by = (select auth.uid()), updated_at = now()
      where s.id = target_sticky;
    perform private.chronicle_log(target_campaign, 'sticky', target_sticky, 'update', now_secret,
      private.chronicle_sticky_snapshot(target_sticky), was_secret);
  end if;
  return private.chronicle_sticky_json(target_sticky, dm);
end;
$fn$;

create or replace function public.delete_chronicle_sticky(target_campaign uuid, target_sticky uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_stickies;
  secret boolean; snap jsonb;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_stickies s
    where s.id = target_sticky and s.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_sticky, 'deleted', true); end if;
  secret := private.chronicle_sticky_secret(target_sticky);
  if secret and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  snap := private.chronicle_sticky_snapshot(target_sticky);
  delete from public.chronicle_stickies s where s.id = target_sticky;
  perform private.chronicle_log(target_campaign, 'sticky', target_sticky, 'delete', secret, snap, secret);
  return jsonb_build_object('id', target_sticky, 'deleted', true);
end;
$fn$;

/** Creates or edits a zone. Any writer. */
create or replace function public.save_chronicle_zone(target_campaign uuid, target_zone uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_zones;
  new_name text; new_colour text; new_x real; new_y real; new_w real; new_h real;
begin
  if target_zone is null or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_name := private.check_text(payload->>'name', 60, false);
  new_colour := payload->>'colour';
  if new_colour is null or new_colour !~ '^#[0-9a-f]{6}$' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_x := private.chronicle_coordinate(payload->'x', -100000, 100000);
  new_y := private.chronicle_coordinate(payload->'y', -100000, 100000);
  new_w := private.chronicle_coordinate(payload->'width', 80, 20000);
  new_h := private.chronicle_coordinate(payload->'height', 80, 20000);

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_zones z where z.id = target_zone for update;
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_zones z where z.campaign_id = target_campaign) >= 60 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_zones (id, campaign_id, name, colour, x, y, width, height, created_by, updated_by)
      values (target_zone, target_campaign, new_name, new_colour, new_x, new_y, new_w, new_h,
        (select auth.uid()), (select auth.uid()));
    perform private.chronicle_log(target_campaign, 'zone', target_zone, 'create', false,
      private.chronicle_zone_snapshot(target_zone), false);
  else
    if expected_revision is null then
      if current.revision = 1 and current.name = new_name and current.colour = new_colour
          and current.x = new_x and current.y = new_y and current.width = new_w and current.height = new_h then
        return private.chronicle_zone_json(target_zone); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_zones z set name = new_name, colour = new_colour, x = new_x, y = new_y,
        width = new_w, height = new_h, revision = z.revision + 1, updated_by = (select auth.uid()),
        updated_at = now()
      where z.id = target_zone;
    perform private.chronicle_log(target_campaign, 'zone', target_zone, 'update', false,
      private.chronicle_zone_snapshot(target_zone), false);
  end if;
  return private.chronicle_zone_json(target_zone);
end;
$fn$;

create or replace function public.delete_chronicle_zone(target_campaign uuid, target_zone uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_zones; snap jsonb;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_zones z
    where z.id = target_zone and z.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_zone, 'deleted', true); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  snap := private.chronicle_zone_snapshot(target_zone);
  delete from public.chronicle_zones z where z.id = target_zone;
  perform private.chronicle_log(target_campaign, 'zone', target_zone, 'delete', false, snap, false);
  return jsonb_build_object('id', target_zone, 'deleted', true);
end;
$fn$;

/** Creates or edits an open plot thread. A Player's edit keeps the people the DM hid in it. */
create or replace function public.save_chronicle_plot(target_campaign uuid, target_plot uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_plots;
  new_body text; new_people uuid[]; new_start smallint; new_closed smallint; new_x real; new_y real;
  new_secret boolean;
begin
  if target_plot is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_body := private.check_text(payload->>'body', 200, false);
  new_start := private.chronicle_episode_number(payload->'from_episode', false);
  new_closed := private.chronicle_episode_number(payload->'closed_episode', true);
  if new_start > 999 or new_closed > 999 or (new_closed is not null and new_closed < new_start) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_x := private.chronicle_coordinate(payload->'x', -100000, 100000);
  new_y := private.chronicle_coordinate(payload->'y', -100000, 100000);
  new_secret := (payload->>'dm_only')::boolean;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_plots p where p.id = target_plot for update;
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if found and current.dm_only and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if new_secret and not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  new_people := private.chronicle_people_ids(target_campaign, coalesce(payload->'people', '[]'::jsonb), dm);
  -- A Player sends at most 12 people; the hidden ones their edit keeps do not count. The DM sends
  -- the whole list.
  if not dm and cardinality(new_people) > 12 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if found and not dm then
    new_people := new_people || coalesce((select array_agg(x) from unnest(current.people) x
      where exists (select 1 from public.chronicle_people c where c.id = x and c.dm_only)
        and not x = any(new_people)), '{}');
  end if;
  if cardinality(new_people) > 30 then raise exception 'Invalid request' using errcode = '22023'; end if;
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_plots p where p.campaign_id = target_campaign) >= 200 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_plots (id, campaign_id, body, people, from_episode, closed_episode, x, y,
        dm_only, created_by, updated_by)
      values (target_plot, target_campaign, new_body, new_people, new_start, new_closed, new_x, new_y,
        new_secret, (select auth.uid()), (select auth.uid()));
    perform private.chronicle_log(target_campaign, 'plot', target_plot, 'create', new_secret,
      private.chronicle_plot_snapshot(target_plot), new_secret);
  else
    if expected_revision is null then
      if current.revision = 1 and current.body = new_body and current.people = new_people
          and current.from_episode = new_start and current.closed_episode is not distinct from new_closed
          and current.x = new_x and current.y = new_y and current.dm_only = new_secret then
        return private.chronicle_plot_json(target_plot, dm); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_plots p set body = new_body, people = new_people, from_episode = new_start,
        closed_episode = new_closed, x = new_x, y = new_y, dm_only = new_secret, revision = p.revision + 1,
        updated_by = (select auth.uid()), updated_at = now()
      where p.id = target_plot;
    perform private.chronicle_log(target_campaign, 'plot', target_plot, 'update', new_secret,
      private.chronicle_plot_snapshot(target_plot), current.dm_only);
  end if;
  return private.chronicle_plot_json(target_plot, dm);
end;
$fn$;

create or replace function public.delete_chronicle_plot(target_campaign uuid, target_plot uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_plots; snap jsonb;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_plots p
    where p.id = target_plot and p.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_plot, 'deleted', true); end if;
  if current.dm_only and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  snap := private.chronicle_plot_snapshot(target_plot);
  delete from public.chronicle_plots p where p.id = target_plot;
  perform private.chronicle_log(target_campaign, 'plot', target_plot, 'delete', current.dm_only, snap,
    current.dm_only);
  return jsonb_build_object('id', target_plot, 'deleted', true);
end;
$fn$;

/** Moves people on the map at once, all or nothing. Each item carries the position's revision
    (null when the person has none yet); x and y null take the person off the map, back to the row. */
create or replace function public.move_chronicle_people(target_campaign uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  item jsonb; who uuid; expected bigint; current public.chronicle_positions;
  new_x real; new_y real; seen uuid[] := '{}'; visible_change boolean := false;
begin
  if jsonb_typeof(payload) is distinct from 'array' or jsonb_array_length(payload) not between 1 and 500 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  for item in select * from jsonb_array_elements(payload) loop
    if jsonb_typeof(item) <> 'object' then raise exception 'Invalid request' using errcode = '22023'; end if;
    who := private.chronicle_uuid(item->'person_id');
    if who = any(seen) then raise exception 'Invalid request' using errcode = '22023'; end if;
    seen := seen || who;
    if item->'revision' is null or jsonb_typeof(item->'revision') = 'null' then expected := null;
    elsif jsonb_typeof(item->'revision') = 'number' and (item->>'revision') ~ '^[0-9]{1,15}$' then
      expected := (item->>'revision')::bigint;
    else raise exception 'Invalid request' using errcode = '22023'; end if;
    if not private.chronicle_person_visible(target_campaign, who, dm) then
      raise exception 'Unavailable' using errcode = 'P0002'; end if;
    select * into current from public.chronicle_positions p where p.person_id = who for update;
    if (found and current.revision is distinct from expected) or (not found and expected is not null) then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if jsonb_typeof(item->'x') = 'null' and jsonb_typeof(item->'y') = 'null' then
      delete from public.chronicle_positions p where p.person_id = who;
    else
      new_x := private.chronicle_coordinate(item->'x', -100000, 100000);
      new_y := private.chronicle_coordinate(item->'y', -100000, 100000);
      insert into public.chronicle_positions (person_id, campaign_id, x, y, updated_by)
        values (who, target_campaign, new_x, new_y, (select auth.uid()))
        on conflict (person_id) do update set x = excluded.x, y = excluded.y,
          revision = public.chronicle_positions.revision + 1, updated_by = excluded.updated_by,
          updated_at = now();
    end if;
    if not exists (select 1 from public.chronicle_people p where p.id = who and p.dm_only) then
      visible_change := true; end if;
  end loop;
  if visible_change then perform private.chronicle_signal(target_campaign); end if;
  return coalesce((select jsonb_agg(coalesce(private.chronicle_position_json(x),
      jsonb_build_object('person_id', x, 'removed', true)) order by x)
    from unnest(seen) x), '[]'::jsonb);
end;
$fn$;

/** A logged snapshot as the viewer may read it: a Player never sees the ids of people or pictures
    the DM hides (they stay in the element when a Player restores it). */
create or replace function private.chronicle_snapshot_view(kind text, snap jsonb, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if dm or snap is null then return snap; end if;
  if kind = 'plot' and jsonb_typeof(snap->'people') = 'array' then
    snap := jsonb_set(snap, '{people}', coalesce((select jsonb_agg(x) from jsonb_array_elements(snap->'people') x
      where not exists (select 1 from public.chronicle_people c where c.id::text = x #>> '{}' and c.dm_only)),
      '[]'::jsonb));
  end if;
  if kind in ('thread', 'sticky') and jsonb_typeof(snap->'picture_id') = 'string'
      and not exists (select 1 from public.chronicle_pictures pic
        where pic.id::text = snap->>'picture_id' and not pic.dm_only) then
    snap := jsonb_set(snap, '{picture_id}', 'null'::jsonb);
  end if;
  return snap;
end;
$fn$;

/** Whether the viewer may read an element's history now (cast and map elements). */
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
  if kind = 'sticky' and exists (select 1 from public.chronicle_stickies s
      where s.id = element and s.campaign_id = target_campaign) then
    return not private.chronicle_sticky_secret(element);
  end if;
  if kind = 'plot' and exists (select 1 from public.chronicle_plots p
      where p.id = element and p.campaign_id = target_campaign) then
    return not exists (select 1 from public.chronicle_plots p where p.id = element and p.dm_only);
  end if;
  -- A deleted element, a kind or a zone is as visible as its last logged state.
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
  if kind is null or kind not in ('episode', 'person', 'fact', 'note', 'kind', 'thread', 'sticky', 'zone', 'plot')
      or element is null then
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
  -- The changes this restore wrote are labelled as a restore.
  update private.chronicle_revisions r set action = 'restore'
   where r.id > last_logged and r.campaign_id = target_campaign
     and r.element_kind = entry.element_kind and r.element_id = entry.element_id;
  return result;
end;
$fn$;

revoke all on function private.chronicle_coordinate(jsonb, numeric, numeric),
  private.chronicle_optional_uuid(jsonb), private.chronicle_picture_ref(uuid, boolean),
  private.chronicle_picture_pick(uuid, jsonb, uuid, boolean),
  private.chronicle_person_visible(uuid, uuid, boolean), private.chronicle_thread_secret(uuid),
  private.chronicle_sticky_secret(uuid), private.chronicle_kind_snapshot(uuid), private.chronicle_kind_json(uuid),
  private.chronicle_thread_snapshot(uuid), private.chronicle_thread_json(uuid, boolean),
  private.chronicle_sticky_snapshot(uuid), private.chronicle_sticky_json(uuid, boolean),
  private.chronicle_zone_snapshot(uuid), private.chronicle_zone_json(uuid),
  private.chronicle_plot_snapshot(uuid), private.chronicle_plot_json(uuid, boolean),
  private.chronicle_position_json(uuid), private.chronicle_seed_kinds(uuid, text),
  private.chronicle_element_visible(uuid, text, uuid, boolean),
  private.chronicle_snapshot_view(text, jsonb, boolean),
  private.chronicle_log(uuid, text, uuid, text, boolean, jsonb, boolean)
  from public, anon, authenticated;
revoke all on function public.get_chronicle_map(uuid, text),
  public.save_chronicle_kind(uuid, uuid, bigint, jsonb), public.delete_chronicle_kind(uuid, uuid, bigint, uuid),
  public.save_chronicle_thread(uuid, uuid, bigint, jsonb), public.delete_chronicle_thread(uuid, uuid, bigint),
  public.save_chronicle_sticky(uuid, uuid, bigint, jsonb), public.delete_chronicle_sticky(uuid, uuid, bigint),
  public.save_chronicle_zone(uuid, uuid, bigint, jsonb), public.delete_chronicle_zone(uuid, uuid, bigint),
  public.save_chronicle_plot(uuid, uuid, bigint, jsonb), public.delete_chronicle_plot(uuid, uuid, bigint),
  public.move_chronicle_people(uuid, jsonb),
  public.list_chronicle_history(uuid, text, uuid), public.restore_chronicle_revision(uuid, bigint)
  from public, anon;
grant execute on function public.get_chronicle_map(uuid, text),
  public.save_chronicle_kind(uuid, uuid, bigint, jsonb), public.delete_chronicle_kind(uuid, uuid, bigint, uuid),
  public.save_chronicle_thread(uuid, uuid, bigint, jsonb), public.delete_chronicle_thread(uuid, uuid, bigint),
  public.save_chronicle_sticky(uuid, uuid, bigint, jsonb), public.delete_chronicle_sticky(uuid, uuid, bigint),
  public.save_chronicle_zone(uuid, uuid, bigint, jsonb), public.delete_chronicle_zone(uuid, uuid, bigint),
  public.save_chronicle_plot(uuid, uuid, bigint, jsonb), public.delete_chronicle_plot(uuid, uuid, bigint),
  public.move_chronicle_people(uuid, jsonb),
  public.list_chronicle_history(uuid, text, uuid), public.restore_chronicle_revision(uuid, bigint)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_pictures') is null
        or to_regprocedure('pre_private.chronicle_log(uuid,text,uuid,text,boolean,jsonb,boolean)') is null
        or to_regprocedure('pre_private.chronicle_people_ids(uuid,jsonb,boolean)') is null then
      raise exception 'Incomplete PRE threads prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account also clears them as an author of map elements, in production and in PRE
-- (where the shared Auth user is not deleted).
do $deletion$
declare env text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null or to_regclass(env || '.chronicle_threads') is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.chronicle_threads') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.chronicle_thread_kinds set created_by = null where created_by = viewer; '
      'update %1$s.chronicle_thread_kinds set updated_by = null where updated_by = viewer; '
      'update %1$s.chronicle_threads set created_by = null where created_by = viewer; '
      'update %1$s.chronicle_threads set updated_by = null where updated_by = viewer; '
      'update %1$s.chronicle_stickies set created_by = null where created_by = viewer; '
      'update %1$s.chronicle_stickies set updated_by = null where updated_by = viewer; '
      'update %1$s.chronicle_zones set created_by = null where created_by = viewer; '
      'update %1$s.chronicle_zones set updated_by = null where updated_by = viewer; '
      'update %1$s.chronicle_plots set created_by = null where created_by = viewer; '
      'update %1$s.chronicle_plots set updated_by = null where updated_by = viewer; '
      'update %1$s.chronicle_positions set updated_by = null where updated_by = viewer; %2$s',
      env, anchor));
  end loop;
end;
$deletion$;
