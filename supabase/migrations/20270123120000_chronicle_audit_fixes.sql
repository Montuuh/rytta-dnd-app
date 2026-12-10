-- Crónicas audit of 7 December 2026: the server half of what the owner chose (D1, D2, D3, L2) and
-- the data and security findings (author names, lock order, renumbering).
--
-- What.
--   D1 A. Renaming an episode waits for the pen: while anyone (the renamer included) holds the pen
--   of its only chapter and saved in the last two minutes, the rename is refused (Pen taken). A pen
--   idle for longer is released by the rename, so the writer's next autosave cannot put the old
--   title back.
--   D2 A. The DM erases one change from the history (redact_chronicle_revision) or one version of
--   a chapter (redact_chronicle_chapter_version). The entry stays, says it was erased, and can no
--   longer be read or restored. The element's current state does not change.
--   D3 A. Thread kinds, map zones and named albums can be DM only (set_chronicle_*_secret, DM
--   only). A DM-only kind hides its threads (and their notes) from Players; a DM-only album hides
--   the pictures that are only in DM-only albums (they become DM-only pictures). Players never
--   read, edit or remove a DM-only kind, zone or album, nor put a thread or a picture in one.
--   L2 A. Deleting a chapter keeps it 30 days: delete_chronicle_chapter stores the chapter with its
--   versions, authors, margin notes, DM notes and session links, and restore_chronicle_chapter
--   puts it back (DM only, as deleting). list_chronicle_removed_chapters lists them for the DM.
--   Security M1. A super admin's username no longer reaches people who share no campaign with them:
--   a change made through admin access shows as made by the DM, without a name.
--   Data m1. save_chronicle_episode refuses a new number for an episode that anything names.
--   Locks. save_chronicle_chapter, archive_chronicle_person, delete_chronicle_fact and
--   remove_chronicle_picture take the campaign lock first, as every other chronicle write does, so
--   two writes can no longer wait on each other.
--
-- Actor matrix (unchanged gate: the DM, or an active member while the DM has the module on).
--   redact_*, set_chronicle_*_secret, restore_chronicle_chapter, list_chronicle_removed_chapters:
--   the campaign DM only (Forbidden for Players, outsiders and another campaign's DM; anon has no
--   execute). A Player touching a DM-only kind, zone or album gets Unavailable, as for any hidden
--   element.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing existing is deleted. To undo: drop the new functions, the guard triggers and
-- the tombstone table, drop the dm_only columns of chronicle_thread_kinds, chronicle_zones and
-- chronicle_albums and the redacted_at column of chronicle_chapter_versions, and apply again the
-- earlier definitions of the replaced functions (named in each comment below).
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.chronicle_thread_kinds add column if not exists dm_only boolean not null default false;
alter table public.chronicle_zones add column if not exists dm_only boolean not null default false;
alter table public.chronicle_albums add column if not exists dm_only boolean not null default false;
alter table private.chronicle_chapter_versions add column if not exists redacted_at timestamptz;

create table if not exists private.chronicle_chapter_tombstones (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  chapter_id uuid not null,
  title text not null,
  episode smallint,
  chapter jsonb not null,
  versions jsonb not null,
  authors jsonb not null,
  book_notes jsonb not null,
  dm_notes jsonb not null,
  sessions uuid[] not null default '{}',
  deleted_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz not null default now(),
  primary key (campaign_id, chapter_id)
);
create index if not exists chronicle_chapter_tombstones_age
  on private.chronicle_chapter_tombstones (campaign_id, deleted_at);
create index if not exists chronicle_chapter_tombstones_deleted_by
  on private.chronicle_chapter_tombstones (deleted_by);
alter table private.chronicle_chapter_tombstones enable row level security;
revoke all on private.chronicle_chapter_tombstones from public, anon, authenticated;

/** Security M1: an author as the viewer may know them. A super admin who shares no campaign with
    the viewer acted through admin access: the change reads as the DM's, without a name.
    Replaces 20270110120000_chronicles_cast.sql. */
create or replace function private.chronicle_author(author uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if author is null then return null; end if;
  if author is distinct from (select auth.uid())
      and exists (select 1 from private.super_admins s where s.user_id = author)
      and not exists (select 1 from public.campaign_members theirs
        join public.campaign_members mine on mine.campaign_id = theirs.campaign_id
        where theirs.user_id = author and theirs.active
          and mine.user_id = (select auth.uid()) and mine.active) then
    return jsonb_build_object('id', author, 'name', null);
  end if;
  return jsonb_build_object('id', author,
    'name', (select p.username from public.profiles p where p.user_id = author));
end;
$fn$;

/** Whether anything still names an episode number (the E1 rule of delete_chronicle_episode). */
create or replace function private.chronicle_episode_in_use(target_campaign uuid, target_number smallint)
returns boolean
language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from public.chronicle_chapters c
        where c.campaign_id = target_campaign and c.episode = target_number)
    or exists (select 1 from public.chronicle_pictures p
        where p.campaign_id = target_campaign and p.episode = target_number and p.removed_at is null)
    or exists (select 1 from public.chronicle_facts f
        where f.campaign_id = target_campaign
          and (f.from_episode = target_number or f.until_episode = target_number))
    or exists (select 1 from public.chronicle_people p
        where p.campaign_id = target_campaign and p.first_episode = target_number)
    or exists (select 1 from public.chronicle_threads t
        where t.campaign_id = target_campaign
          and (t.from_episode = target_number or t.until_episode = target_number))
    or exists (select 1 from public.chronicle_plots p
        where p.campaign_id = target_campaign
          and (p.from_episode = target_number or p.closed_episode = target_number))
    or exists (select 1 from public.chronicle_sessions s
        where s.campaign_id = target_campaign and s.episode = target_number);
$fn$;

/** Creates or edits an episode; a number in use cannot change (data m1).
    Replaces 20270110120000_chronicles_cast.sql. */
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
    if current.number <> new_number and private.chronicle_episode_in_use(target_campaign, current.number) then
      raise exception 'Episode in use' using errcode = 'P0001'; end if;
    update public.chronicle_episodes e set number = new_number, title = new_title, played_on = new_date,
        revision = e.revision + 1, updated_by = (select auth.uid()), updated_at = now()
      where e.id = target_episode returning * into saved;
    perform private.chronicle_log(target_campaign, 'episode', target_episode, 'update', false,
      private.chronicle_episode_snapshot(saved.id), false);
  end if;
  return private.chronicle_episode_json(target_episode);
end;
$fn$;

/** D1 A: an episode renamed from the episodes sheet renames its only chapter, unless its pen is in
    use. Replaces 20270122120000_chronicle_groups_and_titles.sql. */
create or replace function private.chronicle_episode_names_chapter() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare target public.chronicle_chapters;
begin
  if new.title = '' then return null; end if;
  if (select count(*) from public.chronicle_chapters c
      where c.campaign_id = new.campaign_id and c.episode = new.number) <> 1 then return null; end if;
  begin
    select * into target from public.chronicle_chapters c
      where c.campaign_id = new.campaign_id and c.episode = new.number for update nowait;
  exception when lock_not_available then
    raise exception 'Pen taken' using errcode = 'P0001';
  end;
  if target.title = new.title then return null; end if;
  -- Someone writing now (the renamer too, from another tab or device) keeps the title: their
  -- next save would put theirs back. An idle pen is let go, so a late save fails as the pen's.
  if target.writer is not null and target.writer_seen_at > now() - interval '2 minutes' then
    raise exception 'Pen taken' using errcode = 'P0001'; end if;
  update public.chronicle_chapters c set title = new.title, revision = c.revision + 1,
      writer = null, writer_since = null, writer_seen_at = null,
      updated_by = coalesce((select auth.uid()), c.updated_by), updated_at = now()
    where c.id = target.id;
  perform private.chronicle_book_signal(new.campaign_id);
  return null;
end;
$fn$;

/** Saves the chapter; the campaign lock first, as every chronicle write (locks).
    Replaces 20270116120000_chronicles_book.sql. */
create or replace function public.save_chronicle_chapter(target_campaign uuid, target_chapter uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_chapters; saved public.chronicle_chapters;
  new_episode smallint; new_title text; new_summary text; new_cover uuid; new_body jsonb;
begin
  if target_chapter is null or expected_revision is null or jsonb_typeof(payload) is distinct from 'object' then
    perform private.chronicle_book_invalid(); end if;
  new_episode := private.chronicle_episode_number(payload->'episode', true);
  if new_episode > 999 then perform private.chronicle_book_invalid(); end if;
  new_title := private.check_text(payload->>'title', 160, true);
  if jsonb_typeof(payload->'summary') is distinct from 'string' then perform private.chronicle_book_invalid(); end if;
  new_summary := private.check_text(payload->>'summary', 600, true);
  if payload->'cover_id' is null or jsonb_typeof(payload->'cover_id') = 'null' then new_cover := null;
  else new_cover := private.chronicle_uuid(payload->'cover_id'); end if;
  new_body := private.chronicle_book_body(payload->'body');

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_chapters c
    where c.id = target_chapter and c.campaign_id = target_campaign for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if current.writer is distinct from (select auth.uid()) then
    raise exception 'Pen taken' using errcode = 'P0001'; end if;
  if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if new_cover is null and current.cover_id is not null and not exists (
      select 1 from public.chronicle_pictures p where p.id = current.cover_id
        and p.removed_at is null and (dm or not p.dm_only)) then
    new_cover := current.cover_id; end if;
  perform private.chronicle_book_refs(target_campaign, new_body, current.body, new_cover, current.cover_id);

  update public.chronicle_chapters c set episode = new_episode, title = new_title, summary = new_summary,
      cover_id = new_cover, body = new_body, revision = c.revision + 1, writer_seen_at = now(),
      updated_by = (select auth.uid()), updated_at = now()
    where c.id = target_chapter returning * into saved;
  perform private.chronicle_chapter_version(saved, 'write', null);
  perform private.chronicle_book_signal(target_campaign);
  return private.chronicle_chapter_json(target_chapter, dm);
end;
$fn$;

/** Archives or brings back a person; the campaign lock first (locks).
    Replaces 20270110120000_chronicles_cast.sql. */
create or replace function public.archive_chronicle_person(target_campaign uuid, target_person uuid,
  expected_revision bigint, archived boolean) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_people;
  saved public.chronicle_people;
begin
  if archived is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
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

/** Deletes a fact; the campaign lock first (locks). Replaces 20270110120000_chronicles_cast.sql. */
create or replace function public.delete_chronicle_fact(target_campaign uuid, target_fact uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_facts;
  secret boolean; snap jsonb;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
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

/** Removes a picture to Removed or brings it back; the campaign lock first (locks).
    Replaces 20270111120000_chronicles_album.sql. */
create or replace function public.remove_chronicle_picture(target_campaign uuid, target_picture uuid,
  expected_revision bigint, removed boolean) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_pictures;
begin
  if removed is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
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

-- D3 A: DM-only kinds, zones and albums.

/** Whether a thread is hidden from Players: DM only, its kind is, or one of its people is.
    Replaces 20270112120000_chronicles_threads.sql. */
create or replace function private.chronicle_thread_secret(target uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return coalesce((select t.dm_only
      or exists (select 1 from public.chronicle_people p where p.id in (t.from_person, t.to_person) and p.dm_only)
      or exists (select 1 from public.chronicle_thread_kinds k where k.id = t.kind_id and k.dm_only)
    from public.chronicle_threads t where t.id = target), false);
end;
$fn$;

/** Replaces 20270112120000_chronicles_threads.sql: adds dm_only. */
create or replace function private.chronicle_kind_json(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_kind_snapshot(k.id) || jsonb_build_object('id', k.id,
      'revision', k.revision, 'dm_only', k.dm_only, 'updated_at', k.updated_at,
      'updated_by', private.chronicle_author(k.updated_by))
    from public.chronicle_thread_kinds k where k.id = target);
end;
$fn$;

/** Replaces 20270112120000_chronicles_threads.sql: adds dm_only. */
create or replace function private.chronicle_zone_json(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select private.chronicle_zone_snapshot(z.id) || jsonb_build_object('id', z.id,
      'revision', z.revision, 'dm_only', z.dm_only, 'updated_at', z.updated_at,
      'updated_by', private.chronicle_author(z.updated_by))
    from public.chronicle_zones z where z.id = target);
end;
$fn$;

/** The map as the caller may read it; DM-only kinds and zones stay with the DM.
    Replaces 20270112120000_chronicles_threads.sql. */
create or replace function public.get_chronicle_map(target_campaign uuid, locale text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  perform private.chronicle_seed_kinds(target_campaign, case when locale = 'en' then 'en' else 'es' end);
  return jsonb_build_object('dm', dm,
    'revision', coalesce((select s.revision from public.chronicle_signals s
      where s.campaign_id = target_campaign), 0),
    'kinds', coalesce((select jsonb_agg(private.chronicle_kind_json(k.id) order by k.position, k.name)
      from public.chronicle_thread_kinds k where k.campaign_id = target_campaign
        and (dm or not k.dm_only)), '[]'::jsonb),
    'threads', coalesce((select jsonb_agg(private.chronicle_thread_json(t.id, dm) order by t.from_episode, t.id)
      from public.chronicle_threads t where t.campaign_id = target_campaign
        and (dm or not private.chronicle_thread_secret(t.id))), '[]'::jsonb),
    'stickies', coalesce((select jsonb_agg(private.chronicle_sticky_json(s.id, dm) order by s.created_at, s.id)
      from public.chronicle_stickies s where s.campaign_id = target_campaign
        and (dm or not private.chronicle_sticky_secret(s.id))), '[]'::jsonb),
    'zones', coalesce((select jsonb_agg(private.chronicle_zone_json(z.id) order by z.created_at, z.id)
      from public.chronicle_zones z where z.campaign_id = target_campaign
        and (dm or not z.dm_only)), '[]'::jsonb),
    'plots', coalesce((select jsonb_agg(private.chronicle_plot_json(p.id, dm) order by p.from_episode, p.id)
      from public.chronicle_plots p where p.campaign_id = target_campaign and (dm or not p.dm_only)), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(private.chronicle_position_json(p.person_id) order by p.person_id)
      from public.chronicle_positions p where p.campaign_id = target_campaign
        and private.chronicle_person_visible(target_campaign, p.person_id, dm)), '[]'::jsonb));
end;
$fn$;

/** Whether the viewer may read an element's history now; DM-only kinds and zones are the DM's.
    Replaces 20270112120000_chronicles_threads.sql. */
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

/** A Player never edits, removes or reveals a DM-only kind, zone or album. */
create or replace function private.chronicle_secret_guard() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if (select auth.uid()) is not null and not private.is_campaign_dm(old.campaign_id)
      and (old.dm_only or (tg_op = 'UPDATE' and new.dm_only is distinct from old.dm_only)) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return coalesce(new, old);
end;
$fn$;

drop trigger if exists chronicle_kind_secret_guard on public.chronicle_thread_kinds;
create trigger chronicle_kind_secret_guard before update or delete on public.chronicle_thread_kinds
  for each row execute function private.chronicle_secret_guard();
drop trigger if exists chronicle_zone_secret_guard on public.chronicle_zones;
create trigger chronicle_zone_secret_guard before update or delete on public.chronicle_zones
  for each row execute function private.chronicle_secret_guard();
drop trigger if exists chronicle_album_secret_guard on public.chronicle_albums;
create trigger chronicle_album_secret_guard before update or delete on public.chronicle_albums
  for each row execute function private.chronicle_secret_guard();

/** A Player never puts a thread in a DM-only kind. */
create or replace function private.chronicle_thread_kind_guard() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if (select auth.uid()) is not null and not private.is_campaign_dm(new.campaign_id)
      and (tg_op = 'INSERT' or new.kind_id is distinct from old.kind_id)
      and exists (select 1 from public.chronicle_thread_kinds k where k.id = new.kind_id and k.dm_only) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return new;
end;
$fn$;

drop trigger if exists chronicle_thread_kind_guard on public.chronicle_threads;
create trigger chronicle_thread_kind_guard before insert or update of kind_id on public.chronicle_threads
  for each row execute function private.chronicle_thread_kind_guard();

/** A Player's album list never names a DM-only album, and keeps the ones the DM set. */
create or replace function private.chronicle_picture_album_guard() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare hidden text[];
begin
  if (select auth.uid()) is null or private.is_campaign_dm(new.campaign_id) then return new; end if;
  select coalesce(array_agg(a.id::text), '{}') into hidden from public.chronicle_albums a
    where a.campaign_id = new.campaign_id and a.dm_only;
  if exists (select 1 from unnest(new.albums) x where x = any(hidden)
      and (tg_op = 'INSERT' or not x = any(old.albums))) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if tg_op = 'UPDATE' then
    new.albums := new.albums || coalesce((select array_agg(x) from unnest(old.albums) x
      where x = any(hidden) and not x = any(new.albums)), '{}');
  end if;
  return new;
end;
$fn$;

drop trigger if exists chronicle_picture_album_guard on public.chronicle_pictures;
create trigger chronicle_picture_album_guard before insert or update of albums on public.chronicle_pictures
  for each row execute function private.chronicle_picture_album_guard();

/** A picture as the viewer may read it; DM-only albums are left out for Players.
    Replaces 20270111120000_chronicles_album.sql. */
create or replace function private.chronicle_picture_json(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('id', p.id, 'episode', p.episode, 'caption', p.caption,
      'alt', p.alt,
      'albums', coalesce((select jsonb_agg(x) from unnest(p.albums) x
        where dm or not exists (select 1 from public.chronicle_albums a
          where a.id::text = x and a.dm_only)), '[]'::jsonb),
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

/** The album of a campaign as the caller may read it. Replaces 20270111120000_chronicles_album.sql. */
create or replace function public.get_chronicle_album(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  return jsonb_build_object('dm', dm,
    'revision', coalesce((select s.revision from public.chronicle_signals s
      where s.campaign_id = target_campaign), 0),
    'albums', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
        'revision', a.revision, 'dm_only', a.dm_only) order by lower(a.name))
      from public.chronicle_albums a where a.campaign_id = target_campaign and (dm or not a.dm_only)),
      '[]'::jsonb),
    'pictures', coalesce((select jsonb_agg(private.chronicle_picture_json(p.id, dm)
        order by p.episode desc nulls last, p.created_at, p.id)
      from public.chronicle_pictures p
     where p.campaign_id = target_campaign and (dm or not p.dm_only)), '[]'::jsonb));
end;
$fn$;

/** D3 A: the DM hides a thread kind (and its threads) or shows it again. Showing a kind does not
    show the threads the DM hid one by one. */
create or replace function public.set_chronicle_kind_secret(target_campaign uuid, target_kind uuid,
  expected_revision bigint, secret boolean) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_thread_kinds;
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if secret is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_thread_kinds k
    where k.id = target_kind and k.campaign_id = target_campaign for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if current.dm_only = secret then return private.chronicle_kind_json(target_kind); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  update public.chronicle_thread_kinds k set dm_only = secret, revision = k.revision + 1,
      updated_by = (select auth.uid()), updated_at = now()
    where k.id = target_kind;
  perform private.chronicle_log(target_campaign, 'kind', target_kind, 'update', secret,
    private.chronicle_kind_snapshot(target_kind), current.dm_only);
  if secret then
    -- The threads' history (and their notes') goes with them.
    update private.chronicle_revisions r set dm_only = true
     where r.campaign_id = target_campaign and not r.dm_only
       and ((r.element_kind = 'thread' and r.element_id in (select t.id from public.chronicle_threads t
             where t.kind_id = target_kind))
         or (r.element_kind = 'sticky' and r.snapshot->>'thread_id' in (select t.id::text
             from public.chronicle_threads t where t.kind_id = target_kind)));
  end if;
  return private.chronicle_kind_json(target_kind);
end;
$fn$;

/** D3 A: the DM hides a map zone or shows it again. */
create or replace function public.set_chronicle_zone_secret(target_campaign uuid, target_zone uuid,
  expected_revision bigint, secret boolean) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_zones;
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if secret is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_zones z
    where z.id = target_zone and z.campaign_id = target_campaign for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if current.dm_only = secret then return private.chronicle_zone_json(target_zone); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  update public.chronicle_zones z set dm_only = secret, revision = z.revision + 1,
      updated_by = (select auth.uid()), updated_at = now()
    where z.id = target_zone;
  perform private.chronicle_log(target_campaign, 'zone', target_zone, 'update', secret,
    private.chronicle_zone_snapshot(target_zone), current.dm_only);
  return private.chronicle_zone_json(target_zone);
end;
$fn$;

/** D3 A: the DM hides a named album or shows it again. Hiding it hides the pictures that are only
    in DM-only albums; showing it shows none of them back (each is shown from the album). */
create or replace function public.set_chronicle_album_secret(target_campaign uuid, target_album uuid,
  expected_revision bigint, secret boolean) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_albums;
  hidden text[];
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if secret is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_albums a
    where a.id = target_album and a.campaign_id = target_campaign for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if current.dm_only <> secret then
    if expected_revision is null or current.revision <> expected_revision then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_albums a set dm_only = secret, revision = a.revision + 1, updated_at = now()
      where a.id = target_album;
    if secret then
      select coalesce(array_agg(a.id::text), '{}') into hidden from public.chronicle_albums a
        where a.campaign_id = target_campaign and a.dm_only;
      update public.chronicle_pictures p set dm_only = true, revision = p.revision + 1,
          updated_by = (select auth.uid()), updated_at = now()
        where p.campaign_id = target_campaign and not p.dm_only and target_album::text = any(p.albums)
          and p.albums <@ hidden;
    end if;
    perform private.chronicle_signal(target_campaign);
  end if;
  return (select jsonb_build_object('id', a.id, 'name', a.name, 'revision', a.revision, 'dm_only', a.dm_only)
    from public.chronicle_albums a where a.id = target_album);
end;
$fn$;

-- D2 A: erasing a change from the history.

/** The DM erases one logged change: it stays in the list as erased, and cannot be read or
    restored. */
create or replace function public.redact_chronicle_revision(target_campaign uuid, target_revision bigint)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  update private.chronicle_revisions r set snapshot = jsonb_build_object('redacted', true)
    where r.campaign_id = target_campaign and r.id = target_revision;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', target_revision, 'redacted', true);
end;
$fn$;

/** Reapplies a logged snapshot as a new change; an erased one cannot be restored.
    Replaces 20270112120000_chronicles_threads.sql. */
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

/** A save lands in a version; an erased version is never written over.
    Replaces 20270116120000_chronicles_book.sql. */
create or replace function private.chronicle_chapter_version(saved public.chronicle_chapters,
  verb text, source bigint) returns void
language plpgsql security definer set search_path = '' as $fn$
declare latest private.chronicle_chapter_versions;
begin
  select * into latest from private.chronicle_chapter_versions v
    where v.chapter_id = saved.id order by v.id desc limit 1;
  if verb = 'write' and found and latest.action = 'write' and latest.author = (select auth.uid())
      and latest.redacted_at is null
      and ((latest.created_at >= saved.writer_since and latest.created_at > now() - interval '30 minutes')
        or latest.body = saved.body) then
    update private.chronicle_chapter_versions v set episode = saved.episode, title = saved.title,
        summary = saved.summary, cover_id = saved.cover_id, body = saved.body, updated_at = now()
      where v.chapter_id = saved.id and v.id = latest.id;
  else
    insert into private.chronicle_chapter_versions (campaign_id, chapter_id, id, action, restored_from,
        episode, title, summary, cover_id, body, author)
      values (saved.campaign_id, saved.id, coalesce(latest.id, 0) + 1, verb, source, saved.episode,
        saved.title, saved.summary, saved.cover_id, saved.body, (select auth.uid()));
    delete from private.chronicle_chapter_versions v
      where v.chapter_id = saved.id
        and v.id not in (select v2.id from private.chronicle_chapter_versions v2
          where v2.chapter_id = saved.id order by v2.id desc limit 30)
        and v.id <> (select min(v3.id) from private.chronicle_chapter_versions v3 where v3.chapter_id = saved.id)
        and v.id not in (select d.first_id from (
            select min(v4.id) as first_id, (v4.created_at at time zone 'UTC')::date as day
              from private.chronicle_chapter_versions v4 where v4.chapter_id = saved.id
              group by 2 order by 2 desc limit 60) d);
  end if;
  insert into private.chronicle_chapter_authors (campaign_id, chapter_id, user_id)
    values (saved.campaign_id, saved.id, (select auth.uid()))
    on conflict (chapter_id, user_id) do nothing;
  perform private.chronicle_book_quota(saved.campaign_id, saved.id);
end;
$fn$;

/** The DM erases one version of a chapter: its text goes, the entry says so. */
create or replace function public.redact_chronicle_chapter_version(target_campaign uuid,
  target_chapter uuid, target_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  update private.chronicle_chapter_versions v set title = '', summary = '', cover_id = null,
      body = '{"type": "doc", "content": []}'::jsonb, redacted_at = now()
    where v.campaign_id = target_campaign and v.chapter_id = target_chapter and v.id = target_version;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  perform private.chronicle_book_signal(target_campaign);
  return jsonb_build_object('id', target_version, 'redacted', true);
end;
$fn$;

/** The versions of a chapter, newest first, without their bodies; erased ones say so.
    Replaces 20270116120000_chronicles_book.sql. */
create or replace function public.list_chronicle_chapter_versions(target_campaign uuid, target_chapter uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  if not exists (select 1 from public.chronicle_chapters c
      where c.id = target_chapter and c.campaign_id = target_campaign) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'action', v.action,
      'restored_from', v.restored_from, 'title', v.title, 'author', private.chronicle_author(v.author),
      'created_at', v.created_at, 'updated_at', v.updated_at, 'redacted', v.redacted_at is not null)
      order by v.id desc)
    from private.chronicle_chapter_versions v where v.chapter_id = target_chapter), '[]'::jsonb);
end;
$fn$;

/** One version with its body; an erased one cannot be opened.
    Replaces 20270116120000_chronicles_book.sql. */
create or replace function public.get_chronicle_chapter_version(target_campaign uuid, target_chapter uuid,
  target_version bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); found_version private.chronicle_chapter_versions;
begin
  select v.* into found_version from private.chronicle_chapter_versions v
    join public.chronicle_chapters c on c.id = v.chapter_id
    where v.chapter_id = target_chapter and v.id = target_version and c.campaign_id = target_campaign;
  if not found or found_version.redacted_at is not null then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', found_version.id, 'action', found_version.action,
    'restored_from', found_version.restored_from, 'episode', found_version.episode,
    'title', found_version.title, 'summary', found_version.summary, 'body', found_version.body,
    'author', private.chronicle_author(found_version.author), 'created_at', found_version.created_at,
    'updated_at', found_version.updated_at,
    'pictures', private.chronicle_book_picture_list(target_campaign,
      private.chronicle_book_pictures(found_version.body), dm));
end;
$fn$;

/** Copies a version into the chapter; an erased one cannot be restored.
    Replaces 20270116120000_chronicles_book.sql. */
create or replace function public.restore_chronicle_chapter_version(target_campaign uuid,
  target_chapter uuid, target_version bigint, expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  me uuid := (select auth.uid());
  current public.chronicle_chapters; saved public.chronicle_chapters;
  source private.chronicle_chapter_versions;
begin
  if expected_revision is null then perform private.chronicle_book_invalid(); end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_chapters c
    where c.id = target_chapter and c.campaign_id = target_campaign for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  select * into source from private.chronicle_chapter_versions v
    where v.chapter_id = target_chapter and v.id = target_version;
  if not found or source.redacted_at is not null then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if not (current.writer is null or current.writer = me
      or current.writer_seen_at < now() - interval '2 minutes') then
    raise exception 'Pen taken' using errcode = 'P0001'; end if;
  if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  perform private.chronicle_book_body(source.body);
  perform private.chronicle_book_refs(target_campaign, source.body, current.body,
    (select p.id from public.chronicle_pictures p where p.id = source.cover_id), current.cover_id);
  update public.chronicle_chapters c set episode = source.episode, title = source.title,
      summary = source.summary,
      cover_id = (select p.id from public.chronicle_pictures p where p.id = source.cover_id),
      body = source.body, revision = c.revision + 1,
      writer = case when c.writer = me then me else null end,
      writer_since = case when c.writer = me then c.writer_since else null end,
      writer_seen_at = case when c.writer = me then now() else null end,
      updated_by = me, updated_at = now()
    where c.id = target_chapter returning * into saved;
  perform private.chronicle_chapter_version(saved, 'restore', source.id);
  perform private.chronicle_book_signal(target_campaign);
  return private.chronicle_chapter_json(target_chapter, dm);
end;
$fn$;

-- L2 A: a deleted chapter is kept 30 days.

/** Deletes a chapter (DM only) and keeps it 30 days to be put back.
    Replaces 20270116120000_chronicles_book.sql. */
create or replace function public.delete_chronicle_chapter(target_campaign uuid, target_chapter uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_chapters;
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_chapters c
    where c.id = target_chapter and c.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_chapter, 'deleted', true); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  delete from private.chronicle_chapter_tombstones t
    where t.campaign_id = target_campaign and t.deleted_at < now() - interval '30 days';
  insert into private.chronicle_chapter_tombstones (campaign_id, chapter_id, title, episode, chapter,
      versions, authors, book_notes, dm_notes, sessions, deleted_by)
    values (target_campaign, target_chapter, current.title, current.episode, to_jsonb(current),
      coalesce((select jsonb_agg(to_jsonb(v)) from private.chronicle_chapter_versions v
        where v.chapter_id = target_chapter), '[]'::jsonb),
      coalesce((select jsonb_agg(to_jsonb(a)) from private.chronicle_chapter_authors a
        where a.chapter_id = target_chapter), '[]'::jsonb),
      coalesce((select jsonb_agg(to_jsonb(n)) from public.chronicle_book_notes n
        where n.campaign_id = target_campaign and n.chapter_id = target_chapter), '[]'::jsonb),
      coalesce((select jsonb_agg(to_jsonb(n)) from private.chronicle_dm_notes n
        where n.campaign_id = target_campaign and n.chapter_id = target_chapter), '[]'::jsonb),
      coalesce((select array_agg(s.id) from public.chronicle_sessions s
        where s.campaign_id = target_campaign and s.chapter_id = target_chapter), '{}'),
      (select auth.uid()))
    on conflict (campaign_id, chapter_id) do update set title = excluded.title, episode = excluded.episode,
      chapter = excluded.chapter, versions = excluded.versions, authors = excluded.authors,
      book_notes = excluded.book_notes, dm_notes = excluded.dm_notes, sessions = excluded.sessions,
      deleted_by = excluded.deleted_by, deleted_at = now();
  delete from public.chronicle_chapters c where c.id = target_chapter;
  perform private.chronicle_book_reordered(target_campaign);
  perform private.chronicle_book_signal(target_campaign);
  return jsonb_build_object('id', target_chapter, 'deleted', true);
end;
$fn$;

/** The chapters the DM deleted in the last 30 days, newest first. */
create or replace function public.list_chronicle_removed_chapters(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.chapter_id, 'title', t.title,
      'episode', t.episode, 'deleted_at', t.deleted_at,
      'deleted_by', private.chronicle_author(t.deleted_by)) order by t.deleted_at desc)
    from private.chronicle_chapter_tombstones t
   where t.campaign_id = target_campaign and t.deleted_at >= now() - interval '30 days'), '[]'::jsonb);
end;
$fn$;

/** Puts a deleted chapter back where it was, with its versions, authors, notes and sessions
    (DM only). The pen starts free; a cover that left the album is dropped. */
create or replace function public.restore_chronicle_chapter(target_campaign uuid, target_chapter uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); stone private.chronicle_chapter_tombstones;
  row_data public.chronicle_chapters;
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if exists (select 1 from public.chronicle_chapters c
      where c.id = target_chapter and c.campaign_id = target_campaign) then
    return private.chronicle_chapter_json(target_chapter, dm); end if;
  if exists (select 1 from public.chronicle_chapters c where c.id = target_chapter) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  select * into stone from private.chronicle_chapter_tombstones t
    where t.campaign_id = target_campaign and t.chapter_id = target_chapter
      and t.deleted_at >= now() - interval '30 days' for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if (select count(*) from public.chronicle_chapters c where c.campaign_id = target_campaign) >= 500 then
    raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
  row_data := jsonb_populate_record(null::public.chronicle_chapters,
    private.chronicle_forget_missing(jsonb_build_array(stone.chapter), array['created_by'])->0);
  if row_data.cover_id is not null and not exists (select 1 from public.chronicle_pictures p
      where p.id = row_data.cover_id and p.campaign_id = target_campaign) then
    row_data.cover_id := null; end if;
  row_data.writer := null; row_data.writer_since := null; row_data.writer_seen_at := null;
  row_data.requested_by := null; row_data.requested_at := null;
  row_data.revision := row_data.revision + 1;
  row_data.updated_by := (select auth.uid()); row_data.updated_at := now();
  insert into public.chronicle_chapters select row_data.*;
  insert into private.chronicle_chapter_versions
    select * from jsonb_populate_recordset(null::private.chronicle_chapter_versions,
      private.chronicle_forget_missing(stone.versions, array['author'])) v
    where v.cover_id is null or exists (select 1 from public.chronicle_pictures p where p.id = v.cover_id)
  on conflict do nothing;
  insert into private.chronicle_chapter_versions
    select v.campaign_id, v.chapter_id, v.id, v.action, v.restored_from, v.episode, v.title, v.summary,
      null, v.body, v.author, v.created_at, v.updated_at, v.redacted_at
    from jsonb_populate_recordset(null::private.chronicle_chapter_versions,
      private.chronicle_forget_missing(stone.versions, array['author'])) v
    where v.cover_id is not null and not exists (select 1 from public.chronicle_pictures p where p.id = v.cover_id)
  on conflict do nothing;
  insert into private.chronicle_chapter_authors
    select a.* from jsonb_populate_recordset(null::private.chronicle_chapter_authors, stone.authors) a
    where exists (select 1 from auth.users u where u.id = a.user_id)
  on conflict do nothing;
  insert into public.chronicle_book_notes
    select * from jsonb_populate_recordset(null::public.chronicle_book_notes,
      private.chronicle_forget_missing(stone.book_notes, array['created_by', 'updated_by']))
  on conflict do nothing;
  insert into private.chronicle_dm_notes
    select * from jsonb_populate_recordset(null::private.chronicle_dm_notes,
      private.chronicle_forget_missing(stone.dm_notes, array['created_by', 'updated_by']))
  on conflict do nothing;
  update public.chronicle_sessions s set chapter_id = target_chapter
    where s.campaign_id = target_campaign and s.id = any(stone.sessions) and s.chapter_id is null;
  delete from private.chronicle_chapter_tombstones t
    where t.campaign_id = target_campaign and t.chapter_id = target_chapter;
  perform private.chronicle_book_quota(target_campaign, target_chapter);
  perform private.chronicle_book_renumber(target_campaign);
  perform private.chronicle_book_reordered(target_campaign);
  perform private.chronicle_book_signal(target_campaign);
  return private.chronicle_chapter_json(target_chapter, dm);
end;
$fn$;

/** The log, extended for D3: a change to a DM-only kind or zone is DM-only too, and so is the
    deletion of one (its last logged state says it was hidden). Replaces
    20270112120000_chronicles_threads.sql. */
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

/** Deletes a kind. Threads that use it move to move_to first; without one, 'Kind in use'. The
    threads of a DM-only kind stay DM-only where they land, and a Player's threads only go to a kind
    the Player can see. Replaces 20270112120000_chronicles_threads.sql. */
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
      from public.chronicle_thread_kinds k where k.id = move_to and k.campaign_id = target_campaign
        and (dm or not k.dm_only))) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  -- The map always keeps one kind, so threads can always move.
  if not exists (select 1 from public.chronicle_thread_kinds k
      where k.campaign_id = target_campaign and k.id <> target_kind) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if exists (select 1 from public.chronicle_threads t where t.kind_id = target_kind
      and (dm or not private.chronicle_thread_secret(t.id))) and move_to is null then
    raise exception 'Kind in use' using errcode = 'P0001'; end if;
  if exists (select 1 from public.chronicle_threads t where t.kind_id = target_kind) then
    move_to := coalesce(move_to, (select k.id from public.chronicle_thread_kinds k
      where k.campaign_id = target_campaign and k.id <> target_kind and (dm or not k.dm_only)
      order by k.position, k.name, k.id limit 1));
    if move_to is null then raise exception 'Kind in use' using errcode = 'P0001'; end if;
    for thread in select t.id from public.chronicle_threads t where t.kind_id = target_kind for update loop
      secret := private.chronicle_thread_secret(thread.id);
      update public.chronicle_threads t set kind_id = move_to, dm_only = t.dm_only or current.dm_only,
          revision = t.revision + 1, updated_by = (select auth.uid()), updated_at = now()
        where t.id = thread.id;
      perform private.chronicle_log(target_campaign, 'thread', thread.id, 'update', secret,
        private.chronicle_thread_snapshot(thread.id), secret);
    end loop;
  end if;
  snap := private.chronicle_kind_snapshot(target_kind);
  delete from public.chronicle_thread_kinds k where k.id = target_kind;
  perform private.chronicle_log(target_campaign, 'kind', target_kind, 'delete', current.dm_only, snap,
    current.dm_only);
  return jsonb_build_object('id', target_kind, 'deleted', true);
end;
$fn$;

/** Rows kept as JSON lose the ids of accounts deleted since (their foreign keys would refuse them). */
create or replace function private.chronicle_forget_missing(items jsonb, user_keys text[]) returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select coalesce(jsonb_agg((select coalesce(jsonb_object_agg(e.key,
      case when e.key = any(user_keys) and jsonb_typeof(e.value) = 'string'
          and not exists (select 1 from auth.users u where u.id::text = e.value #>> '{}')
        then 'null'::jsonb else e.value end), '{}'::jsonb)
    from jsonb_each(item) e)), '[]'::jsonb)
  from jsonb_array_elements(items) item;
$fn$;

revoke all on function private.chronicle_forget_missing(jsonb, text[]) from public, anon, authenticated;
revoke all on function private.chronicle_episode_in_use(uuid, smallint),
  private.chronicle_secret_guard(), private.chronicle_thread_kind_guard(),
  private.chronicle_picture_album_guard() from public, anon, authenticated;
revoke all on function public.set_chronicle_kind_secret(uuid, uuid, bigint, boolean),
  public.set_chronicle_zone_secret(uuid, uuid, bigint, boolean),
  public.set_chronicle_album_secret(uuid, uuid, bigint, boolean),
  public.redact_chronicle_revision(uuid, bigint),
  public.redact_chronicle_chapter_version(uuid, uuid, bigint),
  public.list_chronicle_removed_chapters(uuid),
  public.restore_chronicle_chapter(uuid, uuid) from public, anon;
grant execute on function public.set_chronicle_kind_secret(uuid, uuid, bigint, boolean),
  public.set_chronicle_zone_secret(uuid, uuid, bigint, boolean),
  public.set_chronicle_album_secret(uuid, uuid, bigint, boolean),
  public.redact_chronicle_revision(uuid, bigint),
  public.redact_chronicle_chapter_version(uuid, uuid, bigint),
  public.list_chronicle_removed_chapters(uuid),
  public.restore_chronicle_chapter(uuid, uuid) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_thread_kinds') is null
        or to_regclass('pre.chronicle_zones') is null
        or to_regclass('pre.chronicle_albums') is null
        or to_regclass('pre.chronicle_sessions') is null
        or to_regclass('pre_private.chronicle_chapter_versions') is null
        or to_regclass('pre_private.chronicle_dm_notes') is null
        or to_regclass('pre_private.super_admins') is null
        or to_regprocedure('pre.delete_chronicle_episode(uuid,uuid,bigint)') is null then
      raise exception 'Incomplete PRE chronicle prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account takes it off the removed chapters in PRE too (production's foreign key
-- does it there); old removed chapters, DM notes included, go with the daily retention run.
do $retention$
declare env text; priv text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    priv := case when env = 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.chronicle_chapter_tombstones') is null then continue; end if;
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is not null then
      def := pg_get_functiondef(fn);
      if strpos(def, '.chronicle_chapter_tombstones') = 0 then
        anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
        if strpos(def, anchor) = 0 then
          raise exception 'delete_my_account changed: % not found', anchor; end if;
        execute replace(def, anchor, format(
          'update %1$s.chronicle_chapter_tombstones set deleted_by = null where deleted_by = viewer; %2$s',
          priv, anchor));
      end if;
    end if;
    fn := to_regprocedure(priv || '.prune_stale_rows()');
    if fn is not null then
      def := pg_get_functiondef(fn);
      if strpos(def, '.chronicle_chapter_tombstones') = 0 then
        anchor := 'delete from ' || priv || '.account_deletion_requests r';
        if strpos(def, anchor) = 0 then
          raise exception 'prune_stale_rows changed: % not found', anchor; end if;
        execute replace(def, anchor, format(
          'delete from %1$s.chronicle_chapter_tombstones t where t.deleted_at < now() - interval ''30 days''; %2$s',
          priv, anchor));
      end if;
    end if;
  end loop;
end;
$retention$;
