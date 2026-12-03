-- RYT-009: the Crónicas album (ADR 065, decision 8; ADR 063 for the files).
--
-- What. Every picture of a chronicle lives once in the album and is referenced by id elsewhere
-- (a person's portrait now; threads and chapters later). Owner choices on 2026-12-03 (round four,
-- docs/chronicles-design.md section 6): rolls per episode, fixed Maps and Portraits plus named
-- albums, tags for the cast members in a picture, removal kept 30 days, 2560 px pictures up to
-- 4 MB with a 480 px thumbnail, 1000 pictures and 1 GB per campaign, a DM-only switch, portraits
-- on the cast.
--
-- Data.
--   - public.chronicle_pictures: roll episode, caption, alt text, albums ('maps', 'portraits' or a
--     named album's id), tagged people, size, the two file paths, DM only, removed_at, revision.
--   - public.chronicle_albums: the table's named albums.
--   - public.chronicle_people.portrait_id: the person's portrait, an album picture (set null when
--     the picture is purged; a removed picture stays as a visible gap until then).
--   No client grant on any table: reads and writes go through security definer functions with
--   search_path ''. A Player never receives a DM-only picture, its id or its paths, and the
--   people list of a picture leaves out DM-only people for Players.
--   - Files: a new private R2 bucket path, `chronicle-pictures`, at
--     <env>/<campaign>/<picture>/(full|thumb).(webp|jpg|png), at most 4 MB each, served only
--     through the media Worker's signed links. The browser re-encodes every picture (2560 px and
--     480 px), which drops location data.
--
-- Upload. The browser chooses the picture id, uploads both files through the Worker
-- (media_authorize / media_record check the rules below), then records the picture with
-- add_chronicle_picture, which checks that both files exist, belong to the caller and sit under
-- this campaign and id. A file no picture records after a day (a failed or abandoned upload, a
-- deleted campaign) is purged by the Worker's hourly cron through media_expired, which also purges
-- pictures removed more than 30 days ago.
--
-- Actor matrix (functions and file rules).
--   anon: no table access, no function execution; media rules refuse anon before any check.
--   outsider, inactive member, DM of another campaign: every RPC raises Forbidden; no file of the
--     campaign can be read, written or deleted.
--   Player (active member) while the DM has 'chronicles' in the player modules: reads the album
--     without DM-only pictures; adds pictures, edits caption, alt text, roll, albums and tags,
--     removes and restores pictures, creates, renames and deletes named albums, sets portraits;
--     never sets DM only, never touches or uses a DM-only picture, never tags a DM-only person.
--     With the module off, everything is Forbidden and no file is readable.
--   DM of the campaign (also through admin access): everything, DM-only pictures included.
--   media Worker key alone (cron): media_expired lists and forgets purgeable files; no person's
--     data is returned beyond bucket and path.
--
-- Quotas. Per campaign 1000 album pictures (removed ones count until purged) and 1 GB of album
-- files (quota_limits rows album_pictures_per_campaign and album_mb_per_campaign); album files
-- also count in the owner's media_mb_per_owner and in the 8 GB cap of media_record. The other
-- buckets keep their per-campaign limits, which do not count album files.
--
-- PRE. Tables and functions are applied to pre / pre_private with pre_admin.remap when PRE exists;
-- the file rules and the purge are global like the rest of schema media and pick the environment
-- from the path's first segment. private.chronicle_env() reads its own environment from a literal
-- the remap rewrites ('public.env' becomes 'pre.env').
--
-- Recovery. Nothing existing is deleted. To undo: drop the functions, the portrait column and the
-- two tables, and restore the previous media.allowed, media.bucket_allows and storage_quota_ok.
do $migration$
declare ddl text := $ddl$
create table if not exists public.chronicle_albums (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60 and name = btrim(name)),
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, id)
);
create unique index if not exists chronicle_albums_name on public.chronicle_albums (campaign_id, lower(name));
create index if not exists chronicle_albums_created_by on public.chronicle_albums (created_by);
alter table public.chronicle_albums enable row level security;
revoke all on public.chronicle_albums from public, anon, authenticated;
comment on table public.chronicle_albums is 'RYT-009 named albums of a chronicle. No client grants.';

create table if not exists public.chronicle_pictures (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  episode smallint check (episode between 1 and 999),
  caption text not null default '' check (char_length(caption) <= 280),
  alt text not null default '' check (char_length(alt) <= 500),
  albums text[] not null default '{}' check (cardinality(albums) <= 20),
  people uuid[] not null default '{}' check (cardinality(people) <= 30),
  width integer not null check (width between 1 and 2560),
  height integer not null check (height between 1 and 2560),
  bytes bigint not null check (bytes between 1 and 8388608),
  full_path text not null check (char_length(full_path) <= 300),
  thumb_path text not null check (char_length(thumb_path) <= 300),
  dm_only boolean not null default false,
  removed_at timestamptz,
  removed_by uuid references auth.users(id) on delete set null,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, id)
);
create index if not exists chronicle_pictures_roll on public.chronicle_pictures (campaign_id, episode, created_at);
create index if not exists chronicle_pictures_removed on public.chronicle_pictures (removed_at) where removed_at is not null;
create index if not exists chronicle_pictures_created_by on public.chronicle_pictures (created_by);
create index if not exists chronicle_pictures_updated_by on public.chronicle_pictures (updated_by);
create index if not exists chronicle_pictures_removed_by on public.chronicle_pictures (removed_by);
alter table public.chronicle_pictures enable row level security;
revoke all on public.chronicle_pictures from public, anon, authenticated;
comment on table public.chronicle_pictures is
  'RYT-009 album pictures; dm_only rows never reach Players. No client grants.';

alter table public.chronicle_people add column if not exists portrait_id uuid;
alter table public.chronicle_people drop constraint if exists chronicle_people_portrait;
alter table public.chronicle_people add constraint chronicle_people_portrait
  foreign key (campaign_id, portrait_id) references public.chronicle_pictures (campaign_id, id)
  on delete set null (portrait_id);
create index if not exists chronicle_people_portrait on public.chronicle_people (campaign_id, portrait_id);

/** 'public' in production, 'pre' in PRE: the remap rewrites the literal below. */
create or replace function private.chronicle_env() returns text
language sql immutable set search_path = '' as $fn$
  select split_part('public.env', '.', 1)
$fn$;

/** A picture as the viewer may read it: people hidden from Players are left out. */
create or replace function private.chronicle_picture_json(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('id', p.id, 'episode', p.episode, 'caption', p.caption,
      'alt', p.alt, 'albums', to_jsonb(p.albums),
      'people', coalesce((select jsonb_agg(x order by x) from unnest(p.people) x
        where dm or not exists (select 1 from public.chronicle_people c where c.id = x and c.dm_only)),
        '[]'::jsonb),
      'width', p.width, 'height', p.height, 'bytes', p.bytes, 'full_path', p.full_path,
      'thumb_path', p.thumb_path, 'dm_only', p.dm_only, 'removed_at', p.removed_at,
      'revision', p.revision, 'created_at', p.created_at, 'updated_at', p.updated_at,
      'created_by', private.chronicle_author(p.created_by),
      'updated_by', private.chronicle_author(p.updated_by))
    from public.chronicle_pictures p where p.id = target and (dm or not p.dm_only));
end;
$fn$;

/** A person as the viewer may read it, now with the portrait the viewer may see. */
create or replace function private.chronicle_person_json(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_person_snapshot(p.id) || jsonb_build_object('id', p.id,
      'revision', p.revision, 'created_at', p.created_at, 'updated_at', p.updated_at,
      'archived_at', p.archived_at, 'updated_by', private.chronicle_author(p.updated_by),
      'note', case when dm then (select n.body from private.chronicle_notes n where n.person_id = p.id) end,
      'portrait', (select jsonb_build_object('id', pic.id, 'thumb_path', pic.thumb_path,
          'full_path', pic.full_path, 'caption', pic.caption, 'removed', pic.removed_at is not null)
        from public.chronicle_pictures pic where pic.id = p.portrait_id and (dm or not pic.dm_only)),
      'facts', coalesce((select jsonb_agg(private.chronicle_fact_json(f.id)
          order by f.from_episode, f.kind desc, f.created_at)
        from public.chronicle_facts f where f.person_id = p.id and (dm or not f.dm_only)), '[]'::jsonb))
    from public.chronicle_people p where p.id = target and (dm or not p.dm_only));
end;
$fn$;

/** Whether the album of a campaign has room for one more picture (count and stored bytes). */
create or replace function private.chronicle_album_room(target_campaign uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare max_pictures integer; max_mb integer; stored bigint;
begin
  select coalesce((select q.max_count from private.quota_limits q where q.quota = 'album_pictures_per_campaign'), 1000),
         coalesce((select q.max_count from private.quota_limits q where q.quota = 'album_mb_per_campaign'), 1024)
    into max_pictures, max_mb;
  if (select count(*) from public.chronicle_pictures p where p.campaign_id = target_campaign) >= max_pictures then
    return false; end if;
  select coalesce(sum(case when m.metadata->>'size' ~ '^[0-9]{1,15}$' then (m.metadata->>'size')::bigint else 0 end), 0)
    into stored from media.objects m
   where m.bucket_id = 'chronicle-pictures'
     and m.name like private.chronicle_env() || '/' || target_campaign::text || '/%';
  return stored < max_mb::bigint * 1048576;
end;
$fn$;

/** The file rule of the chronicle-pictures bucket for this environment (called by media.allowed). */
create or replace function private.chronicle_file_access(target_campaign uuid, target_picture uuid,
  object_name text, action text) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare picture public.chronicle_pictures; dm boolean;
begin
  if auth.uid() is null or not private.can_use_chronicles(target_campaign) then return false; end if;
  dm := private.is_campaign_dm(target_campaign);
  select * into picture from public.chronicle_pictures p where p.id = target_picture;
  if action = 'read' then
    return found and picture.campaign_id = target_campaign
      and object_name in (picture.full_path, picture.thumb_path) and (dm or not picture.dm_only);
  end if;
  -- Writing and deleting concern only files no picture records yet: an upload in progress or one
  -- that failed. Recorded files leave through removal and the purge.
  if found then return false; end if;
  if action = 'write' then return private.chronicle_album_room(target_campaign); end if;
  if action = 'delete' then
    return dm or exists (select 1 from media.objects m where m.bucket_id = 'chronicle-pictures'
      and m.name = object_name and m.owner = auth.uid());
  end if;
  return false;
end;
$fn$;

create or replace function private.chronicle_album_ids(target_campaign uuid, value jsonb) returns text[]
language plpgsql stable security definer set search_path = '' as $fn$
declare result text[] := '{}'; item jsonb; album text;
begin
  if jsonb_typeof(value) is distinct from 'array' or jsonb_array_length(value) > 20 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  for item in select * from jsonb_array_elements(value) loop
    if jsonb_typeof(item) <> 'string' then raise exception 'Invalid request' using errcode = '22023'; end if;
    album := item #>> '{}';
    if album not in ('maps', 'portraits') and not exists (select 1 from public.chronicle_albums a
        where a.campaign_id = target_campaign and a.id::text = album) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    if not album = any(result) then result := result || album; end if;
  end loop;
  return result;
end;
$fn$;

create or replace function private.chronicle_people_ids(target_campaign uuid, value jsonb, dm boolean) returns uuid[]
language plpgsql stable security definer set search_path = '' as $fn$
declare result uuid[] := '{}'; item jsonb; who uuid;
begin
  if jsonb_typeof(value) is distinct from 'array' or jsonb_array_length(value) > 30 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  for item in select * from jsonb_array_elements(value) loop
    who := private.chronicle_uuid(item);
    if not exists (select 1 from public.chronicle_people c where c.id = who
        and c.campaign_id = target_campaign and (dm or not c.dm_only)) then
      raise exception 'Unavailable' using errcode = 'P0002'; end if;
    if not who = any(result) then result := result || who; end if;
  end loop;
  return result;
end;
$fn$;

/** The album of a campaign as the caller may read it, removed pictures included (flagged). */
create or replace function public.get_chronicle_album(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  return jsonb_build_object('dm', dm,
    'revision', coalesce((select s.revision from public.chronicle_signals s
      where s.campaign_id = target_campaign), 0),
    'albums', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
        'revision', a.revision) order by lower(a.name))
      from public.chronicle_albums a where a.campaign_id = target_campaign), '[]'::jsonb),
    'pictures', coalesce((select jsonb_agg(private.chronicle_picture_json(p.id, dm)
        order by p.episode desc nulls last, p.created_at, p.id)
      from public.chronicle_pictures p
     where p.campaign_id = target_campaign and (dm or not p.dm_only)), '[]'::jsonb));
end;
$fn$;

/** Records a picture whose two files the caller has just uploaded. Idempotent on the id. */
create or replace function public.add_chronicle_picture(target_campaign uuid, target_picture uuid,
  payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  existing public.chronicle_pictures;
  prefix text;
  new_full text; new_thumb text; new_width integer; new_height integer; new_secret boolean;
  new_episode smallint; new_caption text; new_alt text; new_albums text[]; new_people uuid[];
  full_bytes bigint;
begin
  if target_picture is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean'
      or jsonb_typeof(payload->'width') is distinct from 'number'
      or jsonb_typeof(payload->'height') is distinct from 'number'
      or jsonb_typeof(payload->'full_path') is distinct from 'string'
      or jsonb_typeof(payload->'thumb_path') is distinct from 'string' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_secret := (payload->>'dm_only')::boolean;
  if new_secret and not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if (payload->>'width') !~ '^[0-9]{1,4}$' or (payload->>'height') !~ '^[0-9]{1,4}$' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_width := (payload->>'width')::integer;
  new_height := (payload->>'height')::integer;
  if new_width not between 1 and 2560 or new_height not between 1 and 2560 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  prefix := private.chronicle_env() || '/' || target_campaign::text || '/' || target_picture::text || '/';
  new_full := payload->>'full_path';
  new_thumb := payload->>'thumb_path';
  if new_full !~ ('^' || prefix || 'full[.](webp|jpg|png)$') or new_thumb !~ ('^' || prefix || 'thumb[.](webp|jpg|png)$') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_episode := private.chronicle_episode_number(payload->'episode', true);
  if new_episode > 999 then raise exception 'Invalid request' using errcode = '22023'; end if;
  new_caption := private.check_text(payload->>'caption', 280, true);
  new_alt := private.check_text(payload->>'alt', 500, true);
  new_albums := private.chronicle_album_ids(target_campaign, coalesce(payload->'albums', '[]'::jsonb));
  new_people := private.chronicle_people_ids(target_campaign, coalesce(payload->'people', '[]'::jsonb), dm);

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into existing from public.chronicle_pictures p where p.id = target_picture;
  if found then
    if existing.campaign_id = target_campaign and existing.created_by = (select auth.uid())
        and existing.full_path = new_full and existing.thumb_path = new_thumb then
      return private.chronicle_picture_json(target_picture, dm); end if;
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  -- Both files must be the caller's own uploads under this campaign and id.
  select (case when m.metadata->>'size' ~ '^[0-9]{1,15}$' then (m.metadata->>'size')::bigint end)
    into full_bytes from media.objects m
   where m.bucket_id = 'chronicle-pictures' and m.name = new_full and m.owner = (select auth.uid())
     and m.stored_at is not null and m.created_at > now() - interval '20 hours';
  -- Confirmed in R2 and recent: the purge forgets unrecorded files a day after their upload.
  if full_bytes is null or not exists (select 1 from media.objects m
      where m.bucket_id = 'chronicle-pictures' and m.name = new_thumb and m.owner = (select auth.uid())
        and m.stored_at is not null and m.created_at > now() - interval '20 hours') then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if (select count(*) from public.chronicle_pictures p where p.campaign_id = target_campaign)
      >= coalesce((select q.max_count from private.quota_limits q where q.quota = 'album_pictures_per_campaign'), 1000) then
    raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
  insert into public.chronicle_pictures (id, campaign_id, episode, caption, alt, albums, people, width,
      height, bytes, full_path, thumb_path, dm_only, created_by, updated_by)
    values (target_picture, target_campaign, new_episode, new_caption, new_alt, new_albums, new_people,
      new_width, new_height, least(greatest(full_bytes, 1), 8388608), new_full, new_thumb, new_secret,
      (select auth.uid()), (select auth.uid()));
  if not new_secret then perform private.chronicle_signal(target_campaign); end if;
  return private.chronicle_picture_json(target_picture, dm);
end;
$fn$;

/** Edits the roll, caption, alt text, albums, people and DM-only switch of a picture. */
create or replace function public.save_chronicle_picture(target_campaign uuid, target_picture uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_pictures;
  new_episode smallint; new_caption text; new_alt text; new_albums text[]; new_people uuid[];
  new_secret boolean;
begin
  if target_picture is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_secret := (payload->>'dm_only')::boolean;
  new_episode := private.chronicle_episode_number(payload->'episode', true);
  if new_episode > 999 then raise exception 'Invalid request' using errcode = '22023'; end if;
  new_caption := private.check_text(payload->>'caption', 280, true);
  new_alt := private.check_text(payload->>'alt', 500, true);
  new_albums := private.chronicle_album_ids(target_campaign, coalesce(payload->'albums', '[]'::jsonb));
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_pictures p
    where p.id = target_picture and p.campaign_id = target_campaign for update;
  if not found or (current.dm_only and not dm) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if new_secret and not current.dm_only and not dm then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if current.removed_at is not null then raise exception 'Removed' using errcode = 'P0001'; end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  new_people := private.chronicle_people_ids(target_campaign, coalesce(payload->'people', '[]'::jsonb), dm);
  -- A Player's list never contains DM-only people: keep the ones the DM tagged.
  if not dm then
    new_people := new_people || coalesce((select array_agg(x) from unnest(current.people) x
      where exists (select 1 from public.chronicle_people c where c.id = x and c.dm_only)), '{}');
  end if;
  update public.chronicle_pictures p set episode = new_episode, caption = new_caption, alt = new_alt,
      albums = new_albums, people = new_people, dm_only = new_secret, revision = p.revision + 1,
      updated_by = (select auth.uid()), updated_at = now()
    where p.id = target_picture;
  if not (current.dm_only and new_secret) then perform private.chronicle_signal(target_campaign); end if;
  return private.chronicle_picture_json(target_picture, dm);
end;
$fn$;

/** Removes a picture to Removed (kept 30 days) or brings it back. */
create or replace function public.remove_chronicle_picture(target_campaign uuid, target_picture uuid,
  expected_revision bigint, removed boolean) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_pictures;
begin
  if removed is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select * into current from public.chronicle_pictures p
    where p.id = target_picture and p.campaign_id = target_campaign for update;
  if not found or (current.dm_only and not dm) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if (current.removed_at is not null) = removed then return private.chronicle_picture_json(target_picture, dm); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  update public.chronicle_pictures p set removed_at = case when removed then now() end,
      removed_by = case when removed then (select auth.uid()) end, revision = p.revision + 1,
      updated_by = (select auth.uid()), updated_at = now()
    where p.id = target_picture;
  if not current.dm_only then perform private.chronicle_signal(target_campaign); end if;
  return private.chronicle_picture_json(target_picture, dm);
end;
$fn$;

/** Creates or renames a named album. */
create or replace function public.save_chronicle_album(target_campaign uuid, target_album uuid,
  expected_revision bigint, name text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_albums;
  new_name text := private.check_text(name, 60, false);
begin
  if target_album is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_albums a where a.id = target_album for update;
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if exists (select 1 from public.chronicle_albums a where a.campaign_id = target_campaign
      and lower(a.name) = lower(new_name) and a.id <> target_album) then
    raise exception 'Album taken' using errcode = 'P0001'; end if;
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_albums a where a.campaign_id = target_campaign) >= 50 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_albums (id, campaign_id, name, created_by)
      values (target_album, target_campaign, new_name, (select auth.uid()));
  elsif expected_revision is null then
    if current.revision <> 1 or current.name <> new_name then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
  else
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_albums a set name = new_name, revision = a.revision + 1, updated_at = now()
      where a.id = target_album;
  end if;
  perform private.chronicle_signal(target_campaign);
  return (select jsonb_build_object('id', a.id, 'name', a.name, 'revision', a.revision)
    from public.chronicle_albums a where a.id = target_album);
end;
$fn$;

/** Deletes a named album; its pictures stay in their rolls and other albums. */
create or replace function public.delete_chronicle_album(target_campaign uuid, target_album uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_albums;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_albums a
    where a.id = target_album and a.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_album, 'deleted', true); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  update public.chronicle_pictures p set albums = array_remove(p.albums, target_album::text),
      revision = p.revision + 1, updated_at = now()
    where p.campaign_id = target_campaign and target_album::text = any(p.albums);
  delete from public.chronicle_albums a where a.id = target_album;
  perform private.chronicle_signal(target_campaign);
  return jsonb_build_object('id', target_album, 'deleted', true);
end;
$fn$;

/** Sets or clears a person's portrait (an album picture the caller may see). */
create or replace function public.set_chronicle_portrait(target_campaign uuid, target_person uuid,
  expected_revision bigint, target_picture uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_people;
  picture public.chronicle_pictures;
begin
  select * into current from public.chronicle_people p
    where p.id = target_person and p.campaign_id = target_campaign for update;
  if not found or (current.dm_only and not dm) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if target_picture is not null then
    select * into picture from public.chronicle_pictures p
      where p.id = target_picture and p.campaign_id = target_campaign;
    if not found or (picture.dm_only and not dm) or picture.removed_at is not null then
      raise exception 'Unavailable' using errcode = 'P0002'; end if;
  end if;
  -- A Player cannot replace or clear a portrait they cannot see.
  if not dm and current.portrait_id is not null and exists (select 1 from public.chronicle_pictures p
      where p.id = current.portrait_id and p.dm_only) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if current.portrait_id is not distinct from target_picture then
    return private.chronicle_person_json(target_person, dm); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  update public.chronicle_people p set portrait_id = target_picture, revision = p.revision + 1,
      updated_by = (select auth.uid()), updated_at = now()
    where p.id = target_person;
  if not current.dm_only then perform private.chronicle_signal(target_campaign); end if;
  return private.chronicle_person_json(target_person, dm);
end;
$fn$;

revoke all on function private.chronicle_env(), private.chronicle_picture_json(uuid, boolean),
  private.chronicle_album_room(uuid), private.chronicle_file_access(uuid, uuid, text, text),
  private.chronicle_album_ids(uuid, jsonb), private.chronicle_people_ids(uuid, jsonb, boolean)
  from public, anon, authenticated;
revoke all on function public.get_chronicle_album(uuid), public.add_chronicle_picture(uuid, uuid, jsonb),
  public.save_chronicle_picture(uuid, uuid, bigint, jsonb),
  public.remove_chronicle_picture(uuid, uuid, bigint, boolean),
  public.save_chronicle_album(uuid, uuid, bigint, text), public.delete_chronicle_album(uuid, uuid, bigint),
  public.set_chronicle_portrait(uuid, uuid, bigint, uuid)
  from public, anon;
grant execute on function public.get_chronicle_album(uuid), public.add_chronicle_picture(uuid, uuid, jsonb),
  public.save_chronicle_picture(uuid, uuid, bigint, jsonb),
  public.remove_chronicle_picture(uuid, uuid, bigint, boolean),
  public.save_chronicle_album(uuid, uuid, bigint, text), public.delete_chronicle_album(uuid, uuid, bigint),
  public.set_chronicle_portrait(uuid, uuid, bigint, uuid)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_people') is null
        or to_regprocedure('pre_private.chronicle_gate(uuid)') is null then
      raise exception 'Incomplete PRE album prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- GLOBAL (outside the PRE copy, like the rest of schema media): the bucket, its file rule and
-- limits, the quotas, and the Worker's purge.
insert into private.quota_limits (quota, max_count) values
  ('album_pictures_per_campaign', 1000), ('album_mb_per_campaign', 1024)
  on conflict (quota) do nothing;

alter table media.objects drop constraint if exists objects_bucket_id_check;
alter table media.objects add constraint objects_bucket_id_check check (bucket_id in
  ('character-portraits', 'item-images', 'creature-images', 'shop-images', 'tabletop-media',
   'pack-images', 'chronicle-pictures'));

create or replace function media.bucket_allows(target_bucket text, object_size bigint,
  object_type text)
returns boolean language sql immutable set search_path = '' as $$
  select object_size is not null and object_size > 0 and object_type is not null and case
    when target_bucket in ('character-portraits', 'item-images', 'creature-images', 'shop-images')
      then object_size <= 1048576 and object_type in ('image/webp', 'image/png', 'image/jpeg')
    when target_bucket = 'pack-images'
      then object_size <= 2097152 and object_type in ('image/webp', 'image/png', 'image/jpeg')
    when target_bucket = 'chronicle-pictures'
      then object_size <= 4194304 and object_type in ('image/webp', 'image/png', 'image/jpeg')
    when target_bucket = 'tabletop-media'
      then object_size <= 20971520 and object_type in ('image/webp', 'image/png', 'image/jpeg',
        'audio/mpeg', 'audio/ogg', 'audio/mp4', 'audio/webm')
    else false end
$$;
revoke all on function media.bucket_allows(text, bigint, text) from public, anon, authenticated;

/** RYT-009: the chronicle-pictures rule, asked of the environment the path names. */
create or replace function media.chronicle_file_allowed(object_name text, action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare parts text[]; helper text; answer boolean;
begin
  -- Canonical ids only: another spelling of the same uuid would escape the quota counts.
  parts := regexp_match(object_name,
    '^(public|pre)/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/(full|thumb)[.](webp|jpg|png)$');
  if parts is null then return false; end if;
  helper := case parts[1] when 'pre' then 'pre_private' else 'private' end;
  if to_regprocedure(helper || '.chronicle_file_access(uuid,uuid,text,text)') is null then
    return false; end if;
  execute format('select %I.chronicle_file_access($1::uuid, $2::uuid, $3, $4)', helper)
    into answer using parts[2], parts[3], object_name, action;
  return coalesce(answer, false);
exception when invalid_text_representation then return false;
end;
$$;
revoke all on function media.chronicle_file_allowed(text, text) from public, anon, authenticated;

create or replace function media.allowed(target_bucket text, object_name text, action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or object_name is null or char_length(object_name) > 300
      or object_name !~ '^(public|pre)/' or action not in ('read', 'write', 'delete') then
    return false;
  end if;
  return coalesce(case target_bucket
    when 'character-portraits' then case action
      when 'read' then private.portrait_read_access(object_name)
      when 'write' then object_name ~
          '^(public|pre)/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](webp|png|jpg)$'
        and private.can_access_portrait(object_name)
        and private.storage_quota_ok(target_bucket, object_name)
      else private.can_access_portrait(object_name) end
    when 'item-images' then case action
      when 'read' then private.item_image_access(object_name, false)
      when 'write' then private.item_image_access(object_name, true)
        and private.storage_quota_ok(target_bucket, object_name)
      else private.item_image_access(object_name, true) end
    when 'creature-images' then case action
      when 'read' then private.creature_image_access(object_name, false)
      when 'write' then private.creature_image_access(object_name, true)
        and private.storage_quota_ok(target_bucket, object_name)
      else private.creature_image_access(object_name, true) end
    when 'shop-images' then case action
      when 'read' then private.shop_image_access(object_name, false)
      when 'write' then private.shop_image_access(object_name, true)
        and private.storage_quota_ok(target_bucket, object_name)
      else private.shop_image_access(object_name, true) end
    when 'tabletop-media' then case action
      when 'read' then private.tabletop_media_access(object_name, false)
      when 'write' then private.tabletop_media_access(object_name, true)
        and private.storage_quota_ok(target_bucket, object_name)
      else private.tabletop_media_access(object_name, true) end
    when 'pack-images' then case action
      when 'read' then private.pack_image_access(object_name, false)
      when 'write' then private.pack_image_access(object_name, true)
      else false end
    when 'chronicle-pictures' then media.chronicle_file_allowed(object_name, action)
      and (action <> 'write' or private.storage_quota_ok(target_bucket, object_name))
    else false end, false);
end;
$$;
revoke all on function media.allowed(text, text, text) from public, anon, authenticated;

-- Storage quotas: album files count in the owner's total but not in the other buckets'
-- per-campaign limits (the album has its own, checked by chronicle_album_room).
create or replace function private.storage_quota_ok(bucket text, object_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare env text := split_part(object_name, '/', 1); helper text; campaign uuid; prefix text;
  media_limit integer; audio_limit integer; campaign_mb integer; owner_mb integer;
  total bigint; audio bigint; stored bigint; owner_stored bigint; prefixes text[];
  sized boolean; owner uuid;
  buckets constant text := '(''character-portraits'', ''item-images'', ''creature-images'', ''tabletop-media'', ''shop-images'')';
  owner_buckets constant text := '(''character-portraits'', ''item-images'', ''creature-images'', ''tabletop-media'', ''shop-images'', ''chronicle-pictures'')';
  -- metadata.size is written by media_record; anything else counts as zero.
  size_of constant text := 'case when o.metadata->>''size'' ~ ''^[0-9]{1,15}$'' then (o.metadata->>''size'')::bigint else 0 end';
begin
  if bucket is null or object_name is null or env not in ('public', 'pre') then return false; end if;
  begin
    campaign := split_part(object_name, '/', 2)::uuid;
  exception when invalid_text_representation then return false; end;
  if to_regclass('media.files') is null then return false; end if;
  helper := case env when 'pre' then 'pre_private' else 'private' end;
  if to_regclass(format('%I.quota_limits', helper)) is null then helper := 'private'; end if;
  execute format('select
      coalesce((select q.max_count from %1$I.quota_limits q where q.quota = $1),
        (select q.max_count from private.quota_limits q where q.quota = $1)),
      coalesce((select q.max_count from %1$I.quota_limits q where q.quota = $2),
        (select q.max_count from private.quota_limits q where q.quota = $2)),
      coalesce((select q.max_count from %1$I.quota_limits q where q.quota = $3),
        (select q.max_count from private.quota_limits q where q.quota = $3)),
      coalesce((select q.max_count from %1$I.quota_limits q where q.quota = $4),
        (select q.max_count from private.quota_limits q where q.quota = $4))', helper)
    into media_limit, audio_limit, campaign_mb, owner_mb
    using 'media_per_campaign', 'audio_per_campaign', 'media_mb_per_campaign', 'media_mb_per_owner';
  if media_limit is null or audio_limit is null then return false; end if;
  sized := exists (select 1 from pg_attribute a where a.attrelid = to_regclass('media.files')
    and a.attname = 'metadata' and a.attnum > 0 and not a.attisdropped);
  prefix := env || '/' || campaign::text || '/';
  if bucket <> 'chronicle-pictures' then
    execute format('select count(*), count(*) filter (where o.bucket_id = ''tabletop-media''
          and split_part(o.name, ''/'', 3) = ''audio''), %s
        from media.files o where o.bucket_id in %s and o.name like $1',
        case when sized then 'coalesce(sum(' || size_of || '), 0)' else '0::bigint' end, buckets)
      into total, audio, stored using prefix || '%';
    if total >= media_limit then return false; end if;
    if bucket = 'tabletop-media' and split_part(object_name, '/', 3) = 'audio' and audio >= audio_limit then
      return false; end if;
    if not sized then return true; end if;
    if campaign_mb is not null and stored >= campaign_mb::bigint * 1048576 then return false; end if;
  elsif not sized then
    return true;
  end if;
  if owner_mb is not null and to_regclass(format('%I.campaigns', env)) is not null then
    execute format('select c.owner_id from %I.campaigns c where c.id = $1', env) into owner using campaign;
    -- A campaign without owner (its owner's Auth user was deleted directly) has no owner total:
    -- only the per-campaign limits above apply.
    if owner is null then return true; end if;
    execute format('select coalesce(array_agg($2 || ''/'' || c.id::text || ''/%%''), ''{}'')
        from %1$I.campaigns c where c.owner_id = $1', env)
      into prefixes using owner, env;
    if cardinality(prefixes) > 0 then
      execute format('select coalesce(sum(%s), 0) from media.files o
          where o.bucket_id in %s and o.name like any($1)', size_of, owner_buckets)
        into owner_stored using prefixes;
      if owner_stored >= owner_mb::bigint * 1048576 then return false; end if;
    end if;
  end if;
  return true;
end;
$fn$;
revoke all on function private.storage_quota_ok(text, text) from public, anon;
grant execute on function private.storage_quota_ok(text, text) to authenticated;

/**
 * RYT-009: what the Worker's hourly cron deletes from R2. Pictures removed more than 30 days ago
 * are forgotten (a portrait that used one falls back to the monogram), and album files no picture
 * records a day after their upload (a failed or abandoned upload, a deleted campaign) too. Their
 * records leave media.objects here and the Worker deletes the bytes. At most max_rows files.
 */
create or replace function public.media_expired(max_rows integer)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare env text; helper text; budget integer := least(greatest(coalesce(max_rows, 100), 1), 100);
  names text[] := '{}'; batch text[]; campaigns uuid[];
begin
  if not media.from_worker() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  foreach env in array array['public', 'pre'] loop
    if to_regclass(format('%I.chronicle_pictures', env)) is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    -- Only files under this environment's prefix: a PRE copy keeps production paths, and
    -- forgetting a PRE row must never delete a production file.
    execute format('with gone as (
        delete from %1$I.chronicle_pictures p where p.id in (select q.id from %1$I.chronicle_pictures q
          where q.removed_at < now() - interval ''30 days'' order by q.removed_at limit $1)
          and p.removed_at < now() - interval ''30 days''
        returning p.campaign_id, p.full_path, p.thumb_path)
      select coalesce(array_agg(x) filter (where x like $2), ''{}''),
          coalesce(array_agg(distinct g.campaign_id), ''{}'')
        from gone g, unnest(array[g.full_path, g.thumb_path]) x', env)
      into batch, campaigns using greatest(budget / 2, 1), env || '/%';
    names := names || batch;
    if cardinality(campaigns) > 0 and to_regprocedure(helper || '.chronicle_signal(uuid)') is not null then
      execute format('select %I.chronicle_signal(c) from unnest($1::uuid[]) c', helper) using campaigns;
    end if;
    execute format('select coalesce(array_agg(m.name), ''{}'') from (select m.name from media.objects m
        where m.bucket_id = ''chronicle-pictures'' and m.name like $1 and m.created_at < now() - interval ''1 day''
          and m.name <> all($3)
          and not exists (select 1 from %1$I.chronicle_pictures p
            where p.id = case when split_part(m.name, ''/'', 3) ~ $4 then split_part(m.name, ''/'', 3)::uuid end
              and m.name in (p.full_path, p.thumb_path))
        order by m.created_at limit $2) m', env)
      into batch using env || '/%', greatest(budget - cardinality(names), 0), names,
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    names := names || batch;
  end loop;
  delete from media.objects m where m.bucket_id = 'chronicle-pictures' and m.name = any(names);
  return coalesce((select jsonb_agg(jsonb_build_object('bucket', 'chronicle-pictures', 'name', n))
    from unnest(names) n), '[]'::jsonb);
end;
$$;
revoke all on function public.media_expired(integer) from public, anon, authenticated;
grant execute on function public.media_expired(integer) to anon;

-- Deleting one's account also clears them as an author of album pictures and albums, in
-- production and in PRE (where the shared Auth user is not deleted).
do $deletion$
declare env text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null or to_regclass(env || '.chronicle_pictures') is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.chronicle_pictures') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.chronicle_pictures set created_by = null where created_by = viewer; '
      'update %1$s.chronicle_pictures set updated_by = null where updated_by = viewer; '
      'update %1$s.chronicle_pictures set removed_by = null where removed_by = viewer; '
      'update %1$s.chronicle_albums set created_by = null where created_by = viewer; %2$s',
      env, anchor));
  end loop;
end;
$deletion$;
