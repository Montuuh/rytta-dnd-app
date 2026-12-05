-- RYT-216: Crónicas Libro, the campaign's book (ADR 065 point 7, docs/chronicles-design.md sections
-- 4 and 8).
--
-- What. The book of a campaign's chronicle: chapters (one per session, with an episode, title,
-- summary, cover picture and a body) and parts, which are headers in the same running order as the
-- chapters: a part holds the chapters that follow it until the next part, so a part can start at
-- any chapter and dragging a chapter past a header moves it into that part. A chapter body is a
-- ProseMirror document checked on every save against the allowed node types and attributes
-- (paragraph, heading 2-3, quote, bullet and numbered lists, the ⁂ separator, album pictures in
-- four layouts, bold, italic, line breaks and mentions of the cast by id) and capped at 300000
-- bytes and 30000 nodes; anything else is refused, so raw HTML or a script can never be stored.
-- Mentions and pictures are ids: a renamed person shows the new name everywhere.
--
-- One writer per chapter (L6 A). A chapter has a pen holder. Taking the pen needs it free, idle (no
-- save for two minutes) or asked for two minutes ago without an answer; the DM may always take it.
-- Asking while the holder writes records the request (an earlier request stands for its two
-- minutes), the holder answers by giving the pen or keeping it, and "Listo" releases it (to
-- whoever asked, if anyone did). Only the holder saves, with the chapter's revision; only a save
-- counts as activity.
--
-- Versions (L7 A). Every save lands in a version: saves of one writer in one turn (and within 30
-- minutes) update that version, so the list reads as writing sessions. Restoring copies an old
-- version into the chapter, checked like a save, and is itself a new version. A chapter keeps its
-- newest 30 versions, its first version and the first version of each of its last 60 days, so
-- rewriting a chapter many times in a row cannot erase what it said on earlier days. Its authors
-- are kept apart so the header still names them after old versions go. A campaign's book (bodies
-- and versions, as stored) is capped at 30 MB, and the books of one owner's campaigns at 120 MB.
--
-- Data. public.chronicle_chapters and public.chronicle_book_parts; private.chronicle_chapter_versions,
-- private.chronicle_chapter_authors and private.chronicle_book_state (the running order's revision).
-- None has a client grant: every read and write goes through security definer functions with
-- search_path ''. public.chronicle_signals gets book_revision, bumped by book changes only, so a
-- writer's autosave refreshes the book of the readers and nothing else.
--
-- Actor matrix (the RYT-213 gate: the DM, or an active member while the DM has 'chronicles' in the
-- campaign's player modules).
--   anon: no table access, no function execution.
--   outsider, inactive member, DM of another campaign: every RPC raises Forbidden.
--   Player: reads the whole book (it is what the party knows; DM notes come apart in RYT-217),
--     creates chapters and parts, writes with the pen, reorders, deletes parts, reads and restores
--     versions. A Player cannot delete a chapter (Forbidden). Nobody adds a mention of a DM-only
--     person or a DM-only or removed picture to a chapter, by a save or a restore (one the chapter
--     already has is kept); a DM-only picture or person never reaches a Player through the book's
--     picture data. A body keeps the ids it names: a Player can see that a chapter names something
--     the DM hid since, not what it is (clients never copy an album caption into a body).
--   DM (also through admin access): everything, and deletes chapters.
--
-- Writes. Saves carry the element's revision; a stale one raises 'Stale revision'. Creation is
-- idempotent on the client-generated id. Reordering carries the order revision and the complete
-- list of parts and chapters. Limits per campaign: 500 chapters, 100 parts.
--
-- Account deletion. Authors and the pen holder are references to auth.users with on delete set
-- null (authors on delete cascade); in PRE, delete_my_account clears them too.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing existing is deleted or rewritten; chronicle_signals gains a column. To undo:
-- drop the new functions and tables and the book_revision column.
do $migration$
declare ddl text := $ddl$
alter table public.chronicle_signals add column if not exists book_revision bigint not null default 1;
alter table public.chronicle_signals drop constraint if exists chronicle_signals_book_revision;
alter table public.chronicle_signals add constraint chronicle_signals_book_revision
  check (book_revision between 1 and 9007199254740991);

create table if not exists private.chronicle_book_state (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  order_revision bigint not null default 1 check (order_revision between 1 and 9007199254740991)
);
alter table private.chronicle_book_state enable row level security;
revoke all on private.chronicle_book_state from public, anon, authenticated;

create table if not exists public.chronicle_book_parts (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120 and title = btrim(title)),
  position integer not null check (position between 1 and 100000),
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, id)
);
create index if not exists chronicle_book_parts_order on public.chronicle_book_parts (campaign_id, position);
create index if not exists chronicle_book_parts_created_by on public.chronicle_book_parts (created_by);
create index if not exists chronicle_book_parts_updated_by on public.chronicle_book_parts (updated_by);
alter table public.chronicle_book_parts enable row level security;
revoke all on public.chronicle_book_parts from public, anon, authenticated;
comment on table public.chronicle_book_parts is
  'RYT-216 parts of the chronicle book, headers in the running order. No client grants.';

create table if not exists public.chronicle_chapters (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  position integer not null check (position between 1 and 100000),
  episode smallint check (episode between 1 and 999),
  title text not null default '' check (char_length(title) <= 160 and title = btrim(title)),
  summary text not null default '' check (char_length(summary) <= 600),
  cover_id uuid,
  body jsonb not null default '{"type": "doc", "content": []}'::jsonb
    check (octet_length(body::text) <= 300000),
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  stored_bytes integer not null default 0 check (stored_bytes >= 0),
  writer uuid references auth.users(id) on delete set null,
  writer_since timestamptz,
  writer_seen_at timestamptz,
  requested_by uuid references auth.users(id) on delete set null,
  requested_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, id),
  foreign key (campaign_id, cover_id) references public.chronicle_pictures (campaign_id, id)
    on delete set null (cover_id)
);
create index if not exists chronicle_chapters_order on public.chronicle_chapters (campaign_id, position);
create index if not exists chronicle_chapters_cover on public.chronicle_chapters (campaign_id, cover_id);
create index if not exists chronicle_chapters_writer on public.chronicle_chapters (writer);
create index if not exists chronicle_chapters_requested_by on public.chronicle_chapters (requested_by);
create index if not exists chronicle_chapters_created_by on public.chronicle_chapters (created_by);
create index if not exists chronicle_chapters_updated_by on public.chronicle_chapters (updated_by);
alter table public.chronicle_chapters enable row level security;
revoke all on public.chronicle_chapters from public, anon, authenticated;
comment on table public.chronicle_chapters is
  'RYT-216 chapters of the chronicle book; body is checked ProseMirror JSON. No client grants.';

create table if not exists private.chronicle_chapter_versions (
  campaign_id uuid not null,
  chapter_id uuid not null,
  id bigint not null check (id between 1 and 9007199254740991),
  action text not null check (action in ('write', 'restore')),
  restored_from bigint,
  episode smallint,
  title text not null,
  summary text not null,
  cover_id uuid,
  body jsonb not null,
  author uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (chapter_id, id),
  foreign key (campaign_id, chapter_id) references public.chronicle_chapters (campaign_id, id)
    on delete cascade
);
create index if not exists chronicle_chapter_versions_campaign
  on private.chronicle_chapter_versions (campaign_id, chapter_id);
create index if not exists chronicle_chapter_versions_author on private.chronicle_chapter_versions (author);
alter table private.chronicle_chapter_versions enable row level security;
revoke all on private.chronicle_chapter_versions from public, anon, authenticated;

create table if not exists private.chronicle_chapter_authors (
  campaign_id uuid not null,
  chapter_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  first_at timestamptz not null default now(),
  primary key (chapter_id, user_id),
  foreign key (campaign_id, chapter_id) references public.chronicle_chapters (campaign_id, id)
    on delete cascade
);
create index if not exists chronicle_chapter_authors_campaign
  on private.chronicle_chapter_authors (campaign_id, chapter_id);
create index if not exists chronicle_chapter_authors_user on private.chronicle_chapter_authors (user_id);
alter table private.chronicle_chapter_authors enable row level security;
revoke all on private.chronicle_chapter_authors from public, anon, authenticated;

/** Bumps the book's half of the signal; the rest of the chronicle does not reload. */
create or replace function private.chronicle_book_signal(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  insert into public.chronicle_signals (campaign_id) values (target_campaign)
    on conflict (campaign_id) do update
      set book_revision = public.chronicle_signals.book_revision + 1, updated_at = now();
end;
$fn$;

/** Bumps the running order's revision (any create, delete or move of a part or chapter). */
create or replace function private.chronicle_book_reordered(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  insert into private.chronicle_book_state (campaign_id, order_revision) values (target_campaign, 2)
    on conflict (campaign_id) do update
      set order_revision = private.chronicle_book_state.order_revision + 1;
end;
$fn$;

/** Numbers parts and chapters 1, 2, … in their current running order. */
create or replace function private.chronicle_book_renumber(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  with ordered as (
    select x.id, row_number() over (order by x.position, x.id) as n from (
      select c.id, c.position from public.chronicle_chapters c where c.campaign_id = target_campaign
      union all
      select p.id, p.position from public.chronicle_book_parts p where p.campaign_id = target_campaign) x)
  update public.chronicle_chapters c set position = o.n from ordered o
    where c.id = o.id and c.campaign_id = target_campaign and c.position <> o.n;
  with ordered as (
    select x.id, row_number() over (order by x.position, x.id) as n from (
      select c.id, c.position from public.chronicle_chapters c where c.campaign_id = target_campaign
      union all
      select p.id, p.position from public.chronicle_book_parts p where p.campaign_id = target_campaign) x)
  update public.chronicle_book_parts p set position = o.n from ordered o
    where p.id = o.id and p.campaign_id = target_campaign and p.position <> o.n;
end;
$fn$;

/** Records what a chapter takes on disk (body and versions) and refuses a write that makes a book
    over its cap larger: 30 MB per campaign, 120 MB across the campaigns of one owner. A write
    that does not grow the chapter always passes, so a full book can still be shortened. */
create or replace function private.chronicle_book_quota(target_campaign uuid, target_chapter uuid)
returns void
language plpgsql security definer set search_path = '' as $fn$
declare owner uuid; before integer; after integer;
begin
  -- One writer at a time per campaign measures the book, so concurrent saves cannot overshoot.
  perform pg_advisory_xact_lock(hashtextextended('chronicle_book:' || target_campaign::text, 216));
  select c.stored_bytes into before from public.chronicle_chapters c where c.id = target_chapter;
  update public.chronicle_chapters c set stored_bytes = pg_column_size(c.body)
      + coalesce((select sum(pg_column_size(v.body)) from private.chronicle_chapter_versions v
        where v.chapter_id = c.id), 0)
    where c.id = target_chapter returning c.stored_bytes into after;
  if after <= before then return; end if;
  if (select coalesce(sum(c.stored_bytes), 0) from public.chronicle_chapters c
      where c.campaign_id = target_campaign) > 30 * 1048576 then
    raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
  select k.owner_id into owner from public.campaigns k where k.id = target_campaign;
  -- The owner's books are measured one at a time too, across their campaigns.
  perform pg_advisory_xact_lock(hashtextextended('chronicle_owner:' || owner::text, 216));
  if (select coalesce(sum(c.stored_bytes), 0) from public.chronicle_chapters c
      join public.campaigns k on k.id = c.campaign_id where k.owner_id = owner) > 120 * 1048576 then
    raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
end;
$fn$;

create or replace function private.chronicle_book_invalid() returns void
language plpgsql immutable set search_path = '' as $fn$
begin
  raise exception 'Invalid request' using errcode = '22023';
end;
$fn$;

/** A block id (anchor for notes): absent, null or a short token. */
create or replace function private.chronicle_book_block_id(value jsonb) returns void
language plpgsql immutable set search_path = '' as $fn$
begin
  if value is null or jsonb_typeof(value) = 'null' then return; end if;
  if jsonb_typeof(value) <> 'string' or (value #>> '{}') !~ '^[A-Za-z0-9_-]{6,40}$' then
    perform private.chronicle_book_invalid(); end if;
end;
$fn$;

/** Checks one node of a chapter body and its children; returns how many nodes it holds.
    place: root, doc (a top-level block), quote, list, item or inline. */
create or replace function private.chronicle_book_node(node jsonb, place text, depth integer)
returns integer
language plpgsql immutable set search_path = '' as $fn$
declare
  kind text; attrs jsonb; content jsonb; child jsonb; key text; total integer := 1;
  allowed text[]; inner_place text; max_children integer; min_children integer := 0; n integer;
  picks jsonb; layout text; mark jsonb; seen text[] := '{}';
begin
  if depth > 12 or jsonb_typeof(node) is distinct from 'object'
      or jsonb_typeof(node->'type') is distinct from 'string' then
    perform private.chronicle_book_invalid(); end if;
  kind := node->>'type';
  if not ((place = 'root' and kind = 'doc')
      or (place = 'doc' and kind in ('paragraph', 'heading', 'blockquote', 'bulletList',
        'orderedList', 'asterism', 'picture'))
      or (place = 'quote' and kind = 'paragraph')
      or (place = 'list' and kind = 'listItem')
      or (place = 'item' and kind in ('paragraph', 'bulletList', 'orderedList'))
      or (place = 'inline' and kind in ('text', 'mention', 'hardBreak'))) then
    perform private.chronicle_book_invalid(); end if;
  for key in select jsonb_object_keys(node) loop
    if key not in ('type', 'attrs', 'content', 'text', 'marks')
        or (key in ('text', 'marks') and kind <> 'text') then
      perform private.chronicle_book_invalid(); end if;
  end loop;

  attrs := node->'attrs';
  if attrs is null or jsonb_typeof(attrs) = 'null' then attrs := '{}'::jsonb; end if;
  if jsonb_typeof(attrs) <> 'object' then perform private.chronicle_book_invalid(); end if;
  allowed := case kind
    when 'paragraph' then array['id'] when 'heading' then array['id', 'level']
    when 'blockquote' then array['id'] when 'bulletList' then array['id']
    when 'orderedList' then array['id', 'start', 'type'] when 'asterism' then array['id']
    when 'picture' then array['id', 'layout', 'pictures', 'caption', 'side']
    when 'mention' then array['id'] else array[]::text[] end;
  for key in select jsonb_object_keys(attrs) loop
    if not key = any (allowed) then perform private.chronicle_book_invalid(); end if;
  end loop;
  if kind <> 'mention' and 'id' = any (allowed) then
    perform private.chronicle_book_block_id(attrs->'id'); end if;

  if kind = 'heading' and (jsonb_typeof(attrs->'level') is distinct from 'number'
      or (attrs->>'level') not in ('2', '3')) then
    perform private.chronicle_book_invalid(); end if;
  if kind = 'orderedList' then
    if not (attrs->'start' is null or jsonb_typeof(attrs->'start') = 'null'
        or (jsonb_typeof(attrs->'start') = 'number' and (attrs->>'start') ~ '^[0-9]{1,4}$'
          and (attrs->>'start')::integer >= 1)) then
      perform private.chronicle_book_invalid(); end if;
    if not (attrs->'type' is null or jsonb_typeof(attrs->'type') = 'null') then
      perform private.chronicle_book_invalid(); end if;
  end if;
  if kind = 'mention' then
    if jsonb_typeof(attrs->'id') is distinct from 'string' or (attrs->>'id') !~
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      perform private.chronicle_book_invalid(); end if;
  end if;
  if kind = 'picture' then
    layout := attrs->>'layout';
    picks := attrs->'pictures';
    if jsonb_typeof(attrs->'layout') is distinct from 'string'
        or layout not in ('full', 'beside', 'gallery', 'bleed')
        or jsonb_typeof(picks) is distinct from 'array' then
      perform private.chronicle_book_invalid(); end if;
    n := jsonb_array_length(picks);
    if (layout = 'gallery' and n not between 2 and 3) or (layout <> 'gallery' and n <> 1) then
      perform private.chronicle_book_invalid(); end if;
    for child in select value from jsonb_array_elements(picks) loop
      if jsonb_typeof(child) <> 'string' or (child #>> '{}') !~
          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or (child #>> '{}') = any (seen) then
        perform private.chronicle_book_invalid(); end if;
      seen := seen || (child #>> '{}');
    end loop;
    if not (attrs->'caption' is null or jsonb_typeof(attrs->'caption') = 'null'
        or (jsonb_typeof(attrs->'caption') = 'string' and char_length(attrs->>'caption') <= 280)) then
      perform private.chronicle_book_invalid(); end if;
    if not (attrs->'side' is null or jsonb_typeof(attrs->'side') = 'null'
        or (jsonb_typeof(attrs->'side') = 'string' and (attrs->>'side') in ('start', 'end'))) then
      perform private.chronicle_book_invalid(); end if;
  end if;

  if kind = 'text' then
    if jsonb_typeof(node->'text') is distinct from 'string'
        or char_length(node->>'text') not between 1 and 20000 then
      perform private.chronicle_book_invalid(); end if;
    if node ? 'marks' and jsonb_typeof(node->'marks') <> 'null' then
      if jsonb_typeof(node->'marks') <> 'array' or jsonb_array_length(node->'marks') > 2 then
        perform private.chronicle_book_invalid(); end if;
      for mark in select value from jsonb_array_elements(node->'marks') loop
        if jsonb_typeof(mark) <> 'object' or (select count(*) from jsonb_object_keys(mark)) <> 1
            or jsonb_typeof(mark->'type') is distinct from 'string'
            or (mark->>'type') not in ('bold', 'italic') or (mark->>'type') = any (seen) then
          perform private.chronicle_book_invalid(); end if;
        seen := seen || (mark->>'type');
      end loop;
    end if;
  end if;

  inner_place := case kind
    when 'doc' then 'doc' when 'paragraph' then 'inline' when 'heading' then 'inline'
    when 'blockquote' then 'quote' when 'bulletList' then 'list' when 'orderedList' then 'list'
    when 'listItem' then 'item' else null end;
  max_children := case kind
    when 'doc' then 3000 when 'paragraph' then 4000 when 'heading' then 400
    when 'blockquote' then 100 when 'bulletList' then 500 when 'orderedList' then 500
    when 'listItem' then 20 else 0 end;
  if kind in ('blockquote', 'bulletList', 'orderedList', 'listItem') then min_children := 1; end if;
  content := node->'content';
  if content is null or jsonb_typeof(content) = 'null' then
    n := 0;
  elsif jsonb_typeof(content) <> 'array' or inner_place is null then
    perform private.chronicle_book_invalid();
  else
    n := jsonb_array_length(content);
  end if;
  if n < min_children or n > max_children then perform private.chronicle_book_invalid(); end if;
  if kind = 'listItem' and content->0->>'type' is distinct from 'paragraph' then
    perform private.chronicle_book_invalid(); end if;
  if n > 0 then
    for child in select value from jsonb_array_elements(content) loop
      total := total + private.chronicle_book_node(child, inner_place, depth + 1);
      if total > 30000 then perform private.chronicle_book_invalid(); end if;
    end loop;
  end if;
  return total;
end;
$fn$;

/** A chapter body as sent: a checked ProseMirror document within the size cap. */
create or replace function private.chronicle_book_body(value jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
begin
  if value is null or jsonb_typeof(value) <> 'object' or octet_length(value::text) > 300000 then
    perform private.chronicle_book_invalid(); end if;
  perform private.chronicle_book_node(value, 'root', 0);
  return value;
end;
$fn$;

/** The person ids a body mentions. */
create or replace function private.chronicle_book_mentions(body jsonb) returns uuid[]
language sql immutable set search_path = '' as $fn$
  select coalesce(array_agg(distinct (m->'attrs'->>'id')::uuid), '{}')
    from jsonb_path_query(body, 'strict $.** ? (@.type == "mention")') m
$fn$;

/** The picture ids a body shows. */
create or replace function private.chronicle_book_pictures(body jsonb) returns uuid[]
language sql immutable set search_path = '' as $fn$
  select coalesce(array_agg(distinct (p #>> '{}')::uuid), '{}')
    from jsonb_path_query(body, 'strict $.** ? (@.type == "picture").attrs.pictures[*]') p
$fn$;

/** Every mention is a person of the campaign, every picture one of its pictures; a new one may
    not be DM-only (nor, for a picture, removed). One the chapter already had is kept. */
create or replace function private.chronicle_book_refs(target_campaign uuid, next_body jsonb,
  kept_body jsonb, next_cover uuid, kept_cover uuid) returns void
language plpgsql stable security definer set search_path = '' as $fn$
declare
  people uuid[] := private.chronicle_book_mentions(next_body);
  kept_people uuid[] := coalesce(private.chronicle_book_mentions(kept_body), '{}');
  pictures uuid[] := private.chronicle_book_pictures(next_body);
  kept_pictures uuid[] := coalesce(private.chronicle_book_pictures(kept_body), '{}')
    || coalesce(array[kept_cover], '{}');
begin
  if cardinality(people) > 500 or cardinality(pictures) > 200 then
    perform private.chronicle_book_invalid(); end if;
  if next_cover is not null then pictures := pictures || next_cover; end if;
  if exists (select 1 from unnest(people) x where not exists (
      select 1 from public.chronicle_people p where p.id = x and p.campaign_id = target_campaign
        and (not p.dm_only or x = any (kept_people)))) then
    perform private.chronicle_book_invalid(); end if;
  if exists (select 1 from unnest(pictures) x where not exists (
      select 1 from public.chronicle_pictures p where p.id = x and p.campaign_id = target_campaign
        and ((not p.dm_only and p.removed_at is null) or x = any (kept_pictures)))) then
    perform private.chronicle_book_invalid(); end if;
end;
$fn$;

/** A chapter's index entry as the viewer may read it (no body). */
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
      'updated_by', private.chronicle_author(c.updated_by))
    from public.chronicle_chapters c where c.id = target);
end;
$fn$;

/** The pictures a body shows, as the viewer may read them; hidden or removed ones are left out. */
create or replace function private.chronicle_book_picture_list(target_campaign uuid, ids uuid[], dm boolean)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return coalesce((select jsonb_agg(private.chronicle_picture_json(p.id, dm) order by p.id)
    from public.chronicle_pictures p
    where p.campaign_id = target_campaign and p.id = any (ids) and p.removed_at is null
      and (dm or not p.dm_only)), '[]'::jsonb);
end;
$fn$;

create or replace function private.chronicle_part_json(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('id', p.id, 'title', p.title, 'position', p.position,
      'revision', p.revision, 'updated_at', p.updated_at)
    from public.chronicle_book_parts p where p.id = target);
end;
$fn$;

/** The book's index: parts and chapters in their running order, with who holds each pen. */
create or replace function public.get_chronicle_book(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign);
begin
  return jsonb_build_object('dm', dm, 'now', now(),
    'order_revision', coalesce((select s.order_revision from private.chronicle_book_state s
      where s.campaign_id = target_campaign), 1),
    'parts', coalesce((select jsonb_agg(private.chronicle_part_json(p.id) order by p.position, p.id)
      from public.chronicle_book_parts p where p.campaign_id = target_campaign), '[]'::jsonb),
    'chapters', coalesce((select jsonb_agg(private.chronicle_chapter_json(c.id, dm) order by c.position, c.id)
      from public.chronicle_chapters c where c.campaign_id = target_campaign), '[]'::jsonb));
end;
$fn$;

/** One chapter with its body and the pictures it shows. */
create or replace function public.get_chronicle_chapter(target_campaign uuid, target_chapter uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); body jsonb;
begin
  select c.body into body from public.chronicle_chapters c
    where c.id = target_chapter and c.campaign_id = target_campaign;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return private.chronicle_chapter_json(target_chapter, dm) || jsonb_build_object('now', now(),
    'body', body,
    'pictures', private.chronicle_book_picture_list(target_campaign,
      private.chronicle_book_pictures(body), dm));
end;
$fn$;

/** Creates a chapter at the end of the book with the caller holding its pen (L12 A). An episode
    number that the chronicle does not have yet is created with the date sent. Idempotent on id. */
create or replace function public.create_chronicle_chapter(target_campaign uuid, target_chapter uuid,
  payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_chapters;
  new_episode smallint; new_title text; new_date date; episode_id uuid;
begin
  if target_chapter is null or jsonb_typeof(payload) is distinct from 'object' then
    perform private.chronicle_book_invalid(); end if;
  new_episode := private.chronicle_episode_number(payload->'episode', true);
  if new_episode > 999 then perform private.chronicle_book_invalid(); end if;
  new_title := private.check_text(payload->>'title', 160, true);
  if payload->'played_on' is null or jsonb_typeof(payload->'played_on') = 'null' then new_date := null;
  elsif jsonb_typeof(payload->'played_on') <> 'string' or payload->>'played_on' !~ '^\d{4}-\d{2}-\d{2}$' then
    perform private.chronicle_book_invalid();
  else
    begin new_date := (payload->>'played_on')::date;
    exception when others then perform private.chronicle_book_invalid(); end;
  end if;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_chapters c where c.id = target_chapter;
  if found then
    if current.campaign_id <> target_campaign then perform private.chronicle_book_invalid(); end if;
    if current.created_by is distinct from (select auth.uid()) or current.revision <> 1
        or current.episode is distinct from new_episode or current.title <> new_title then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    return private.chronicle_chapter_json(target_chapter, dm);
  end if;
  if (select count(*) from public.chronicle_chapters c where c.campaign_id = target_campaign) >= 500 then
    raise exception 'Quota exceeded' using errcode = 'P0001'; end if;

  if new_episode is not null and not exists (select 1 from public.chronicle_episodes e
      where e.campaign_id = target_campaign and e.number = new_episode) then
    if (select count(*) from public.chronicle_episodes e where e.campaign_id = target_campaign) >= 500 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    episode_id := gen_random_uuid();
    insert into public.chronicle_episodes (id, campaign_id, number, title, played_on, created_by, updated_by)
      values (episode_id, target_campaign, new_episode, '', new_date, (select auth.uid()), (select auth.uid()));
    perform private.chronicle_log(target_campaign, 'episode', episode_id, 'create', false,
      private.chronicle_episode_snapshot(episode_id), false);
  end if;

  insert into public.chronicle_chapters (id, campaign_id, position, episode, title, writer,
      writer_since, writer_seen_at, created_by, updated_by)
    values (target_chapter, target_campaign,
      greatest(coalesce((select max(c.position) from public.chronicle_chapters c where c.campaign_id = target_campaign), 0),
        coalesce((select max(p.position) from public.chronicle_book_parts p where p.campaign_id = target_campaign), 0)) + 1,
      new_episode, new_title, (select auth.uid()), now(), now(), (select auth.uid()), (select auth.uid()));
  perform private.chronicle_book_renumber(target_campaign);
  perform private.chronicle_book_reordered(target_campaign);
  perform private.chronicle_book_signal(target_campaign);
  return private.chronicle_chapter_json(target_chapter, dm);
end;
$fn$;

/** Writes a version of the chapter: the same writer's saves in one turn and half an hour update
    their version, as does their save that leaves the body as it was; anything else starts a new
    one. Keeps the newest 30, the first, and the first of each of the last 60
    days on which the chapter changed. */
create or replace function private.chronicle_chapter_version(saved public.chronicle_chapters,
  verb text, source bigint) returns void
language plpgsql security definer set search_path = '' as $fn$
declare latest private.chronicle_chapter_versions;
begin
  select * into latest from private.chronicle_chapter_versions v
    where v.chapter_id = saved.id order by v.id desc limit 1;
  if verb = 'write' and found and latest.action = 'write' and latest.author = (select auth.uid())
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

/** Saves the chapter (header and body). Only the pen holder saves, with the current revision. */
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

  select * into current from public.chronicle_chapters c
    where c.id = target_chapter and c.campaign_id = target_campaign for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if current.writer is distinct from (select auth.uid()) then
    raise exception 'Pen taken' using errcode = 'P0001'; end if;
  if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  -- A writer who cannot see the cover (DM only, or removed from the album) receives none, so a
  -- null from them keeps it instead of erasing the DM's choice.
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

/** The pen of a chapter (L6 A). take: when free, idle two minutes, yours, asked for two minutes
    ago by you without an answer, or by the DM. request: takes it when it can, else asks the
    holder (an earlier request stands for its two minutes). release: the holder gives it back, to
    whoever asked if anyone did. keep: the holder answers "still writing", which clears the
    request. Only a save counts as activity; readers hear of changes to the holder or request. */
create or replace function public.set_chronicle_pen(target_campaign uuid, target_chapter uuid,
  action text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  me uuid := (select auth.uid());
  current public.chronicle_chapters;
  after public.chronicle_chapters;
  free boolean;
begin
  if action is null or action not in ('take', 'request', 'release', 'keep') then
    perform private.chronicle_book_invalid(); end if;
  select * into current from public.chronicle_chapters c
    where c.id = target_chapter and c.campaign_id = target_campaign for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  free := current.writer is null or current.writer = me
    or current.writer_seen_at < now() - interval '2 minutes'
    or (current.requested_by = me and current.requested_at < now() - interval '2 minutes')
    or (dm and action = 'take');

  if action in ('take', 'request') then
    if free then
      if current.writer is distinct from me then
        update public.chronicle_chapters c set writer = me, writer_since = now(), writer_seen_at = now(),
            requested_by = null, requested_at = null where c.id = target_chapter;
      end if;
    elsif action = 'take' then
      raise exception 'Pen taken' using errcode = 'P0001';
    elsif current.requested_by is null or (current.requested_by <> me
        and current.requested_at < now() - interval '2 minutes') then
      update public.chronicle_chapters c set requested_by = me, requested_at = now()
        where c.id = target_chapter;
    end if;
  elsif current.writer is distinct from me then
    raise exception 'Pen taken' using errcode = 'P0001';
  elsif action = 'release' then
    update public.chronicle_chapters c set writer = c.requested_by,
        writer_since = case when c.requested_by is null then null else now() end,
        writer_seen_at = case when c.requested_by is null then null else now() end,
        requested_by = null, requested_at = null
      where c.id = target_chapter;
  else
    update public.chronicle_chapters c set requested_by = null, requested_at = null
      where c.id = target_chapter;
  end if;
  select * into after from public.chronicle_chapters c where c.id = target_chapter;
  if after.writer is distinct from current.writer or after.requested_by is distinct from current.requested_by
      or after.requested_at is distinct from current.requested_at then
    perform private.chronicle_book_signal(target_campaign);
  end if;
  return private.chronicle_chapter_json(target_chapter, dm) || jsonb_build_object('now', now());
end;
$fn$;

/** Creates or renames a part. A new part starts before the chapter named in payload.before, or at
    the end of the book. Idempotent on id. */
create or replace function public.save_chronicle_part(target_campaign uuid, target_part uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  current public.chronicle_book_parts; new_title text; before uuid; spot integer;
begin
  if target_part is null or jsonb_typeof(payload) is distinct from 'object' then
    perform private.chronicle_book_invalid(); end if;
  new_title := private.check_text(payload->>'title', 120, false);
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_book_parts p where p.id = target_part for update;
  if found and current.campaign_id <> target_campaign then perform private.chronicle_book_invalid(); end if;
  if not found then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.chronicle_book_parts p where p.campaign_id = target_campaign) >= 100 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    if payload->'before' is null or jsonb_typeof(payload->'before') = 'null' then
      spot := greatest(coalesce((select max(c.position) from public.chronicle_chapters c where c.campaign_id = target_campaign), 0),
        coalesce((select max(p.position) from public.chronicle_book_parts p where p.campaign_id = target_campaign), 0)) + 1;
    else
      before := private.chronicle_uuid(payload->'before');
      select c.position into spot from public.chronicle_chapters c
        where c.id = before and c.campaign_id = target_campaign;
      if spot is null then perform private.chronicle_book_invalid(); end if;
      update public.chronicle_chapters c set position = c.position + 1
        where c.campaign_id = target_campaign and c.position >= spot;
      update public.chronicle_book_parts p set position = p.position + 1
        where p.campaign_id = target_campaign and p.position >= spot;
    end if;
    insert into public.chronicle_book_parts (id, campaign_id, title, position, created_by, updated_by)
      values (target_part, target_campaign, new_title, spot, (select auth.uid()), (select auth.uid()));
    perform private.chronicle_book_renumber(target_campaign);
    perform private.chronicle_book_reordered(target_campaign);
  else
    if expected_revision is null then
      if current.revision = 1 and current.title = new_title then
        return private.chronicle_part_json(target_part); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.chronicle_book_parts p set title = new_title, revision = p.revision + 1,
        updated_by = (select auth.uid()), updated_at = now()
      where p.id = target_part;
  end if;
  perform private.chronicle_book_signal(target_campaign);
  return private.chronicle_part_json(target_part);
end;
$fn$;

/** Deletes a part header; its chapters join the part before it. */
create or replace function public.delete_chronicle_part(target_campaign uuid, target_part uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_book_parts;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_book_parts p
    where p.id = target_part and p.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_part, 'deleted', true); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  delete from public.chronicle_book_parts p where p.id = target_part;
  perform private.chronicle_book_reordered(target_campaign);
  perform private.chronicle_book_signal(target_campaign);
  return jsonb_build_object('id', target_part, 'deleted', true);
end;
$fn$;

/** Deletes a chapter with its versions (DM only). */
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
  delete from public.chronicle_chapters c where c.id = target_chapter;
  perform private.chronicle_book_reordered(target_campaign);
  perform private.chronicle_book_signal(target_campaign);
  return jsonb_build_object('id', target_chapter, 'deleted', true);
end;
$fn$;

/** Sets the running order: entries lists every part and chapter id of the book exactly once. */
create or replace function public.order_chronicle_book(target_campaign uuid, expected_order bigint,
  entries jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  ids uuid[]; known uuid[]; current_order bigint;
begin
  if expected_order is null or jsonb_typeof(entries) is distinct from 'array'
      or jsonb_array_length(entries) > 600 then
    perform private.chronicle_book_invalid(); end if;
  select coalesce(array_agg(private.chronicle_uuid(e) order by o), '{}') into ids
    from jsonb_array_elements(entries) with ordinality as x(e, o);
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  current_order := coalesce((select s.order_revision from private.chronicle_book_state s
    where s.campaign_id = target_campaign), 1);
  if current_order <> expected_order then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  select coalesce(array_agg(k), '{}') into known from (
    select c.id k from public.chronicle_chapters c where c.campaign_id = target_campaign
    union all select p.id from public.chronicle_book_parts p where p.campaign_id = target_campaign) all_ids;
  if cardinality(ids) <> cardinality(known) or (select count(distinct x) from unnest(ids) x) <> cardinality(ids)
      or not (ids <@ known) then
    perform private.chronicle_book_invalid(); end if;
  update public.chronicle_chapters c set position = x.o
    from unnest(ids) with ordinality as x(id, o) where c.id = x.id and c.campaign_id = target_campaign;
  update public.chronicle_book_parts p set position = x.o
    from unnest(ids) with ordinality as x(id, o) where p.id = x.id and p.campaign_id = target_campaign;
  perform private.chronicle_book_reordered(target_campaign);
  perform private.chronicle_book_signal(target_campaign);
  return public.get_chronicle_book(target_campaign);
end;
$fn$;

/** The versions of a chapter, newest first, without their bodies. */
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
      'created_at', v.created_at, 'updated_at', v.updated_at) order by v.id desc)
    from private.chronicle_chapter_versions v where v.chapter_id = target_chapter), '[]'::jsonb);
end;
$fn$;

/** One version with its body and the pictures it shows. */
create or replace function public.get_chronicle_chapter_version(target_campaign uuid, target_chapter uuid,
  target_version bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); found_version private.chronicle_chapter_versions;
begin
  select v.* into found_version from private.chronicle_chapter_versions v
    join public.chronicle_chapters c on c.id = v.chapter_id
    where v.chapter_id = target_chapter and v.id = target_version and c.campaign_id = target_campaign;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', found_version.id, 'action', found_version.action,
    'restored_from', found_version.restored_from, 'episode', found_version.episode,
    'title', found_version.title, 'summary', found_version.summary, 'body', found_version.body,
    'author', private.chronicle_author(found_version.author), 'created_at', found_version.created_at,
    'updated_at', found_version.updated_at,
    'pictures', private.chronicle_book_picture_list(target_campaign,
      private.chronicle_book_pictures(found_version.body), dm));
end;
$fn$;

/** Copies a version into the chapter as a new version. Needs the pen free or yours. */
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
  select * into current from public.chronicle_chapters c
    where c.id = target_chapter and c.campaign_id = target_campaign for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  select * into source from private.chronicle_chapter_versions v
    where v.chapter_id = target_chapter and v.id = target_version;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if not (current.writer is null or current.writer = me
      or current.writer_seen_at < now() - interval '2 minutes') then
    raise exception 'Pen taken' using errcode = 'P0001'; end if;
  if current.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  -- An old version is checked like a save: today's rules, and nothing newly hidden comes back.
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

revoke all on function private.chronicle_book_signal(uuid), private.chronicle_book_reordered(uuid),
  private.chronicle_book_renumber(uuid), private.chronicle_book_quota(uuid, uuid),
  private.chronicle_book_invalid(), private.chronicle_book_block_id(jsonb),
  private.chronicle_book_node(jsonb, text, integer), private.chronicle_book_body(jsonb),
  private.chronicle_book_mentions(jsonb), private.chronicle_book_pictures(jsonb),
  private.chronicle_book_refs(uuid, jsonb, jsonb, uuid, uuid), private.chronicle_chapter_json(uuid, boolean),
  private.chronicle_book_picture_list(uuid, uuid[], boolean), private.chronicle_part_json(uuid),
  private.chronicle_chapter_version(public.chronicle_chapters, text, bigint)
  from public, anon, authenticated;
revoke all on function public.get_chronicle_book(uuid), public.get_chronicle_chapter(uuid, uuid),
  public.create_chronicle_chapter(uuid, uuid, jsonb), public.save_chronicle_chapter(uuid, uuid, bigint, jsonb),
  public.set_chronicle_pen(uuid, uuid, text), public.save_chronicle_part(uuid, uuid, bigint, jsonb),
  public.delete_chronicle_part(uuid, uuid, bigint), public.delete_chronicle_chapter(uuid, uuid, bigint),
  public.order_chronicle_book(uuid, bigint, jsonb), public.list_chronicle_chapter_versions(uuid, uuid),
  public.get_chronicle_chapter_version(uuid, uuid, bigint),
  public.restore_chronicle_chapter_version(uuid, uuid, bigint, bigint)
  from public, anon;
grant execute on function public.get_chronicle_book(uuid), public.get_chronicle_chapter(uuid, uuid),
  public.create_chronicle_chapter(uuid, uuid, jsonb), public.save_chronicle_chapter(uuid, uuid, bigint, jsonb),
  public.set_chronicle_pen(uuid, uuid, text), public.save_chronicle_part(uuid, uuid, bigint, jsonb),
  public.delete_chronicle_part(uuid, uuid, bigint), public.delete_chronicle_chapter(uuid, uuid, bigint),
  public.order_chronicle_book(uuid, bigint, jsonb), public.list_chronicle_chapter_versions(uuid, uuid),
  public.get_chronicle_chapter_version(uuid, uuid, bigint),
  public.restore_chronicle_chapter_version(uuid, uuid, bigint, bigint)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_pictures') is null
        or to_regclass('pre.chronicle_signals') is null
        or to_regclass('pre.chronicle_people') is null
        or to_regclass('pre.chronicle_episodes') is null
        or to_regprocedure('pre_private.chronicle_gate(uuid)') is null
        or to_regprocedure('pre_private.chronicle_author(uuid)') is null
        or to_regprocedure('pre_private.chronicle_uuid(jsonb)') is null
        or to_regprocedure('pre_private.chronicle_episode_number(jsonb,boolean)') is null
        or to_regprocedure('pre_private.chronicle_episode_snapshot(uuid)') is null
        or to_regprocedure('pre_private.check_text(text,integer,boolean)') is null
        or to_regprocedure('pre_private.chronicle_picture_json(uuid,boolean)') is null
        or to_regprocedure('pre_private.chronicle_log(uuid,text,uuid,text,boolean,jsonb,boolean)') is null then
      raise exception 'Incomplete PRE book prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account also clears them from the book (authors, the pen and versions), in
-- production and in PRE (where the shared Auth user is not deleted).
do $deletion$
declare env text; fn regprocedure; def text; anchor text; priv text;
begin
  foreach env in array array['public', 'pre'] loop
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null or to_regclass(env || '.chronicle_chapters') is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.chronicle_chapters') > 0 then continue; end if;
    priv := case env when 'public' then 'private' else 'pre_private' end;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'delete from %1$s.chronicle_chapter_authors where user_id = viewer; '
      'update %1$s.chronicle_chapter_versions set author = null where author = viewer; '
      'update %2$s.chronicle_chapters set writer = null, writer_since = null, writer_seen_at = null '
      'where writer = viewer; '
      'update %2$s.chronicle_chapters set requested_by = null, requested_at = null where requested_by = viewer; '
      'update %2$s.chronicle_chapters set created_by = null where created_by = viewer; '
      'update %2$s.chronicle_chapters set updated_by = null where updated_by = viewer; '
      'update %2$s.chronicle_book_parts set created_by = null where created_by = viewer; '
      'update %2$s.chronicle_book_parts set updated_by = null where updated_by = viewer; %3$s',
      priv, env, anchor));
  end loop;
end;
$deletion$;
