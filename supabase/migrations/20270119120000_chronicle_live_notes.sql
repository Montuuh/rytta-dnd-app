-- RYT-218: live notes during the session become the chapter draft at session close (ADR 065,
-- section "Live notes and the session draft", owner answers of 4 December 2026).
--
-- What. During play the whole table takes short notes: a line of text with mentions of the cast, a
-- milestone of one person, or a picture of the album. The first note of a campaign opens its live
-- session for the episode after the last one; there is one open session per campaign. Each note
-- keeps its author and the moment it was taken on the device, so notes sent late from an offline
-- queue still sort where they were taken. A milestone note saves its milestone fact at once (through
-- save_chronicle_fact, with its history), so the life line changes during play. A picture note
-- links a picture already added to the album. The DM may keep a note DM only.
--
-- Closing the session (the Chapter step of the ADR 049 close) creates the chapter through
-- create_chronicle_chapter and writes its body through save_chronicle_chapter: one paragraph per
-- text note, a milestone block per milestone, a picture block per picture, in the order the notes
-- were taken, and every DM-only note as a DM page note after the block before it. A session closes
-- once: a retried close returns the chapter of the first one, so each session has one draft.
-- Correcting the episode at close moves the session's milestones and pictures to it. Notes stay
-- with the session, which keeps the chapter's id, and get_chronicle_session_notes reads them back.
--
-- Mentions in a note are written @{person-uuid} in its body. A note everyone sees may mention,
-- tag or show only what everyone sees (no DM-only person, fact or picture), the same rule as a
-- chapter body, so the draft always passes its checks.
--
-- Data. public.chronicle_sessions and public.chronicle_session_notes, RLS on, no client grants:
-- reads through get_chronicle_live and get_chronicle_session_notes, writes through
-- add_chronicle_live_note, delete_chronicle_live_note and close_chronicle_session (security
-- definer, search_path ''). public.chronicle_signals gains live_revision, bumped by shared notes and
-- by a close; a DM-only note bumps nothing, so Players learn nothing of it.
--
-- Actor matrix (the RYT-213 gate: the DM, or an active member while the DM has 'chronicles' in the
-- campaign's player modules).
--   anon: no table access, no function execution.
--   outsider, inactive member, DM of another campaign: every RPC raises Forbidden.
--   Player: reads the open session and its shared notes, adds notes, deletes their own notes while
--     the session is open; a DM-only note, a DM-only reference or closing the session is refused.
--     Reads the shared notes of a closed session through its chapter.
--   DM (also through admin access): everything, deletes anyone's note while the session is open,
--     closes the session.
--
-- Writes. Adding is idempotent on the client-generated note id: the same note sent again returns
-- the first one; a different note under that id is refused ('Stale revision'). Deleting a note
-- that is gone answers deleted. Deleting a milestone note deletes its fact while nobody changed it.
-- Limits: 250 notes per session (the draft fits the body cap), 25000 notes and 1000 sessions per
-- campaign, 20 mentions per note.
--
-- Account deletion. Author columns reference auth.users with on delete set null; in PRE,
-- delete_my_account clears them too.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing existing is deleted or rewritten; chronicle_signals gains a column. To undo:
-- drop the two tables, the new functions and the column.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.chronicle_signals add column if not exists live_revision bigint not null default 1;
alter table public.chronicle_signals drop constraint if exists chronicle_signals_live_revision;
alter table public.chronicle_signals add constraint chronicle_signals_live_revision
  check (live_revision between 1 and 9007199254740991);

create table if not exists public.chronicle_sessions (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  episode smallint not null check (episode between 1 and 999),
  opened_by uuid references auth.users(id) on delete set null,
  opened_at timestamptz not null default now(),
  closed_by uuid references auth.users(id) on delete set null,
  closed_at timestamptz,
  chapter_id uuid,
  unique (campaign_id, id),
  foreign key (campaign_id, chapter_id) references public.chronicle_chapters (campaign_id, id)
    on delete set null (chapter_id)
);
create unique index if not exists chronicle_sessions_open on public.chronicle_sessions (campaign_id)
  where closed_at is null;
create index if not exists chronicle_sessions_chapter on public.chronicle_sessions (campaign_id, chapter_id);
create index if not exists chronicle_sessions_opened_by on public.chronicle_sessions (opened_by);
create index if not exists chronicle_sessions_closed_by on public.chronicle_sessions (closed_by);
alter table public.chronicle_sessions enable row level security;
revoke all on public.chronicle_sessions from public, anon, authenticated;
comment on table public.chronicle_sessions is
  'RYT-218 live sessions of a chronicle; one open per campaign. No client grants.';

create table if not exists public.chronicle_session_notes (
  id uuid primary key,
  campaign_id uuid not null,
  session_id uuid not null,
  kind text not null check (kind in ('text', 'milestone', 'picture')),
  body text not null check (char_length(body) <= 1000),
  person_id uuid,
  fact_id uuid references public.chronicle_facts(id) on delete set null,
  picture_id uuid,
  dm_only boolean not null default false,
  noted_at timestamptz not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (campaign_id, session_id) references public.chronicle_sessions (campaign_id, id) on delete cascade,
  foreign key (campaign_id, person_id) references public.chronicle_people (campaign_id, id)
    on delete set null (person_id),
  foreign key (campaign_id, picture_id) references public.chronicle_pictures (campaign_id, id)
    on delete set null (picture_id),
  check (kind = 'picture' or body <> ''),
  check (kind <> 'picture' or not dm_only)
);
create index if not exists chronicle_session_notes_order
  on public.chronicle_session_notes (session_id, noted_at, created_at, id);
create index if not exists chronicle_session_notes_session on public.chronicle_session_notes (campaign_id, session_id);
create index if not exists chronicle_session_notes_person on public.chronicle_session_notes (campaign_id, person_id);
create index if not exists chronicle_session_notes_picture on public.chronicle_session_notes (campaign_id, picture_id);
create index if not exists chronicle_session_notes_fact on public.chronicle_session_notes (fact_id);
create index if not exists chronicle_session_notes_created_by on public.chronicle_session_notes (created_by);
alter table public.chronicle_session_notes enable row level security;
revoke all on public.chronicle_session_notes from public, anon, authenticated;
comment on table public.chronicle_session_notes is
  'RYT-218 live notes of a session; dm_only rows never reach Players. No client grants.';

/** Bumps the live notes signal (a shared note added or deleted, a session opened or closed). */
create or replace function private.chronicle_live_signal(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  insert into public.chronicle_signals (campaign_id) values (target_campaign)
    on conflict (campaign_id) do update
      set live_revision = public.chronicle_signals.live_revision + 1, updated_at = now();
end;
$fn$;

/** The episode after the last one the chronicle knows. */
create or replace function private.chronicle_live_next_episode(target_campaign uuid) returns smallint
language sql stable security definer set search_path = '' as $fn$
  select least(999, greatest(
    coalesce((select max(e.number) from public.chronicle_episodes e where e.campaign_id = target_campaign), 0),
    coalesce((select max(c.episode) from public.chronicle_chapters c where c.campaign_id = target_campaign), 0)) + 1)::smallint
$fn$;

/** The person ids a note body mentions as @{uuid}. */
create or replace function private.chronicle_live_mentions(value text) returns uuid[]
language sql immutable set search_path = '' as $fn$
  select coalesce(array_agg(m[1]::uuid), '{}')
    from regexp_matches(coalesce(value, ''),
      '@[{]([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[}]', 'gi') m
$fn$;

/** A note body as book inline nodes: text and mentions; a mention of someone the shared book may
    not name becomes nothing. */
create or replace function private.chronicle_live_inline(target_campaign uuid, value text) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare
  nodes jsonb := '[]'::jsonb; rest text := coalesce(value, ''); m text[]; who uuid;
begin
  loop
    m := regexp_match(rest,
      '^(.*?)@[{]([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[}](.*)$', 'i');
    if m is null then exit; end if;
    if m[1] <> '' then nodes := nodes || jsonb_build_array(jsonb_build_object('type', 'text', 'text', m[1])); end if;
    who := m[2]::uuid;
    if exists (select 1 from public.chronicle_people p where p.id = who
        and p.campaign_id = target_campaign and not p.dm_only) then
      nodes := nodes || jsonb_build_array(jsonb_build_object('type', 'mention', 'attrs', jsonb_build_object('id', who)));
    end if;
    rest := m[3];
  end loop;
  if rest <> '' then nodes := nodes || jsonb_build_array(jsonb_build_object('type', 'text', 'text', rest)); end if;
  return nodes;
end;
$fn$;

/** A note body as plain text for a DM note: mentions become names. */
create or replace function private.chronicle_live_plain(target_campaign uuid, value text) returns text
language plpgsql stable security definer set search_path = '' as $fn$
declare
  out text := ''; rest text := coalesce(value, ''); m text[];
begin
  loop
    m := regexp_match(rest,
      '^(.*?)@[{]([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[}](.*)$', 'i');
    if m is null then exit; end if;
    out := out || m[1] || coalesce((select p.name from public.chronicle_people p
      where p.id = m[2]::uuid and p.campaign_id = target_campaign), '');
    rest := m[3];
  end loop;
  return out || rest;
end;
$fn$;

/** Whether a shared note now shows something the DM has hidden since: a milestone whose fact or
    person is DM only, or a picture that is DM only. Players do not receive such a note. */
create or replace function private.chronicle_live_hidden(target uuid) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from public.chronicle_session_notes n
    where n.id = target and (
      (n.kind = 'milestone' and (
        exists (select 1 from public.chronicle_facts f where f.id = n.fact_id and f.dm_only)
        or exists (select 1 from public.chronicle_people p where p.id = n.person_id and p.dm_only)))
      or (n.kind = 'picture' and exists (select 1 from public.chronicle_pictures p
        where p.id = n.picture_id and p.dm_only))))
$fn$;

/** A note body as a Player may read it: mentions of people now hidden or gone are dropped. */
create or replace function private.chronicle_live_shared_body(target_campaign uuid, value text) returns text
language plpgsql stable security definer set search_path = '' as $fn$
declare
  out text := ''; rest text := coalesce(value, ''); m text[];
begin
  loop
    m := regexp_match(rest,
      '^(.*?)(@[{]([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[}])(.*)$', 'i');
    if m is null then exit; end if;
    out := out || m[1] || case when exists (select 1 from public.chronicle_people p
      where p.id = m[3]::uuid and p.campaign_id = target_campaign and not p.dm_only) then m[2] else '' end;
    rest := m[4];
  end loop;
  return out || rest;
end;
$fn$;

/** A note as the viewer may read it; a DM-only one, or one showing what the DM has hidden since,
    for the DM only. */
create or replace function private.chronicle_live_note_json(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('id', n.id, 'session_id', n.session_id, 'kind', n.kind,
      'body', case when dm then n.body else private.chronicle_live_shared_body(n.campaign_id, n.body) end,
      'person_id', n.person_id, 'fact_id', n.fact_id,
      'picture', case when n.picture_id is null then null else private.chronicle_picture_json(n.picture_id, dm) end,
      'dm_only', n.dm_only, 'noted_at', n.noted_at, 'created_by', private.chronicle_author(n.created_by),
      'created_at', n.created_at)
    from public.chronicle_session_notes n
    where n.id = target and (dm or (not n.dm_only and not private.chronicle_live_hidden(n.id))));
end;
$fn$;

/** A session as the viewer may read it. A Player sees it start with the first note they may read,
    so a DM note that opened it shows neither its time nor its author. */
create or replace function private.chronicle_live_session_json(target uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare first_note public.chronicle_session_notes;
begin
  if not dm then
    select n.* into first_note from public.chronicle_session_notes n
      where n.session_id = target and not n.dm_only and not private.chronicle_live_hidden(n.id)
      order by n.noted_at, n.created_at, n.id limit 1;
  end if;
  return (select jsonb_build_object('id', s.id, 'episode', s.episode,
      'opened_at', case when dm or first_note.id is null then s.opened_at else first_note.noted_at end,
      'opened_by', private.chronicle_author(case when dm then s.opened_by else first_note.created_by end),
      'closed_at', s.closed_at, 'closed_by', private.chronicle_author(s.closed_by), 'chapter_id', s.chapter_id)
    from public.chronicle_sessions s where s.id = target);
end;
$fn$;

create or replace function private.chronicle_live_notes(target_session uuid, dm boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select coalesce(jsonb_agg(private.chronicle_live_note_json(n.id, dm)
      order by n.noted_at, n.created_at, n.id), '[]'::jsonb)
    from public.chronicle_session_notes n where n.session_id = target_session
      and (dm or (not n.dm_only and not private.chronicle_live_hidden(n.id))));
end;
$fn$;

/** The open session of a campaign and its notes as the caller may read them, or no session and the
    episode the next one would be. */
create or replace function public.get_chronicle_live(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); open_id uuid;
begin
  select s.id into open_id from public.chronicle_sessions s
    where s.campaign_id = target_campaign and s.closed_at is null;
  -- A session holding only DM notes stays out of a Player's sight.
  if open_id is not null and not dm and not exists (select 1 from public.chronicle_session_notes n
      where n.session_id = open_id and not n.dm_only and not private.chronicle_live_hidden(n.id)) then
    open_id := null;
  end if;
  return jsonb_build_object('now', now(), 'dm', dm,
    'next_episode', private.chronicle_live_next_episode(target_campaign),
    'session', case when open_id is null then null else private.chronicle_live_session_json(open_id, dm) end,
    'notes', case when open_id is null then '[]'::jsonb else private.chronicle_live_notes(open_id, dm) end);
end;
$fn$;

/** The notes of the session a chapter was drafted from, read only; no session gives none. */
create or replace function public.get_chronicle_session_notes(target_campaign uuid, target_chapter uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); found_id uuid;
begin
  if not exists (select 1 from public.chronicle_chapters c
      where c.id = target_chapter and c.campaign_id = target_campaign) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  select s.id into found_id from public.chronicle_sessions s
    where s.campaign_id = target_campaign and s.chapter_id = target_chapter
    order by s.closed_at desc nulls last limit 1;
  return jsonb_build_object(
    'session', case when found_id is null then null else private.chronicle_live_session_json(found_id, dm) end,
    'notes', case when found_id is null then '[]'::jsonb else private.chronicle_live_notes(found_id, dm) end);
end;
$fn$;

/** Adds a note to the campaign's open session, opening one for the next episode when there is none.
    payload: kind ('text', 'milestone' or 'picture'), body, person_id and fact_id (a milestone),
    picture_id (a picture), dm_only, noted_at (when it was taken on the device). Idempotent on the
    note id. Returns the note and its session. */
create or replace function public.add_chronicle_live_note(target_campaign uuid, target_note uuid,
  payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  me uuid := (select auth.uid());
  existing public.chronicle_session_notes; s public.chronicle_sessions;
  new_kind text; new_body text; new_person uuid; new_fact uuid; new_picture uuid; new_secret boolean;
  noted timestamptz; refs uuid[];
begin
  if target_note is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_kind := payload->>'kind';
  if new_kind is null or new_kind not in ('text', 'milestone', 'picture') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_secret := (payload->>'dm_only')::boolean;
  if new_secret and not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if new_secret and new_kind = 'picture' then raise exception 'Invalid request' using errcode = '22023'; end if;
  new_body := private.check_text(payload->>'body', case when new_kind = 'text' then 1000 else 280 end,
    new_kind = 'picture');
  if new_kind <> 'text' and strpos(new_body, '@{') > 0 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if new_kind = 'milestone' then
    new_person := private.chronicle_uuid(payload->'person_id');
    new_fact := private.chronicle_uuid(payload->'fact_id');
  elsif payload->'person_id' is not null and jsonb_typeof(payload->'person_id') <> 'null' then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  if new_kind = 'picture' then new_picture := private.chronicle_uuid(payload->'picture_id'); end if;
  if jsonb_typeof(payload->'noted_at') is distinct from 'string' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  begin noted := (payload->>'noted_at')::timestamptz;
  exception when others then raise exception 'Invalid request' using errcode = '22023'; end;
  noted := greatest(least(noted, now()), now() - interval '12 hours');

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into existing from public.chronicle_session_notes n where n.id = target_note;
  if found then
    if existing.campaign_id <> target_campaign or existing.created_by is distinct from me
        or existing.kind <> new_kind or existing.body <> new_body or existing.dm_only <> new_secret
        or existing.person_id is distinct from new_person or existing.picture_id is distinct from new_picture
        or (new_kind = 'milestone' and existing.fact_id is distinct from new_fact) then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    return jsonb_build_object('note', private.chronicle_live_note_json(target_note, dm),
      'session', private.chronicle_live_session_json(existing.session_id, dm));
  end if;

  refs := private.chronicle_live_mentions(new_body);
  if cardinality(refs) > 20 then raise exception 'Invalid request' using errcode = '22023'; end if;
  if exists (select 1 from unnest(refs) u(ref) where not exists (
      select 1 from public.chronicle_people p where p.id = u.ref and p.campaign_id = target_campaign
        and (new_secret or not p.dm_only))) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if new_kind = 'milestone' and not exists (select 1 from public.chronicle_people p
      where p.id = new_person and p.campaign_id = target_campaign and (new_secret or not p.dm_only)) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if new_kind = 'picture' and not exists (select 1 from public.chronicle_pictures p
      where p.id = new_picture and p.campaign_id = target_campaign and not p.dm_only and p.removed_at is null) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if (select count(*) from public.chronicle_session_notes n where n.campaign_id = target_campaign) >= 25000 then
    raise exception 'Quota exceeded' using errcode = 'P0001'; end if;

  select * into s from public.chronicle_sessions x
    where x.campaign_id = target_campaign and x.closed_at is null;
  if not found then
    if (select count(*) from public.chronicle_sessions x where x.campaign_id = target_campaign) >= 1000 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_sessions (id, campaign_id, episode, opened_by, opened_at)
      values (gen_random_uuid(), target_campaign, private.chronicle_live_next_episode(target_campaign), me, noted)
      returning * into s;
  end if;
  if (select count(*) from public.chronicle_session_notes n where n.session_id = s.id) >= 250 then
    raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
  if new_kind = 'milestone' then
    perform public.save_chronicle_fact(target_campaign, new_fact, null, jsonb_build_object(
      'person_id', new_person, 'kind', 'milestone', 'body', new_body, 'certainty', 'confirmed',
      'from_episode', s.episode, 'dm_only', new_secret));
  end if;
  insert into public.chronicle_session_notes (id, campaign_id, session_id, kind, body, person_id, fact_id,
      picture_id, dm_only, noted_at, created_by)
    values (target_note, target_campaign, s.id, new_kind, new_body, new_person, new_fact, new_picture,
      new_secret, noted, me);
  if not new_secret then perform private.chronicle_live_signal(target_campaign); end if;
  return jsonb_build_object('note', private.chronicle_live_note_json(target_note, dm),
    'session', private.chronicle_live_session_json(s.id, dm));
end;
$fn$;

/** Deletes a note of the open session: one's own, or any for the DM. A milestone note takes its
    fact with it while nobody has changed that fact. A note that is gone answers deleted. */
create or replace function public.delete_chronicle_live_note(target_campaign uuid, target_note uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  me uuid := (select auth.uid());
  n public.chronicle_session_notes; f public.chronicle_facts; closed boolean;
begin
  if target_note is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into n from public.chronicle_session_notes x
    where x.id = target_note and x.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_note, 'deleted', true); end if;
  if n.dm_only and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if not dm and n.created_by is distinct from me then raise exception 'Forbidden' using errcode = '42501'; end if;
  closed := exists (select 1 from public.chronicle_sessions s where s.id = n.session_id and s.closed_at is not null);
  -- After the close only the DM may take a note away (from the folded notes); its fact stays.
  if closed and not dm then raise exception 'Session closed' using errcode = 'P0001'; end if;
  if not dm and private.chronicle_live_hidden(n.id) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  delete from public.chronicle_session_notes x where x.id = target_note;
  if n.fact_id is not null and not closed then
    select * into f from public.chronicle_facts x where x.id = n.fact_id and x.campaign_id = target_campaign;
    if found and f.revision = 1 and f.created_by is not distinct from n.created_by then
      perform public.delete_chronicle_fact(target_campaign, f.id, 1); end if;
  end if;
  if not n.dm_only then perform private.chronicle_live_signal(target_campaign); end if;
  return jsonb_build_object('id', target_note, 'deleted', true);
end;
$fn$;

/** The DM closes the open session into a chapter draft. payload: episode, title, played_on (a date
    or null) and skip (ids of notes left out). A session closes once; closing it again returns the
    chapter it made, whatever chapter id comes with the retry. */
create or replace function public.close_chronicle_session(target_campaign uuid, target_session uuid,
  target_chapter uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  me uuid := (select auth.uid());
  s public.chronicle_sessions; n record; f public.chronicle_facts;
  new_episode smallint; new_title text; skipped uuid[] := '{}';
  body jsonb := '[]'::jsonb; block jsonb; block_id text; anchor text; anchor_index integer;
  dm_notes jsonb := '[]'::jsonb; d jsonb; text_out text; chapter jsonb;
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if target_session is null or target_chapter is null or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_episode := private.chronicle_episode_number(payload->'episode', false);
  if new_episode > 999 then raise exception 'Invalid request' using errcode = '22023'; end if;
  new_title := private.check_text(payload->>'title', 160, true);
  if payload->'skip' is not null and jsonb_typeof(payload->'skip') <> 'null' then
    if jsonb_typeof(payload->'skip') <> 'array' or jsonb_array_length(payload->'skip') > 250 then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    select coalesce(array_agg(private.chronicle_uuid(x)), '{}') into skipped
      from jsonb_array_elements(payload->'skip') x;
  end if;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into s from public.chronicle_sessions x
    where x.id = target_session and x.campaign_id = target_campaign for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if s.closed_at is not null then
    return jsonb_build_object('session', private.chronicle_live_session_json(s.id, dm),
      'chapter', case when s.chapter_id is null then null
        else private.chronicle_chapter_json(s.chapter_id, dm) end);
  end if;

  -- The episode the DM chose: the session's milestones and pictures move to it (a picture without
  -- a roll joins it too).
  if new_episode <> s.episode or exists (select 1 from public.chronicle_session_notes sn
      join public.chronicle_pictures p on p.id = sn.picture_id
      where sn.session_id = s.id and p.episode is null) then
    for f in select x.* from public.chronicle_facts x
        join public.chronicle_session_notes sn on sn.fact_id = x.id
        where sn.session_id = s.id and x.from_episode = s.episode and new_episode <> s.episode loop
      perform public.save_chronicle_fact(target_campaign, f.id, f.revision,
        jsonb_set(private.chronicle_fact_snapshot(f.id), '{from_episode}', to_jsonb(new_episode)));
    end loop;
    update public.chronicle_pictures p set episode = new_episode, revision = p.revision + 1,
        updated_by = me, updated_at = now()
      where p.campaign_id = target_campaign and (p.episode = s.episode or p.episode is null) and p.id in (
        select sn.picture_id from public.chronicle_session_notes sn where sn.session_id = s.id);
  end if;

  for n in select x.* from public.chronicle_session_notes x
      where x.session_id = s.id and x.id <> all (skipped)
      order by x.noted_at, x.created_at, x.id loop
    block_id := 'n' || replace(n.id::text, '-', '');
    block := null;
    text_out := null;
    if n.kind = 'picture' and exists (select 1 from public.chronicle_pictures p
        where p.id = n.picture_id and p.dm_only) then
      text_out := nullif(n.body, '');
    elsif n.kind = 'picture' then
      if exists (select 1 from public.chronicle_pictures p where p.id = n.picture_id
          and not p.dm_only and p.removed_at is null) then
        block := jsonb_build_object('type', 'picture', 'attrs', jsonb_build_object('id', block_id,
          'layout', 'full', 'pictures', jsonb_build_array(n.picture_id),
          'caption', nullif(n.body, '')));
      elsif n.body <> '' then
        block := jsonb_build_object('type', 'paragraph', 'attrs', jsonb_build_object('id', block_id),
          'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', n.body)));
      end if;
    elsif n.dm_only then
      text_out := case when n.kind = 'milestone'
        then coalesce((select p.name from public.chronicle_people p where p.id = n.person_id), '?')
          || ': ' || n.body
        else private.chronicle_live_plain(target_campaign, n.body) end;
    elsif n.kind = 'milestone' then
      if exists (select 1 from public.chronicle_facts x join public.chronicle_people p on p.id = x.person_id
          where x.id = n.fact_id and x.kind = 'milestone' and not x.dm_only and not p.dm_only) then
        block := jsonb_build_object('type', 'milestone', 'attrs', jsonb_build_object('id', block_id,
          'fact', n.fact_id));
      elsif exists (select 1 from public.chronicle_people p where p.id = n.person_id and not p.dm_only)
          and not exists (select 1 from public.chronicle_facts x where x.id = n.fact_id and x.dm_only) then
        -- The fact is gone, not hidden: the line stays on the page.
        block := jsonb_build_object('type', 'paragraph', 'attrs', jsonb_build_object('id', block_id),
          'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', n.body)));
      else
        text_out := coalesce((select p.name from public.chronicle_people p where p.id = n.person_id), '?')
          || ': ' || n.body;
      end if;
    else
      block := jsonb_build_object('type', 'paragraph', 'attrs', jsonb_build_object('id', block_id),
        'content', private.chronicle_live_inline(target_campaign, n.body));
    end if;
    if block is not null then
      body := body || jsonb_build_array(block);
    elsif text_out is not null and text_out <> '' then
      dm_notes := dm_notes || jsonb_build_array(jsonb_build_object('at', jsonb_array_length(body) - 1,
        'id', block_id, 'body', left(text_out, 2000)));
    end if;
  end loop;

  -- DM notes hang from the block before them; notes before any block hang from the first one, and
  -- a draft of DM notes only gets an empty paragraph to hang them from.
  if jsonb_array_length(dm_notes) > 0 and jsonb_array_length(body) = 0 then
    body := jsonb_build_array(jsonb_build_object('type', 'paragraph',
      'attrs', jsonb_build_object('id', 'n' || replace(gen_random_uuid()::text, '-', ''))));
  end if;

  perform public.create_chronicle_chapter(target_campaign, target_chapter, jsonb_build_object(
    'episode', new_episode, 'title', new_title, 'played_on', payload->'played_on'));
  chapter := public.save_chronicle_chapter(target_campaign, target_chapter, 1, jsonb_build_object(
    'episode', new_episode, 'title', new_title, 'summary', '', 'cover_id', null,
    'body', jsonb_build_object('type', 'doc', 'content', body)));
  for d in select x from jsonb_array_elements(dm_notes) x loop
    anchor_index := greatest((d->>'at')::integer, 0);
    anchor := (body->anchor_index->'attrs')->>'id';
    insert into private.chronicle_dm_notes (id, campaign_id, chapter_id, block_id, place_index, place,
        colour, body, created_by, updated_by)
      values (gen_random_uuid(), target_campaign, target_chapter, anchor, anchor_index, 'page', 'yellow',
        d->>'body', me, me);
  end loop;

  update public.chronicle_sessions x set episode = new_episode, closed_at = now(), closed_by = me,
      chapter_id = target_chapter
    where x.id = s.id;
  perform private.chronicle_live_signal(target_campaign);
  return jsonb_build_object('session', private.chronicle_live_session_json(s.id, dm),
    'chapter', private.chronicle_chapter_json(target_chapter, dm));
end;
$fn$;

revoke all on function private.chronicle_live_signal(uuid), private.chronicle_live_next_episode(uuid),
  private.chronicle_live_mentions(text), private.chronicle_live_inline(uuid, text),
  private.chronicle_live_plain(uuid, text), private.chronicle_live_note_json(uuid, boolean),
  private.chronicle_live_session_json(uuid, boolean), private.chronicle_live_notes(uuid, boolean),
  private.chronicle_live_hidden(uuid), private.chronicle_live_shared_body(uuid, text)
  from public, anon, authenticated;
revoke all on function public.get_chronicle_live(uuid), public.get_chronicle_session_notes(uuid, uuid),
  public.add_chronicle_live_note(uuid, uuid, jsonb), public.delete_chronicle_live_note(uuid, uuid),
  public.close_chronicle_session(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.get_chronicle_live(uuid), public.get_chronicle_session_notes(uuid, uuid),
  public.add_chronicle_live_note(uuid, uuid, jsonb), public.delete_chronicle_live_note(uuid, uuid),
  public.close_chronicle_session(uuid, uuid, uuid, jsonb)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_chapters') is null
        or to_regclass('pre_private.chronicle_dm_notes') is null
        or to_regprocedure('pre.create_chronicle_chapter(uuid,uuid,jsonb)') is null
        or to_regprocedure('pre.save_chronicle_chapter(uuid,uuid,bigint,jsonb)') is null
        or to_regprocedure('pre.save_chronicle_fact(uuid,uuid,bigint,jsonb)') is null
        or to_regprocedure('pre.delete_chronicle_fact(uuid,uuid,bigint)') is null
        or to_regprocedure('pre_private.chronicle_picture_json(uuid,boolean)') is null
        or to_regprocedure('pre_private.chronicle_chapter_json(uuid,boolean)') is null then
      raise exception 'Incomplete PRE live notes prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account also clears it from the sessions and their notes, in production and in
-- PRE (where the shared Auth user is not deleted).
do $deletion$
declare env text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null or to_regclass(env || '.chronicle_session_notes') is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.chronicle_session_notes') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.chronicle_sessions set opened_by = null where opened_by = viewer; '
      'update %1$s.chronicle_sessions set closed_by = null where closed_by = viewer; '
      'update %1$s.chronicle_session_notes set created_by = null where created_by = viewer; %2$s',
      env, anchor));
  end loop;
end;
$deletion$;
