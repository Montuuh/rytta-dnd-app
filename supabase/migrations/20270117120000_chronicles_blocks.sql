-- RYT-217: Libro blocks of a chronicle, margin notes, DM notes and mentions that change the world
-- (ADR 065 point 7, docs/chronicles-design.md section 9).
--
-- What. A chapter body may hold six more blocks: a dialogue line said by a cast member, a letter
-- or document (a heading, paragraphs and a signature), a prophecy or tarot card that shows one of
-- the map's plot threads (marking it fulfilled closes that thread from an episode, through
-- save_chronicle_plot), a dice roll (die, result, natural roll, what was rolled, who rolled it and
-- what was at stake), a milestone that shows a milestone fact of a person's life line, and the
-- threads of the chapter (drawn from the map for the chapter's episode). Each is checked on every
-- save like the RYT-216 blocks; plots and facts are ids, and a new one may not be DM-only (one the
-- chapter already had is kept), as with mentions and pictures. A dialogue or roll names its person
-- by id and counts as a mention.
--
-- Notes. A margin note is the map's sticky note anchored to a top-level block of a chapter by the
-- block's id; place_index keeps where that block stood, so a note whose block was deleted still
-- shows near its old place until someone anchors it again or deletes it. Shared margin notes live
-- in public.chronicle_book_notes. DM-only margin notes and DM page notes (a DM note shown after its
-- block) live apart in private.chronicle_dm_notes: the chapter body never holds them, and a Player
-- receives no row, count or signal of them. Notes do not need the chapter's pen.
--
-- World changes from the book (statuses, milestones, people, threads, prophecies) use the RPCs that
-- already exist for the cast and the map, with their history and undo; nothing new is needed here.
--
-- Data. public.chronicle_book_notes and private.chronicle_dm_notes, no client grants: reads come
-- with get_chronicle_chapter, writes go through save_chronicle_book_note and
-- delete_chronicle_book_note (security definer, search_path '').
--
-- Actor matrix (the RYT-213 gate: the DM, or an active member while the DM has 'chronicles' in the
-- campaign's player modules).
--   anon: no table access, no function execution.
--   outsider, inactive member, DM of another campaign: every RPC raises Forbidden.
--   Player: reads, creates, edits and deletes shared margin notes; making a note DM-only, writing
--     a page note, or reading, editing or deleting a DM note is refused (Forbidden or Unavailable);
--     get_chronicle_chapter returns an empty dm_notes list. Adds no DM-only plot or fact to a body.
--   DM (also through admin access): everything, and moves a margin note between shared and DM-only.
--
-- Writes. Edits carry the note's revision ('Stale revision'). Creation is idempotent on the
-- client-generated id. A new or moved anchor must be a top-level block of the chapter's current
-- body. A shared note the DM makes DM-only gets a new id, so its old id answers as a deleted note's.
-- Limits: 300 shared and 300 DM notes per chapter, 5000 of each per campaign.
--
-- Account deletion. created_by and updated_by reference auth.users with on delete set null; in PRE,
-- delete_my_account clears them too.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing existing is deleted or rewritten; the validator, the reference checks and
-- get_chronicle_chapter are replaced by versions that accept everything the RYT-216 ones did. To
-- undo: drop the two tables and the new functions and reapply those three from RYT-216.
do $migration$
declare ddl text := $ddl$

create table if not exists public.chronicle_book_notes (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  chapter_id uuid not null,
  block_id text not null check (block_id ~ '^[A-Za-z0-9_-]{6,40}$'),
  place_index smallint not null check (place_index between 0 and 3000),
  colour text not null check (colour in ('yellow', 'pink', 'blue', 'green')),
  body text not null check (char_length(body) between 1 and 280),
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campaign_id, chapter_id) references public.chronicle_chapters (campaign_id, id) on delete cascade
);
create index if not exists chronicle_book_notes_chapter on public.chronicle_book_notes (campaign_id, chapter_id);
create index if not exists chronicle_book_notes_created_by on public.chronicle_book_notes (created_by);
create index if not exists chronicle_book_notes_updated_by on public.chronicle_book_notes (updated_by);
alter table public.chronicle_book_notes enable row level security;
revoke all on public.chronicle_book_notes from public, anon, authenticated;
comment on table public.chronicle_book_notes is
  'RYT-217 shared margin notes of a chapter, anchored to a block id. No client grants.';

create table if not exists private.chronicle_dm_notes (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  chapter_id uuid not null,
  block_id text not null check (block_id ~ '^[A-Za-z0-9_-]{6,40}$'),
  place_index smallint not null check (place_index between 0 and 3000),
  place text not null check (place in ('margin', 'page')),
  colour text not null check (colour in ('yellow', 'pink', 'blue', 'green')),
  body text not null check (char_length(body) between 1 and 2000),
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campaign_id, chapter_id) references public.chronicle_chapters (campaign_id, id) on delete cascade,
  check (place = 'page' or char_length(body) <= 280)
);
create index if not exists chronicle_dm_notes_chapter on private.chronicle_dm_notes (campaign_id, chapter_id);
create index if not exists chronicle_dm_notes_created_by on private.chronicle_dm_notes (created_by);
create index if not exists chronicle_dm_notes_updated_by on private.chronicle_dm_notes (updated_by);
alter table private.chronicle_dm_notes enable row level security;
revoke all on private.chronicle_dm_notes from public, anon, authenticated;

/** An optional text attribute: absent, null or a string of at most max characters. */
create or replace function private.chronicle_book_text_attr(value jsonb, max integer) returns void
language plpgsql immutable set search_path = '' as $fn$
begin
  if value is null or jsonb_typeof(value) = 'null' then return; end if;
  if jsonb_typeof(value) <> 'string' or char_length(value #>> '{}') > max then
    perform private.chronicle_book_invalid(); end if;
end;
$fn$;

/** A uuid attribute; absent or null only when optional. */
create or replace function private.chronicle_book_id_attr(value jsonb, optional boolean) returns void
language plpgsql immutable set search_path = '' as $fn$
begin
  if optional and (value is null or jsonb_typeof(value) = 'null') then return; end if;
  if jsonb_typeof(value) is distinct from 'string' or (value #>> '{}') !~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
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
  picks jsonb; layout text; mark jsonb; seen text[] := '{}'; die integer;
begin
  if depth > 12 or jsonb_typeof(node) is distinct from 'object'
      or jsonb_typeof(node->'type') is distinct from 'string' then
    perform private.chronicle_book_invalid(); end if;
  kind := node->>'type';
  if not ((place = 'root' and kind = 'doc')
      or (place = 'doc' and kind in ('paragraph', 'heading', 'blockquote', 'bulletList',
        'orderedList', 'asterism', 'picture', 'dialogue', 'letter', 'prophecy', 'roll', 'milestone',
        'chapterThreads'))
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
    when 'dialogue' then array['id', 'person']
    when 'letter' then array['id', 'heading', 'signature']
    when 'prophecy' then array['id', 'plot', 'card']
    when 'roll' then array['id', 'die', 'result', 'natural', 'check', 'person']
    when 'milestone' then array['id', 'fact'] when 'chapterThreads' then array['id']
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
  if kind = 'mention' then perform private.chronicle_book_id_attr(attrs->'id', false); end if;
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
      perform private.chronicle_book_id_attr(child, false);
      if (child #>> '{}') = any (seen) then perform private.chronicle_book_invalid(); end if;
      seen := seen || (child #>> '{}');
    end loop;
    perform private.chronicle_book_text_attr(attrs->'caption', 280);
    if not (attrs->'side' is null or jsonb_typeof(attrs->'side') = 'null'
        or (jsonb_typeof(attrs->'side') = 'string' and (attrs->>'side') in ('start', 'end'))) then
      perform private.chronicle_book_invalid(); end if;
  end if;
  if kind = 'dialogue' then perform private.chronicle_book_id_attr(attrs->'person', true); end if;
  if kind = 'letter' then
    perform private.chronicle_book_text_attr(attrs->'heading', 120);
    perform private.chronicle_book_text_attr(attrs->'signature', 60);
  end if;
  if kind = 'prophecy' then
    perform private.chronicle_book_id_attr(attrs->'plot', false);
    perform private.chronicle_book_text_attr(attrs->'card', 60);
  end if;
  if kind = 'milestone' then perform private.chronicle_book_id_attr(attrs->'fact', false); end if;
  if kind = 'roll' then
    if jsonb_typeof(attrs->'die') is distinct from 'number'
        or (attrs->>'die') not in ('4', '6', '8', '10', '12', '20', '100')
        or jsonb_typeof(attrs->'result') is distinct from 'number'
        or (attrs->>'result') !~ '^-?[0-9]{1,3}$' then
      perform private.chronicle_book_invalid(); end if;
    die := (attrs->>'die')::integer;
    if not (attrs->'natural' is null or jsonb_typeof(attrs->'natural') = 'null'
        or (jsonb_typeof(attrs->'natural') = 'number' and (attrs->>'natural') ~ '^[0-9]{1,3}$'
          and (attrs->>'natural')::integer between 1 and die)) then
      perform private.chronicle_book_invalid(); end if;
    perform private.chronicle_book_text_attr(attrs->'check', 60);
    perform private.chronicle_book_id_attr(attrs->'person', true);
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
    when 'listItem' then 'item' when 'dialogue' then 'inline' when 'letter' then 'quote'
    when 'roll' then 'inline' else null end;
  max_children := case kind
    when 'doc' then 3000 when 'paragraph' then 4000 when 'heading' then 400
    when 'blockquote' then 100 when 'bulletList' then 500 when 'orderedList' then 500
    when 'listItem' then 20 when 'dialogue' then 4000 when 'letter' then 100 when 'roll' then 1000
    else 0 end;
  if kind in ('blockquote', 'bulletList', 'orderedList', 'listItem', 'letter') then
    min_children := 1; end if;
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

/** The person ids a body names: mentions, and who speaks a dialogue line or makes a roll. */
create or replace function private.chronicle_book_mentions(body jsonb) returns uuid[]
language sql immutable set search_path = '' as $fn$
  select coalesce(array_agg(distinct x), '{}') from (
    select (m->'attrs'->>'id')::uuid as x
      from jsonb_path_query(body, 'strict $.** ? (@.type == "mention")') m
    union all
    select (m #>> '{}')::uuid
      from jsonb_path_query(body,
        'strict $.** ? ((@.type == "dialogue" || @.type == "roll")
          && @.attrs.person.type() == "string").attrs.person') m
  ) s
$fn$;

/** The plot ids a body's prophecy cards show. */
create or replace function private.chronicle_book_plots(body jsonb) returns uuid[]
language sql immutable set search_path = '' as $fn$
  select coalesce(array_agg(distinct (p #>> '{}')::uuid), '{}')
    from jsonb_path_query(body, 'strict $.** ? (@.type == "prophecy").attrs.plot') p
$fn$;

/** The fact ids a body's milestones show. */
create or replace function private.chronicle_book_facts(body jsonb) returns uuid[]
language sql immutable set search_path = '' as $fn$
  select coalesce(array_agg(distinct (f #>> '{}')::uuid), '{}')
    from jsonb_path_query(body, 'strict $.** ? (@.type == "milestone").attrs.fact') f
$fn$;

/** Every person, picture, plot and fact a body names belongs to the campaign; a new one may not be
    DM-only (nor, for a picture, removed; nor, for a fact, of a DM-only person). One the chapter
    already had is kept. */
create or replace function private.chronicle_book_refs(target_campaign uuid, next_body jsonb,
  kept_body jsonb, next_cover uuid, kept_cover uuid) returns void
language plpgsql stable security definer set search_path = '' as $fn$
declare
  people uuid[] := private.chronicle_book_mentions(next_body);
  kept_people uuid[] := array_remove(coalesce(private.chronicle_book_mentions(kept_body), '{}'), null);
  pictures uuid[] := private.chronicle_book_pictures(next_body);
  kept_pictures uuid[] := array_remove(
    coalesce(private.chronicle_book_pictures(kept_body), '{}') || array[kept_cover], null);
  plots uuid[] := private.chronicle_book_plots(next_body);
  kept_plots uuid[] := array_remove(coalesce(private.chronicle_book_plots(kept_body), '{}'), null);
  facts uuid[] := private.chronicle_book_facts(next_body);
  kept_facts uuid[] := array_remove(coalesce(private.chronicle_book_facts(kept_body), '{}'), null);
begin
  if cardinality(people) > 500 or cardinality(pictures) > 200 or cardinality(plots) > 100
      or cardinality(facts) > 200 then
    perform private.chronicle_book_invalid(); end if;
  if next_cover is not null then pictures := pictures || next_cover; end if;
  if exists (select 1 from unnest(people) u(ref)
      where u.ref <> all (kept_people) and not exists (
      select 1 from public.chronicle_people p where p.id = u.ref and p.campaign_id = target_campaign
        and not p.dm_only)) then
    perform private.chronicle_book_invalid(); end if;
  if exists (select 1 from unnest(pictures) u(ref)
      where u.ref <> all (kept_pictures) and not exists (
      select 1 from public.chronicle_pictures p where p.id = u.ref and p.campaign_id = target_campaign
        and not p.dm_only and p.removed_at is null)) then
    perform private.chronicle_book_invalid(); end if;
  if exists (select 1 from unnest(plots) u(ref)
      where u.ref <> all (kept_plots) and not exists (
      select 1 from public.chronicle_plots p where p.id = u.ref and p.campaign_id = target_campaign
        and not p.dm_only)) then
    perform private.chronicle_book_invalid(); end if;
  if exists (select 1 from unnest(facts) u(ref)
      where u.ref <> all (kept_facts) and not exists (
      select 1 from public.chronicle_facts f join public.chronicle_people p on p.id = f.person_id
        where f.id = u.ref and f.campaign_id = target_campaign and f.kind = 'milestone'
          and not f.dm_only and not p.dm_only)) then
    perform private.chronicle_book_invalid(); end if;
end;
$fn$;

/** A note as the viewer may read it; a DM note only for the DM. */
create or replace function private.chronicle_book_note_json(target uuid, dm boolean) returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object('id', n.id, 'chapter_id', n.chapter_id, 'block_id', n.block_id,
      'place_index', n.place_index, 'place', n.place, 'colour', n.colour, 'body', n.body,
      'dm_only', n.dm_only, 'revision', n.revision,
      'created_by', private.chronicle_author(n.created_by),
      'updated_by', private.chronicle_author(n.updated_by),
      'created_at', n.created_at, 'updated_at', n.updated_at)
    from (
      select m.id, m.chapter_id, m.block_id, m.place_index, 'margin'::text as place, m.colour, m.body,
          false as dm_only, m.revision, m.created_by, m.updated_by, m.created_at, m.updated_at
        from public.chronicle_book_notes m where m.id = target
      union all
      select d.id, d.chapter_id, d.block_id, d.place_index, d.place, d.colour, d.body, true,
          d.revision, d.created_by, d.updated_by, d.created_at, d.updated_at
        from private.chronicle_dm_notes d where d.id = target and dm
    ) n
$fn$;

/** One chapter with its body, the pictures it shows and its notes (DM notes for the DM only). */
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
      private.chronicle_book_pictures(body), dm),
    'notes', coalesce((select jsonb_agg(private.chronicle_book_note_json(n.id, dm)
        order by n.place_index, n.created_at, n.id)
      from public.chronicle_book_notes n where n.chapter_id = target_chapter), '[]'::jsonb),
    'dm_notes', case when dm then coalesce((select jsonb_agg(private.chronicle_book_note_json(d.id, dm)
        order by d.place_index, d.created_at, d.id)
      from private.chronicle_dm_notes d where d.chapter_id = target_chapter), '[]'::jsonb)
      else '[]'::jsonb end);
end;
$fn$;

/** Creates or edits a note of a chapter. payload: chapter_id, block_id, place_index, place
    ('margin' or 'page'), colour, body, dm_only. A page note is the DM's; only the DM makes a note
    DM-only or reads, edits or moves one. A new or moved anchor must be a top-level block of the
    chapter's body. No pen needed. Idempotent on the note id. A shared note made DM-only comes back
    with a new id. */
create or replace function public.save_chronicle_book_note(target_campaign uuid, target_note uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  me uuid := (select auth.uid());
  new_chapter uuid; new_block text; new_index integer; new_place text; new_colour text;
  new_body text; new_secret boolean; chapter_body jsonb;
  shared public.chronicle_book_notes; secret private.chronicle_dm_notes;
  was_shared boolean; was_secret boolean;
  old_chapter uuid; old_block text; old_index integer; old_place text; old_colour text;
  old_body text; old_revision bigint; old_by uuid; old_at timestamptz;
  saved_id uuid := target_note;
begin
  if target_note is null or jsonb_typeof(payload) is distinct from 'object'
      or jsonb_typeof(payload->'dm_only') is distinct from 'boolean'
      or jsonb_typeof(payload->'block_id') is distinct from 'string'
      or jsonb_typeof(payload->'place_index') is distinct from 'number'
      or (payload->>'place_index') !~ '^[0-9]{1,4}$'
      or jsonb_typeof(payload->'place') is distinct from 'string'
      or (payload->>'place') not in ('margin', 'page')
      or jsonb_typeof(payload->'colour') is distinct from 'string'
      or (payload->>'colour') not in ('yellow', 'pink', 'blue', 'green') then
    perform private.chronicle_book_invalid(); end if;
  new_chapter := private.chronicle_uuid(payload->'chapter_id');
  perform private.chronicle_book_block_id(payload->'block_id');
  new_block := payload->>'block_id';
  new_index := (payload->>'place_index')::integer;
  new_place := payload->>'place';
  new_colour := payload->>'colour';
  new_secret := (payload->>'dm_only')::boolean;
  if new_index > 3000 or (new_place = 'page' and not new_secret) then
    perform private.chronicle_book_invalid(); end if;
  new_body := private.check_text(payload->>'body', case when new_place = 'page' then 2000 else 280 end, false);
  if new_secret and not dm then raise exception 'Forbidden' using errcode = '42501'; end if;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select c.body into chapter_body from public.chronicle_chapters c
    where c.id = new_chapter and c.campaign_id = target_campaign;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;

  select * into shared from public.chronicle_book_notes n where n.id = target_note for update;
  was_shared := found;
  select * into secret from private.chronicle_dm_notes d where d.id = target_note for update;
  was_secret := found;
  if was_secret and not dm then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if was_shared then
    old_chapter := shared.chapter_id; old_block := shared.block_id; old_index := shared.place_index;
    old_place := 'margin'; old_colour := shared.colour; old_body := shared.body;
    old_revision := shared.revision; old_by := shared.created_by; old_at := shared.created_at;
    if shared.campaign_id <> target_campaign then
      raise exception 'Unavailable' using errcode = 'P0002'; end if;
  elsif was_secret then
    old_chapter := secret.chapter_id; old_block := secret.block_id; old_index := secret.place_index;
    old_place := secret.place; old_colour := secret.colour; old_body := secret.body;
    old_revision := secret.revision; old_by := secret.created_by; old_at := secret.created_at;
    if secret.campaign_id <> target_campaign then
      raise exception 'Unavailable' using errcode = 'P0002'; end if;
  end if;

  if not (was_shared or was_secret) then
    if expected_revision is not null then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  else
    if old_chapter <> new_chapter or old_place <> new_place then
      perform private.chronicle_book_invalid(); end if;
    if expected_revision is null then
      if old_revision = 1 and old_block = new_block and old_index = new_index
          and old_colour = new_colour and old_body = new_body and was_secret = new_secret then
        return private.chronicle_book_note_json(target_note, dm); end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if old_revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  end if;
  if (old_block is distinct from new_block) and not exists (
      select 1 from jsonb_array_elements(coalesce(chapter_body->'content', '[]'::jsonb)) b
        where b->'attrs'->>'id' = new_block) then
    perform private.chronicle_book_invalid(); end if;

  if new_secret and not was_secret then
    if (select count(*) from private.chronicle_dm_notes d where d.chapter_id = new_chapter) >= 300
        or (select count(*) from private.chronicle_dm_notes d where d.campaign_id = target_campaign) >= 5000 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    -- A shared note the DM hides gets a new id: its old one now answers as a deleted note does, so a
    -- Player who saw it cannot tell that it still exists.
    if was_shared then
      delete from public.chronicle_book_notes n where n.id = target_note;
      saved_id := gen_random_uuid();
    end if;
    insert into private.chronicle_dm_notes (id, campaign_id, chapter_id, block_id, place_index,
        place, colour, body, revision, created_by, updated_by, created_at)
      values (saved_id, target_campaign, new_chapter, new_block, new_index, new_place, new_colour,
        new_body, coalesce(old_revision + 1, 1), coalesce(old_by, me), me, coalesce(old_at, now()));
  elsif new_secret then
    update private.chronicle_dm_notes d set block_id = new_block, place_index = new_index,
        colour = new_colour, body = new_body, revision = d.revision + 1, updated_by = me, updated_at = now()
      where d.id = target_note and d.campaign_id = target_campaign;
  elsif not was_shared then
    if (select count(*) from public.chronicle_book_notes n where n.chapter_id = new_chapter) >= 300
        or (select count(*) from public.chronicle_book_notes n where n.campaign_id = target_campaign) >= 5000 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    if was_secret then delete from private.chronicle_dm_notes d where d.id = target_note; end if;
    insert into public.chronicle_book_notes (id, campaign_id, chapter_id, block_id, place_index,
        colour, body, revision, created_by, updated_by, created_at)
      values (target_note, target_campaign, new_chapter, new_block, new_index, new_colour, new_body,
        coalesce(old_revision + 1, 1), coalesce(old_by, me), me, coalesce(old_at, now()));
  else
    update public.chronicle_book_notes n set block_id = new_block, place_index = new_index,
        colour = new_colour, body = new_body, revision = n.revision + 1, updated_by = me, updated_at = now()
      where n.id = target_note and n.campaign_id = target_campaign;
  end if;
  -- Readers refresh on the book signal; a DM note stays without one, so Players learn nothing.
  if not new_secret or was_shared then perform private.chronicle_book_signal(target_campaign); end if;
  return private.chronicle_book_note_json(saved_id, dm);
exception when unique_violation then
  raise exception 'Stale revision' using errcode = 'P0001';
end;
$fn$;

/** Deletes a note and returns it as it was (the client offers Undo by saving it again). */
create or replace function public.delete_chronicle_book_note(target_campaign uuid, target_note uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); gone jsonb;
  shared public.chronicle_book_notes; secret private.chronicle_dm_notes;
begin
  if target_note is null or expected_revision is null then perform private.chronicle_book_invalid(); end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into shared from public.chronicle_book_notes n
    where n.id = target_note and n.campaign_id = target_campaign for update;
  if found then
    if shared.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    gone := private.chronicle_book_note_json(target_note, dm);
    delete from public.chronicle_book_notes n where n.id = target_note;
    perform private.chronicle_book_signal(target_campaign);
    return gone;
  end if;
  if dm then
    select * into secret from private.chronicle_dm_notes d
      where d.id = target_note and d.campaign_id = target_campaign for update;
    if found then
      if secret.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
      gone := private.chronicle_book_note_json(target_note, dm);
      delete from private.chronicle_dm_notes d where d.id = target_note;
      return gone;
    end if;
  end if;
  raise exception 'Unavailable' using errcode = 'P0002';
end;
$fn$;

revoke all on function private.chronicle_book_text_attr(jsonb, integer),
  private.chronicle_book_id_attr(jsonb, boolean), private.chronicle_book_node(jsonb, text, integer),
  private.chronicle_book_mentions(jsonb), private.chronicle_book_plots(jsonb),
  private.chronicle_book_facts(jsonb), private.chronicle_book_refs(uuid, jsonb, jsonb, uuid, uuid),
  private.chronicle_book_note_json(uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.get_chronicle_chapter(uuid, uuid),
  public.save_chronicle_book_note(uuid, uuid, bigint, jsonb),
  public.delete_chronicle_book_note(uuid, uuid, bigint)
  from public, anon;
grant execute on function public.get_chronicle_chapter(uuid, uuid),
  public.save_chronicle_book_note(uuid, uuid, bigint, jsonb),
  public.delete_chronicle_book_note(uuid, uuid, bigint)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_chapters') is null
        or to_regclass('pre.chronicle_plots') is null
        or to_regclass('pre.chronicle_facts') is null
        or to_regprocedure('pre_private.chronicle_gate(uuid)') is null
        or to_regprocedure('pre_private.chronicle_author(uuid)') is null
        or to_regprocedure('pre_private.chronicle_uuid(jsonb)') is null
        or to_regprocedure('pre_private.check_text(text,integer,boolean)') is null
        or to_regprocedure('pre_private.chronicle_book_invalid()') is null
        or to_regprocedure('pre_private.chronicle_book_block_id(jsonb)') is null
        or to_regprocedure('pre_private.chronicle_book_pictures(jsonb)') is null
        or to_regprocedure('pre_private.chronicle_book_picture_list(uuid,uuid[],boolean)') is null
        or to_regprocedure('pre_private.chronicle_chapter_json(uuid,boolean)') is null
        or to_regprocedure('pre_private.chronicle_book_signal(uuid)') is null then
      raise exception 'Incomplete PRE book prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account also clears them from the chapter notes, in production and in PRE (where
-- the shared Auth user is not deleted).
do $deletion$
declare env text; fn regprocedure; def text; anchor text; priv text;
begin
  foreach env in array array['public', 'pre'] loop
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    if fn is null or to_regclass(env || '.chronicle_book_notes') is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.chronicle_book_notes') > 0 then continue; end if;
    priv := case env when 'public' then 'private' else 'pre_private' end;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %2$s.chronicle_book_notes set created_by = null where created_by = viewer; '
      'update %2$s.chronicle_book_notes set updated_by = null where updated_by = viewer; '
      'update %1$s.chronicle_dm_notes set created_by = null where created_by = viewer; '
      'update %1$s.chronicle_dm_notes set updated_by = null where updated_by = viewer; %3$s',
      priv, env, anchor));
  end loop;
end;
$deletion$;
