-- RYT-213: editing the chronicle from where it is read (owner, 7 December 2026: "todo tiene que
-- ser modular, editable fácilmente, desde la gestión de episodios hasta un pequeño hito").
--
-- What.
--   G1 A. public.rename_chronicle_group renames or merges a place or a faction for every person
--   who has it, in one transaction: each person gains a revision and a logged update, so history,
--   restore and the realtime signal behave as for an edit made on the card. Passing only_people
--   limits the change to those ids; the client undoes a rename or a merge with it.
--   E2 A. A chapter and its episode share one title. Triggers keep them equal: a chapter saved
--   with a title names its episode (when it is the only chapter of that episode), and an episode
--   renamed from the episodes sheet renames that chapter. Renaming the chapter while someone else
--   holds its pen, or while a save of that chapter is running, is refused (Pen taken). A chapter
--   title longer than an episode title allows (over 120 of its 160) leaves the episode as it is.
--   Episodes left without a title by chapters created earlier take the title of their only
--   chapter once. A rename carried to the chapter is logged on the episode; the chapter keeps no
--   version of it, so its byline stays with whoever wrote it.
--   E1 A. delete_chronicle_episode refuses an episode that anything still names (Episode in use):
--   a chapter, a kept picture, a fact, a person's first appearance, a thread, a plot thread or a
--   live session. Removing one never leaves the story pointing nowhere.
--
-- Actor matrix.
--   rename_chronicle_group: the campaign DM only (Forbidden for Players, outsiders, another
--   campaign's DM; anon has no execute). It reaches DM-only and archived people too, so a group
--   is never split between what the table and the DM see.
--   Episode and chapter titles: whoever may already save them (save_chronicle_episode: any
--   member with the module on; save_chronicle_chapter: the pen holder). The triggers add no
--   access; they only carry the title across.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing is deleted. Title backfill only fills empty episode titles. To undo: drop the
-- two triggers and their functions, drop rename_chronicle_group, and apply the RYT-213 definition
-- of delete_chronicle_episode again (20270110120000_chronicles_cast.sql).
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** G1 A: renames a place or a faction, or merges it into another, for every person who has it. */
create or replace function public.rename_chronicle_group(target_campaign uuid, field text,
  from_name text, to_name text, only_people uuid[] default null) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  old_name text; new_name text;
  person public.chronicle_people;
  changed jsonb := '[]'::jsonb;
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if field is null or field not in ('place', 'faction') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  old_name := private.check_text(from_name, 60, false);
  new_name := private.check_text(to_name, 60, false);
  if only_people is not null and cardinality(only_people) > 500 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if old_name = new_name then return jsonb_build_object('people', changed); end if;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  for person in
    select * from public.chronicle_people p
      where p.campaign_id = target_campaign
        and (case when field = 'place' then p.place else p.faction end) = old_name
        and (only_people is null or p.id = any(only_people))
      order by p.name
      for update
  loop
    update public.chronicle_people p
      set place = case when field = 'place' then new_name else p.place end,
          faction = case when field = 'faction' then new_name else p.faction end,
          revision = p.revision + 1, updated_by = (select auth.uid()), updated_at = now()
      where p.id = person.id;
    perform private.chronicle_log(target_campaign, 'person', person.id, 'update', person.dm_only,
      private.chronicle_person_snapshot(person.id), person.dm_only);
    changed := changed || jsonb_build_array(private.chronicle_person_json(person.id, true));
  end loop;
  return jsonb_build_object('people', changed);
end;
$fn$;

/** E2 A: a chapter's title names its episode, when it is the only chapter of that episode. */
create or replace function private.chronicle_chapter_names_episode() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare target public.chronicle_episodes;
begin
  -- A chapter title may be longer than an episode's (160 against 120): a longer one stays apart.
  if new.episode is null or new.title = '' or char_length(new.title) > 120 then return null; end if;
  if (select count(*) from public.chronicle_chapters c
      where c.campaign_id = new.campaign_id and c.episode = new.episode) <> 1 then return null; end if;
  select * into target from public.chronicle_episodes e
    where e.campaign_id = new.campaign_id and e.number = new.episode for update;
  if not found or target.title = new.title then return null; end if;
  update public.chronicle_episodes e set title = new.title, revision = e.revision + 1,
      updated_by = (select auth.uid()), updated_at = now()
    where e.id = target.id;
  perform private.chronicle_log(new.campaign_id, 'episode', target.id, 'update', false,
    private.chronicle_episode_snapshot(target.id), false);
  return null;
end;
$fn$;

/** E2 A: an episode renamed from the episodes sheet renames its only chapter. */
create or replace function private.chronicle_episode_names_chapter() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare target public.chronicle_chapters;
begin
  if new.title = '' then return null; end if;
  if (select count(*) from public.chronicle_chapters c
      where c.campaign_id = new.campaign_id and c.episode = new.number) <> 1 then return null; end if;
  -- The chapter is taken without waiting: a save of it holds it and then waits for this episode.
  begin
    select * into target from public.chronicle_chapters c
      where c.campaign_id = new.campaign_id and c.episode = new.number for update nowait;
  exception when lock_not_available then
    raise exception 'Pen taken' using errcode = 'P0001';
  end;
  if target.title = new.title then return null; end if;
  if target.writer is not null and target.writer is distinct from (select auth.uid())
      and target.writer_seen_at > now() - interval '2 minutes' then
    raise exception 'Pen taken' using errcode = 'P0001'; end if;
  update public.chronicle_chapters c set title = new.title, revision = c.revision + 1,
      updated_by = coalesce((select auth.uid()), c.updated_by), updated_at = now()
    where c.id = target.id;
  perform private.chronicle_book_signal(new.campaign_id);
  return null;
end;
$fn$;

drop trigger if exists chronicle_chapter_names_episode on public.chronicle_chapters;
create trigger chronicle_chapter_names_episode
  after insert or update of title, episode on public.chronicle_chapters
  for each row execute function private.chronicle_chapter_names_episode();
drop trigger if exists chronicle_episode_names_chapter on public.chronicle_episodes;
create trigger chronicle_episode_names_chapter
  after update of title on public.chronicle_episodes
  for each row when (old.title is distinct from new.title)
  execute function private.chronicle_episode_names_chapter();

/** Deletes an episode nothing names any more (DM only). */
create or replace function public.delete_chronicle_episode(target_campaign uuid, target_episode uuid,
  expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare dm boolean := private.chronicle_gate(target_campaign); current public.chronicle_episodes;
  snap jsonb;
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  -- The campaign lock first, as every chronicle write takes it: nothing can name the episode
  -- between the check and the delete.
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.chronicle_episodes e
    where e.id = target_episode and e.campaign_id = target_campaign for update;
  if not found then return jsonb_build_object('id', target_episode, 'deleted', true); end if;
  if expected_revision is null or current.revision <> expected_revision then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if exists (select 1 from public.chronicle_chapters c
        where c.campaign_id = target_campaign and c.episode = current.number)
      or exists (select 1 from public.chronicle_pictures p
        where p.campaign_id = target_campaign and p.episode = current.number and p.removed_at is null)
      or exists (select 1 from public.chronicle_facts f
        where f.campaign_id = target_campaign
          and (f.from_episode = current.number or f.until_episode = current.number))
      or exists (select 1 from public.chronicle_people p
        where p.campaign_id = target_campaign and p.first_episode = current.number)
      or exists (select 1 from public.chronicle_threads t
        where t.campaign_id = target_campaign
          and (t.from_episode = current.number or t.until_episode = current.number))
      or exists (select 1 from public.chronicle_plots p
        where p.campaign_id = target_campaign
          and (p.from_episode = current.number or p.closed_episode = current.number))
      or exists (select 1 from public.chronicle_sessions s
        where s.campaign_id = target_campaign and s.episode = current.number) then
    raise exception 'Episode in use' using errcode = 'P0001'; end if;
  snap := private.chronicle_episode_snapshot(target_episode);
  delete from public.chronicle_episodes e where e.id = target_episode;
  perform private.chronicle_log(target_campaign, 'episode', target_episode, 'delete', false, snap, false);
  return jsonb_build_object('id', target_episode, 'deleted', true);
end;
$fn$;

-- Episodes created with a chapter before this change have no title: they take their chapter's.
update public.chronicle_episodes e set title = c.title, revision = e.revision + 1, updated_at = now()
  from public.chronicle_chapters c
  where c.campaign_id = e.campaign_id and c.episode = e.number and e.title = '' and c.title <> ''
    and char_length(c.title) <= 120
    and (select count(*) from public.chronicle_chapters c2
      where c2.campaign_id = e.campaign_id and c2.episode = e.number) = 1;

revoke all on function private.chronicle_chapter_names_episode() from public, anon, authenticated;
revoke all on function private.chronicle_episode_names_chapter() from public, anon, authenticated;
revoke all on function public.rename_chronicle_group(uuid, text, text, text, uuid[]) from public, anon;
grant execute on function public.rename_chronicle_group(uuid, text, text, text, uuid[]) to authenticated;
revoke all on function public.delete_chronicle_episode(uuid, uuid, bigint) from public, anon;
grant execute on function public.delete_chronicle_episode(uuid, uuid, bigint) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.chronicle_people') is null
        or to_regclass('pre.chronicle_chapters') is null
        or to_regclass('pre.chronicle_pictures') is null
        or to_regclass('pre.chronicle_threads') is null
        or to_regclass('pre.chronicle_plots') is null
        or to_regclass('pre.chronicle_sessions') is null
        or to_regprocedure('pre_private.chronicle_book_signal(uuid)') is null
        or to_regprocedure('pre.delete_chronicle_episode(uuid,uuid,bigint)') is null then
      raise exception 'Incomplete PRE chronicle prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
