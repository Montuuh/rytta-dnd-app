-- RYT-217: Undo of a deleted chapter note gives the note back to its author.
--
-- Why. delete_chronicle_book_note removed the row; the client's Undo saved the note again under
-- the same id, and save_chronicle_book_note recorded whoever pressed Undo as its author, with a
-- new creation time and revision 1 (UI re-review n4, security note N2).
--
-- What. private.chronicle_note_tombstones keeps, for a day, the id, campaign, chapter, kind (shared
-- or DM-only, margin or page), revision, author, creation time, who deleted it and a sha256 of the
-- text of each deleted note. When the person who deleted it re-creates a note with that id in the
-- same chapter, of the same kind and with the same text, the note gets back its author, creation
-- time and revision (plus one); updated_by is that person. Anything else (other text, someone
-- else) is a new note by its writer: nobody can put words under another person's name or bring
-- back a note someone else deleted, and a Player cannot tell a shared note the DM hid (its id
-- answers as deleted and leaves no tombstone) from one that was deleted. The note text itself is
-- not kept; tombstones older than a day are ignored and go on the campaign's next note write.
-- Any create under an id ends that id's tombstone in the campaign.
--
-- Data. No client grants, RLS on, no policies; only the two security definer RPCs touch the
-- table. The actor matrix of 20270117120000_chronicles_blocks is unchanged: a Player still
-- cannot create, restore or read a DM note, and get_chronicle_chapter does not read tombstones.
--
-- Account deletion. created_by and deleted_by reference auth.users with on delete set null;
-- delete_my_account clears them in production and in PRE.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Replaces the two note RPCs with versions that differ only in the tombstone steps. To
-- undo: drop the table and reapply both functions from 20270117120000_chronicles_blocks.
do $migration$
declare ddl text := $ddl$

create table if not exists private.chronicle_note_tombstones (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  chapter_id uuid not null,
  dm_only boolean not null,
  place text not null check (place in ('margin', 'page')),
  revision bigint not null check (revision between 1 and 9007199254740991),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null,
  deleted_by uuid references auth.users(id) on delete set null,
  body_sha256 text not null check (body_sha256 ~ '^[0-9a-f]{64}$'),
  deleted_at timestamptz not null default now(),
  foreign key (campaign_id, chapter_id) references public.chronicle_chapters (campaign_id, id) on delete cascade
);
create index if not exists chronicle_note_tombstones_age on private.chronicle_note_tombstones (campaign_id, deleted_at);
create index if not exists chronicle_note_tombstones_chapter on private.chronicle_note_tombstones (campaign_id, chapter_id);
create index if not exists chronicle_note_tombstones_created_by on private.chronicle_note_tombstones (created_by);
create index if not exists chronicle_note_tombstones_deleted_by on private.chronicle_note_tombstones (deleted_by);
alter table private.chronicle_note_tombstones enable row level security;
revoke all on private.chronicle_note_tombstones from public, anon, authenticated;

/** Creates or edits a note of a chapter. payload: chapter_id, block_id, place_index, place
    ('margin' or 'page'), colour, body, dm_only. A page note is the DM's; only the DM makes a note
    DM-only or reads, edits or moves one. A new or moved anchor must be a top-level block of the
    chapter's body. No pen needed. Idempotent on the note id. A shared note made DM-only comes back
    with a new id. A note its deleter re-creates under the same id, in the same chapter, with the
    same text, place and kind, gets back its author, creation time and revision (Undo). */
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
  tomb private.chronicle_note_tombstones; restored boolean := false;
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
  delete from private.chronicle_note_tombstones t
    where t.campaign_id = target_campaign and t.deleted_at < now() - interval '1 day';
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
    -- Undo of one's own delete: the same text, back where it was, keeps its author.
    select * into tomb from private.chronicle_note_tombstones t
      where t.id = target_note and t.campaign_id = target_campaign and t.chapter_id = new_chapter
        and t.deleted_by = me and t.dm_only = new_secret and t.place = new_place
        and t.body_sha256 = encode(sha256(convert_to(new_body, 'UTF8')), 'hex')
        and t.deleted_at > now() - interval '1 day'
      for update;
    if found then
      restored := true;
      old_revision := tomb.revision; old_by := tomb.created_by; old_at := tomb.created_at;
    end if;
  else
    if old_chapter <> new_chapter or old_place <> new_place then
      perform private.chronicle_book_invalid(); end if;
    if expected_revision is null then
      if old_block = new_block and old_index = new_index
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
        new_body, coalesce(old_revision + 1, 1), case when restored then old_by else coalesce(old_by, me) end, me, coalesce(old_at, now()));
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
        coalesce(old_revision + 1, 1), case when restored then old_by else coalesce(old_by, me) end, me, coalesce(old_at, now()));
  else
    update public.chronicle_book_notes n set block_id = new_block, place_index = new_index,
        colour = new_colour, body = new_body, revision = n.revision + 1, updated_by = me, updated_at = now()
      where n.id = target_note and n.campaign_id = target_campaign;
  end if;
  if not (was_shared or was_secret) then
    delete from private.chronicle_note_tombstones t
      where t.id = target_note and t.campaign_id = target_campaign;
  end if;
  -- Readers refresh on the book signal; a DM note stays without one, so Players learn nothing.
  if not new_secret or was_shared then perform private.chronicle_book_signal(target_campaign); end if;
  return private.chronicle_book_note_json(saved_id, dm);
exception when unique_violation then
  raise exception 'Stale revision' using errcode = 'P0001';
end;
$fn$;

/** Deletes a note and returns it as it was (the client offers Undo by saving it again). A
    tombstone keeps who wrote it, when, who deleted it, its revision and a hash of its text for a
    day, so that the deleter's Undo gives the note back to its author. */
create or replace function public.delete_chronicle_book_note(target_campaign uuid, target_note uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); gone jsonb;
  shared public.chronicle_book_notes; secret private.chronicle_dm_notes;
begin
  if target_note is null or expected_revision is null then perform private.chronicle_book_invalid(); end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  delete from private.chronicle_note_tombstones t
    where t.campaign_id = target_campaign and t.deleted_at < now() - interval '1 day';
  select * into shared from public.chronicle_book_notes n
    where n.id = target_note and n.campaign_id = target_campaign for update;
  if found then
    if shared.revision <> expected_revision then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    gone := private.chronicle_book_note_json(target_note, dm);
    insert into private.chronicle_note_tombstones as t (id, campaign_id, chapter_id, dm_only, place,
        revision, created_by, created_at, deleted_by, body_sha256)
      values (shared.id, target_campaign, shared.chapter_id, false, 'margin', shared.revision,
        shared.created_by, shared.created_at, (select auth.uid()),
        encode(sha256(convert_to(shared.body, 'UTF8')), 'hex'))
      on conflict (id) do update set campaign_id = excluded.campaign_id,
        chapter_id = excluded.chapter_id, dm_only = excluded.dm_only, place = excluded.place,
        revision = excluded.revision, created_by = excluded.created_by,
        created_at = excluded.created_at, deleted_by = excluded.deleted_by,
        body_sha256 = excluded.body_sha256, deleted_at = now()
      where t.campaign_id = excluded.campaign_id;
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
      insert into private.chronicle_note_tombstones as t (id, campaign_id, chapter_id, dm_only,
          place, revision, created_by, created_at, deleted_by, body_sha256)
        values (secret.id, target_campaign, secret.chapter_id, true, secret.place, secret.revision,
          secret.created_by, secret.created_at, (select auth.uid()),
          encode(sha256(convert_to(secret.body, 'UTF8')), 'hex'))
        on conflict (id) do update set campaign_id = excluded.campaign_id,
          chapter_id = excluded.chapter_id, dm_only = excluded.dm_only, place = excluded.place,
          revision = excluded.revision, created_by = excluded.created_by,
          created_at = excluded.created_at, deleted_by = excluded.deleted_by,
          body_sha256 = excluded.body_sha256, deleted_at = now()
        where t.campaign_id = excluded.campaign_id;
      delete from private.chronicle_dm_notes d where d.id = target_note;
      return gone;
    end if;
  end if;
  raise exception 'Unavailable' using errcode = 'P0002';
end;
$fn$;

revoke all on function public.save_chronicle_book_note(uuid, uuid, bigint, jsonb),
  public.delete_chronicle_book_note(uuid, uuid, bigint)
  from public, anon;
grant execute on function public.save_chronicle_book_note(uuid, uuid, bigint, jsonb),
  public.delete_chronicle_book_note(uuid, uuid, bigint)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_book_notes') is null
        or to_regclass('pre_private.chronicle_dm_notes') is null
        or to_regprocedure('pre.save_chronicle_book_note(uuid,uuid,bigint,jsonb)') is null
        or to_regprocedure('pre_private.chronicle_book_note_json(uuid,boolean)') is null then
      raise exception 'Incomplete PRE note prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Deleting one's account also clears it from the tombstones, in production and in PRE (where the
-- shared Auth user is not deleted).
do $deletion$
declare env text; fn regprocedure; def text; anchor text; priv text;
begin
  foreach env in array array['public', 'pre'] loop
    fn := to_regprocedure(env || '.delete_my_account(text,uuid)');
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if fn is null or to_regclass(priv || '.chronicle_note_tombstones') is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.chronicle_note_tombstones') > 0 then continue; end if;
    anchor := 'delete from ' || env || '.profiles where user_id = viewer;';
    if strpos(def, anchor) = 0 then
      raise exception 'delete_my_account changed: % not found', anchor; end if;
    execute replace(def, anchor, format(
      'update %1$s.chronicle_note_tombstones set created_by = null where created_by = viewer; '
      'update %1$s.chronicle_note_tombstones set deleted_by = null where deleted_by = viewer; %2$s',
      priv, anchor));
  end loop;
end;
$deletion$;
