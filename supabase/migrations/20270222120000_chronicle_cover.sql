-- RYT-258: Crónicas opens on a cover and grows with the table (ADR 075; owner decisions H1-H9 and
-- T1-T7 of 21 December 2026).
--
-- What.
--   - public.chronicle_chapters.written: the body holds text, a mention or a block that is not a
--     paragraph. Kept by a BEFORE trigger (not a generated column: restore_chronicle_chapter inserts
--     whole rows, and a chapter deleted before this file comes back without it).
--   - public.chronicle_chapters.shared_at: when the title and summary were last saved for the table
--     through the cover or the session close, with the module on for Players or with the DM's explicit
--     share. It marks that text: a BEFORE trigger clears it when either changes with the module off,
--     whatever writes them (the Libro, a restored version, a renamed episode, a save without share).
--     Null for every existing chapter: with the module off a Player never reads an earlier summary.
--   - private.session_publications.saved_at: when the journal's recap last changed. Null for the
--     existing ones, whose age is unknown. A recap that an older client writes after this file is the
--     newest text of the table until a later chapter is told, so nobody reads an older night instead.
--   - private.chronicle_places: which places of the module a campaign has grown (book, threads, album,
--     cast), per campaign. origin: existing (had a chronicle before this file, all four), opened
--     (someone opened it from the cover) or used (it held something Players could see, with the module
--     on for them: noted as it is written, or when the DM turns the module on). A record, so a place
--     stays after its last element goes.
--   - public.get_last_summary(target_campaign): the last told episode, or the journal's recap.
--   - public.write_chronicle_summary(...): writes title, summary and cover of a chapter without
--     sending its body, on the existing pen, revision and versions.
--   - public.open_chronicle_place(target_campaign, place): records an opened place.
--   - get_chronicles gains shelf; the chapter index entry gains written and, for the DM, shared.
--
-- Actor matrix.
--   anon: no execution, no table access.
--   outsider, inactive member, DM of another campaign: Forbidden on all three RPCs.
--   Player, module on: reads the last told episode, writes summaries, opens places; share is
--     Forbidden. The shelf counts only what Players can see, so a DM-only person, picture or thread
--     changes nothing in it and moves no signal.
--   Player, module off: get_last_summary only, and only a chapter with shared_at: its episode, title,
--     summary, dates and author, with no chapter id and no cover; else the journal's recap.
--   DM (also through admin access): everything; the shelf adds the places that hold DM-only content.
--
-- Writes. write_chronicle_summary takes the campaign lock first, as every chronicle write. It is
-- idempotent: the same account sending the same content again gets the row (and a share sent with the
-- repeat still counts). Creating a chapter for an
-- episode that has one, or moving one onto it, is a Stale revision. open_chronicle_place is an insert
-- on conflict do nothing.
--
-- Existing data. The written backfill sets that column only, so the title triggers (update of title,
-- episode) and the news trigger (insert) stay quiet and no revision, updated_at or signal moves.
-- Campaigns whose chronicle holds something Players can see get the four places. One that holds only
-- DM-only elements gets none, since its Players would learn that something is there; its DM still sees
-- the places that hold them.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing existing is deleted or rewritten. To undo: undo 20270223120000 first, apply again
-- private.chronicle_chapter_json from 20270116120000_chronicles_book.sql and public.get_chronicles from
-- 20270202120000_chronicle_factions.sql, then drop the three RPCs, the triggers
-- chronicle_chapter_written, chronicle_share_ends, chronicle_place_used and chronicle_module_on (on
-- public.campaigns), the private functions created here, the table chronicle_places and the three columns.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.chronicle_chapters add column written boolean not null default false;
alter table public.chronicle_chapters add column shared_at timestamptz;
alter table private.session_publications add column saved_at timestamptz;
comment on column public.chronicle_chapters.shared_at is
  'RYT-258: when the summary was saved for the table; null means Players without the module never read it.';
comment on column private.session_publications.saved_at is
  'RYT-258: when the recap last changed; null for a recap older than the column.';

create table private.chronicle_places (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  place text not null check (place in ('book', 'threads', 'album', 'cast')),
  origin text not null check (origin in ('existing', 'opened', 'used')),
  created_at timestamptz not null default now(),
  primary key (campaign_id, place)
);
alter table private.chronicle_places enable row level security;
revoke all on private.chronicle_places from public, anon, authenticated;
comment on table private.chronicle_places is
  'RYT-258 the places a chronicle has grown, per campaign. No client grants; read in get_chronicles.';

/** Whether a chapter body says something: text, a mention or any block that is not a paragraph. */
create function private.chronicle_body_written(body jsonb) returns boolean
language sql immutable set search_path = '' as $fn$
  select exists (select 1
    from jsonb_array_elements(case when jsonb_typeof(body->'content') = 'array'
      then body->'content' else '[]'::jsonb end) b
    where b->>'type' is distinct from 'paragraph'
      or exists (select 1
        from jsonb_array_elements(case when jsonb_typeof(b->'content') = 'array'
          then b->'content' else '[]'::jsonb end) i
        where i->>'type' = 'mention' or (i->>'type' = 'text' and i->>'text' ~ '[^[:space:]]')))
$fn$;

create function private.chronicle_chapter_written() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  new.written := private.chronicle_body_written(new.body);
  return new;
end;
$fn$;

/** Whether the DM has the chronicle on for Players. */
create function private.chronicle_on_for_players(target_campaign uuid) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from public.campaigns k
    where k.id = target_campaign and 'chronicles' = any(k.player_modules))
$fn$;

/** The mark belongs to the text that was shared: a title or summary changed out of Players' sight
    ends it, whichever function writes it. */
create function private.chronicle_share_ends() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if new.shared_at is not null and not private.chronicle_on_for_players(new.campaign_id) then
    new.shared_at := null; end if;
  return new;
end;
$fn$;

/** Whether a place holds something its reader can see. plpgsql: the PRE refresh recreates functions by
    name, and an sql body would need chronicle_thread_secret to exist first. */
create function private.chronicle_place_visible(target_campaign uuid, target_place text, dm boolean)
returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return case target_place
    when 'book' then exists (select 1 from public.chronicle_chapters c
      where c.campaign_id = target_campaign and c.written)
    when 'cast' then exists (select 1 from public.chronicle_people p
      where p.campaign_id = target_campaign and (dm or not p.dm_only))
    when 'album' then exists (select 1 from public.chronicle_pictures p
      where p.campaign_id = target_campaign and (dm or not p.dm_only))
    when 'threads' then exists (select 1 from public.chronicle_threads t
      where t.campaign_id = target_campaign and (dm or not private.chronicle_thread_secret(t.id)))
    else false end;
end;
$fn$;

/** Records which of these places hold something Players can see, only while they have the module: a
    place filled and hidden again before that would tell them something was there. */
create function private.chronicle_note_places(target_campaign uuid, spots text[]) returns void
language plpgsql security definer set search_path = '' as $fn$
declare spot text;
begin
  if not private.chronicle_on_for_players(target_campaign) then return; end if;
  foreach spot in array spots loop
    if exists (select 1 from private.chronicle_places p
          where p.campaign_id = target_campaign and p.place = spot and p.origin <> 'opened')
        or not private.chronicle_place_visible(target_campaign, spot, false) then
      continue; end if;
    insert into private.chronicle_places (campaign_id, place, origin) values (target_campaign, spot, 'used')
      on conflict (campaign_id, place) do nothing;
    if not found then
      update private.chronicle_places p set origin = 'used'
        where p.campaign_id = target_campaign and p.place = spot and p.origin = 'opened';
    elsif spot = 'book' then
      -- A chapter moves only the book's half of the signal; the other writes signal the rest already.
      perform private.chronicle_signal(target_campaign);
    end if;
  end loop;
end;
$fn$;

/** People and thread kinds count for the threads too: revealing one can bring out its threads. */
create function private.chronicle_place_used() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.chronicle_note_places(new.campaign_id, case tg_table_name
    when 'chronicle_people' then array['cast', 'threads']
    when 'chronicle_pictures' then array['album']
    when 'chronicle_chapters' then array['book']
    else array['threads'] end);
  return null;
end;
$fn$;

/** Turning the module on for Players records what they find there. */
create function private.chronicle_module_on() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.chronicle_note_places(new.id, array['book', 'threads', 'album', 'cast']);
  return null;
end;
$fn$;

update public.chronicle_chapters c set written = true where private.chronicle_body_written(c.body);

insert into private.chronicle_places (campaign_id, place, origin)
  select c.id, p.place, 'existing'
    from public.campaigns c cross join unnest(array['book', 'threads', 'album', 'cast']) p(place)
    where exists (select 1 from public.chronicle_episodes x where x.campaign_id = c.id)
      or exists (select 1 from public.chronicle_chapters x where x.campaign_id = c.id)
      or exists (select 1 from public.chronicle_book_parts x where x.campaign_id = c.id)
      or private.chronicle_place_visible(c.id, 'cast', false)
      or private.chronicle_place_visible(c.id, 'album', false)
      or private.chronicle_place_visible(c.id, 'threads', false)
      or exists (select 1 from public.chronicle_session_notes n where n.campaign_id = c.id
        and not n.dm_only and not private.chronicle_live_hidden(n.id));

create trigger chronicle_chapter_written before insert or update of body on public.chronicle_chapters
  for each row execute function private.chronicle_chapter_written();
create trigger chronicle_share_ends before update of title, summary on public.chronicle_chapters
  for each row when (old.title is distinct from new.title or old.summary is distinct from new.summary)
  execute function private.chronicle_share_ends();
create trigger chronicle_module_on after update of player_modules on public.campaigns
  for each row when ('chronicles' = any(new.player_modules) and not ('chronicles' = any(old.player_modules)))
  execute function private.chronicle_module_on();
create trigger chronicle_place_used after insert or update of body on public.chronicle_chapters
  for each row when (new.written) execute function private.chronicle_place_used();
create trigger chronicle_place_used after insert or update of dm_only on public.chronicle_people
  for each row when (not new.dm_only) execute function private.chronicle_place_used();
create trigger chronicle_place_used after insert or update of dm_only on public.chronicle_pictures
  for each row when (not new.dm_only) execute function private.chronicle_place_used();
create trigger chronicle_place_used after insert or update of dm_only, kind_id, from_person, to_person
  on public.chronicle_threads
  for each row when (not new.dm_only) execute function private.chronicle_place_used();
create trigger chronicle_place_used after update of dm_only on public.chronicle_thread_kinds
  for each row when (old.dm_only and not new.dm_only) execute function private.chronicle_place_used();

/** The chapter of the last told episode: the highest episode with a summary; one without an episode
    only when no other has a summary. shared_only: only summaries saved for the table. */
create function private.chronicle_last_told(target_campaign uuid, shared_only boolean) returns uuid
language sql stable security definer set search_path = '' as $fn$
  select c.id from public.chronicle_chapters c
    where c.campaign_id = target_campaign and c.summary ~ '[^[:space:]]'
      and (not shared_only or c.shared_at is not null)
    order by c.episode desc nulls last, c.position desc, c.id desc limit 1
$fn$;

/** Marks a chapter's summary as saved for the table, or takes the mark away: an empty summary and an
    explicit share false never stay shared. With the module off only an explicit share true marks it;
    without one, chronicle_share_ends has already decided. */
create function private.chronicle_share_summary(target_campaign uuid, target_chapter uuid, share boolean,
  changed boolean) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  update public.chronicle_chapters c set shared_at = case
      when c.summary !~ '[^[:space:]]' or share is false then null
      when coalesce(share, false) or private.chronicle_on_for_players(target_campaign)
        then case when changed or c.shared_at is null then now() else c.shared_at end
      else c.shared_at end
    where c.id = target_chapter and c.campaign_id = target_campaign;
end;
$fn$;

/** The cover's tabs and first steps. places: the record plus what this reader can see now. steps
    counts only what Players can see, for both roles; null for a campaign that had a chronicle, when
    the three are done, and once a second episode is told. */
create function private.chronicle_shelf(target_campaign uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare had boolean; told jsonb; met jsonb; photo jsonb; told_episodes integer; steps jsonb;
begin
  had := exists (select 1 from private.chronicle_places p
    where p.campaign_id = target_campaign and p.origin = 'existing');
  if not had then
    select count(distinct coalesce(c.episode::text, c.id::text)) into told_episodes
      from public.chronicle_chapters c
      where c.campaign_id = target_campaign and (c.summary ~ '[^[:space:]]' or c.written);
    select jsonb_build_object('by', private.chronicle_author(c.created_by), 'at', c.created_at) into told
      from public.chronicle_chapters c
      where c.campaign_id = target_campaign and (c.summary ~ '[^[:space:]]' or c.written)
      order by c.created_at, c.id limit 1;
    select jsonb_build_object('by', private.chronicle_author(p.created_by), 'at', p.created_at) into met
      from public.chronicle_people p
      where p.campaign_id = target_campaign and p.kind = 'person' and not p.dm_only
      order by p.created_at, p.id limit 1;
    select jsonb_build_object('by', private.chronicle_author(p.created_by), 'at', p.created_at) into photo
      from public.chronicle_pictures p
      where p.campaign_id = target_campaign and not p.dm_only
      order by p.created_at, p.id limit 1;
    -- A step stays done after its element goes. A visible faction explains the cast by itself.
    if met is null and exists (select 1 from private.chronicle_places p
          where p.campaign_id = target_campaign and p.place = 'cast' and p.origin = 'used')
        and not private.chronicle_place_visible(target_campaign, 'cast', false) then
      met := jsonb_build_object('by', null, 'at', null); end if;
    if photo is null and exists (select 1 from private.chronicle_places p
        where p.campaign_id = target_campaign and p.place = 'album' and p.origin = 'used') then
      photo := jsonb_build_object('by', null, 'at', null); end if;
    if told_episodes < 2 and (told is null or met is null or photo is null) then
      steps := jsonb_build_object('told', told, 'met', met, 'photo', photo); end if;
  end if;
  return jsonb_build_object('existing', had, 'steps', steps,
    'places', coalesce((select jsonb_agg(x.place order by x.n)
      from unnest(array['book', 'threads', 'album', 'cast']) with ordinality x(place, n)
      where exists (select 1 from private.chronicle_places p
          where p.campaign_id = target_campaign and p.place = x.place)
        or private.chronicle_place_visible(target_campaign, x.place, dm)), '[]'::jsonb));
end;
$fn$;

/** A chapter's index entry as the viewer may read it (no body). Replaces
    20270116120000_chronicles_book.sql: adds written and, for the DM, shared. */
create or replace function private.chronicle_chapter_json(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('id', c.id, 'position', c.position, 'episode', c.episode,
      'title', c.title, 'summary', c.summary,
      'cover', case when c.cover_id is null then null else (select private.chronicle_picture_json(c.cover_id, dm)
        where exists (select 1 from public.chronicle_pictures p where p.id = c.cover_id and p.removed_at is null)) end,
      'revision', c.revision,
      'writer', private.chronicle_author(c.writer), 'writer_since', c.writer_since,
      'writer_seen_at', c.writer_seen_at,
      'request', case when c.requested_by is null or c.writer is null then null else
        jsonb_build_object('by', private.chronicle_author(c.requested_by), 'at', c.requested_at) end,
      'authors', coalesce((select jsonb_agg(private.chronicle_author(a.user_id) order by a.first_at, a.user_id)
        from private.chronicle_chapter_authors a where a.chapter_id = c.id), '[]'::jsonb),
      'created_at', c.created_at, 'updated_at', c.updated_at,
      'updated_by', private.chronicle_author(c.updated_by), 'written', c.written)
      || case when dm then jsonb_build_object('shared', c.shared_at is not null) else '{}'::jsonb end
    from public.chronicle_chapters c where c.id = target);
end;
$fn$;

/** The cast, episodes and memberships the caller may see, and the shelf of the cover. Replaces
    20270202120000_chronicle_factions.sql. */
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
      '[]'::jsonb),
    'shelf', private.chronicle_shelf(target_campaign, dm));
end;
$fn$;

/** Someone opens a place from the cover: it stays, for the whole table. Returns the shelf. */
create function public.open_chronicle_place(target_campaign uuid, place text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  if open_chronicle_place.place is null
      or open_chronicle_place.place not in ('book', 'threads', 'album', 'cast') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  insert into private.chronicle_places (campaign_id, place, origin)
    values (target_campaign, open_chronicle_place.place, 'opened') on conflict do nothing;
  if found then perform private.chronicle_signal(target_campaign); end if;
  return private.chronicle_shelf(target_campaign, dm);
end;
$fn$;

/** What the table reads as the last time: the last told episode, or the journal's recap while no
    episode has a summary or when the recap was written after that episode. Any active member. A
    Player without the module gets only a summary saved for the table, without its chapter id or cover. */
create function public.get_last_summary(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare inside boolean; dm boolean; c public.chronicle_chapters; r private.session_publications; answer jsonb;
begin
  if (select auth.uid()) is null or private.is_campaign_member(target_campaign) is not true then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  inside := private.can_use_chronicles(target_campaign);
  dm := private.is_campaign_dm(target_campaign);
  select * into c from public.chronicle_chapters x
    where x.id = private.chronicle_last_told(target_campaign, not inside);
  select * into r from private.session_publications x where x.campaign_id = target_campaign;
  if c.id is null and r.campaign_id is null then return null; end if;
  if c.id is null or r.saved_at > greatest(c.created_at, c.shared_at) then
    answer := jsonb_build_object('source', 'recap', 'episode', null, 'title', '', 'summary', r.recap,
      'played_on', null, 'at', r.saved_at, 'author', null);
    if inside then
      answer := answer || jsonb_build_object('chapter_id', null, 'cover', null, 'recap', null); end if;
    return answer;
  end if;
  -- created_at and created_by, not the last edit: a private correction must not show from outside.
  answer := jsonb_build_object('source', 'episode', 'episode', c.episode, 'title', c.title,
    'summary', c.summary,
    'played_on', (select e.played_on from public.chronicle_episodes e
      where e.campaign_id = target_campaign and e.number = c.episode),
    'at', coalesce(c.shared_at, c.created_at), 'author', private.chronicle_author(c.created_by));
  if inside then
    answer := answer || jsonb_build_object('chapter_id', c.id,
      'cover', private.chronicle_chapter_json(c.id, dm)->'cover', 'recap', r.recap); end if;
  return answer;
end;
$fn$;

/** Writes the header of a chapter (episode, title, summary, cover_id) without its body, taking and
    releasing the pen. expected_revision null creates it (payload.played_on dates an episode the
    chronicle does not have yet); with one, a key left out keeps its value. payload.share (DM only)
    says whether Players read it with the module off: a changed text needs it again. Returns the chapter's index entry. */
create function public.write_chronicle_summary(target_campaign uuid, target_chapter uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  me uuid := (select auth.uid());
  current public.chronicle_chapters; field text; share boolean;
  new_episode smallint; new_title text; new_summary text; new_cover uuid; same boolean;
  base bigint := 1;
begin
  if target_chapter is null or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if payload->'share' is not null and jsonb_typeof(payload->'share') <> 'null' then
    if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
    if jsonb_typeof(payload->'share') <> 'boolean' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    share := (payload->>'share')::boolean;
  end if;
  foreach field in array array['title', 'summary'] loop
    if jsonb_typeof(payload->field) is distinct from 'string'
        and (payload ? field or expected_revision is null) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
  end loop;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  -- Another campaign's chapter is never locked from here.
  select * into current from public.chronicle_chapters c
    where c.id = target_chapter and c.campaign_id = target_campaign for update;
  if current.id is null then
    if expected_revision is not null then raise exception 'Unavailable' using errcode = 'P0002'; end if;
    if exists (select 1 from public.chronicle_chapters c where c.id = target_chapter) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
  end if;

  if expected_revision is null or payload ? 'episode' then
    new_episode := private.chronicle_episode_number(payload->'episode', true);
  else new_episode := current.episode; end if;
  if payload ? 'title' then new_title := private.check_text(payload->>'title', 160, true);
  else new_title := current.title; end if;
  if payload ? 'summary' then new_summary := private.check_text(payload->>'summary', 600, true);
  else new_summary := current.summary; end if;
  if not payload ? 'cover_id' then new_cover := current.cover_id;
  elsif jsonb_typeof(payload->'cover_id') <> 'null' then
    new_cover := private.chronicle_uuid(payload->'cover_id'); end if;
  -- The rule of save_chronicle_chapter: no cover from someone who cannot see it keeps it.
  if new_cover is null and current.cover_id is not null and not exists (
      select 1 from public.chronicle_pictures p where p.id = current.cover_id
        and p.removed_at is null and (dm or not p.dm_only)) then
    new_cover := current.cover_id; end if;

  same := current.id is not null and current.updated_by = me
    and current.episode is not distinct from new_episode and current.title = new_title
    and current.summary = new_summary and current.cover_id is not distinct from new_cover;
  -- The answer of the first try was lost.
  if same and ((expected_revision is null and current.created_by = me)
      or current.revision = expected_revision + 1) then
    if share is not null then
      perform private.chronicle_share_summary(target_campaign, target_chapter, share, false); end if;
    return private.chronicle_chapter_json(target_chapter, dm); end if;
  if (expected_revision is null and current.id is not null)
      or (new_episode is not null and (expected_revision is null or new_episode is distinct from current.episode)
        and exists (select 1 from public.chronicle_chapters c where c.campaign_id = target_campaign
          and c.episode = new_episode and c.id <> target_chapter)) then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;

  if expected_revision is null then
    perform public.create_chronicle_chapter(target_campaign, target_chapter, jsonb_build_object(
      'episode', new_episode, 'title', new_title, 'played_on', payload->'played_on'));
  else
    perform public.set_chronicle_pen(target_campaign, target_chapter, 'take');
    base := expected_revision;
  end if;
  perform public.save_chronicle_chapter(target_campaign, target_chapter, base, jsonb_build_object(
    'episode', new_episode, 'title', new_title, 'summary', new_summary, 'cover_id', new_cover,
    'body', coalesce(current.body, '{"type": "doc", "content": []}'::jsonb)));
  perform private.chronicle_share_summary(target_campaign, target_chapter, share,
    current.summary is distinct from new_summary);
  perform public.set_chronicle_pen(target_campaign, target_chapter, 'release');
  -- The first steps travel with the cast, which a chapter does not reload.
  if new_summary <> '' and coalesce(current.summary, '') = '' then
    perform private.chronicle_signal(target_campaign); end if;
  return private.chronicle_chapter_json(target_chapter, dm);
end;
$fn$;

revoke all on function private.chronicle_body_written(jsonb), private.chronicle_chapter_written(),
  private.chronicle_on_for_players(uuid), private.chronicle_share_ends(),
  private.chronicle_place_visible(uuid, text, boolean), private.chronicle_place_used(),
  private.chronicle_note_places(uuid, text[]), private.chronicle_module_on(),
  private.chronicle_last_told(uuid, boolean), private.chronicle_share_summary(uuid, uuid, boolean, boolean),
  private.chronicle_shelf(uuid, boolean), private.chronicle_chapter_json(uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.get_chronicles(uuid), public.open_chronicle_place(uuid, text),
  public.get_last_summary(uuid), public.write_chronicle_summary(uuid, uuid, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.get_chronicles(uuid), public.open_chronicle_place(uuid, text),
  public.get_last_summary(uuid), public.write_chronicle_summary(uuid, uuid, bigint, jsonb)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_chapters') is null
        or to_regclass('pre.chronicle_book_parts') is null
        or to_regclass('pre.chronicle_threads') is null
        or to_regclass('pre.chronicle_memberships') is null
        or to_regclass('pre.chronicle_session_notes') is null
        or to_regclass('pre_private.session_publications') is null
        or to_regprocedure('pre_private.chronicle_gate(uuid)') is null
        or to_regprocedure('pre_private.can_use_chronicles(uuid)') is null
        or to_regprocedure('pre_private.is_campaign_member(uuid)') is null
        or to_regprocedure('pre_private.chronicle_thread_secret(uuid)') is null
        or to_regprocedure('pre_private.chronicle_live_hidden(uuid)') is null
        or to_regprocedure('pre_private.chronicle_membership_json(uuid)') is null
        or to_regprocedure('pre.create_chronicle_chapter(uuid,uuid,jsonb)') is null
        or to_regprocedure('pre.save_chronicle_chapter(uuid,uuid,bigint,jsonb)') is null
        or to_regprocedure('pre.set_chronicle_pen(uuid,uuid,text)') is null then
      raise exception 'Incomplete PRE chronicle cover prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
