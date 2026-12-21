-- RYT-258: the summary of a session lives in the chapter of its episode (ADR 075, decisions H5, T1-T4).
--
-- What. Same signatures, for the clients already open and the ones that follow:
--   - close_chronicle_session: three optional payload keys. summary (at most 600) goes to the chapter;
--     summary_revision is the revision of the episode's chapter the DM saw; share says whether Players
--     read the summary with the module off. When the episode has exactly one chapter, nobody wrote its
--     body, no other session made it and nobody else holds its pen (a save or a take in the last two
--     minutes), the close fills it: the body from the notes, the title and summary only when the payload
--     brings a summary (an empty one counts). Otherwise it makes a new chapter, as before. A payload
--     without the new keys never replaces a title and shares nothing. The answer has the same shape in
--     every case; its chapter id is the one filled, the one sent, or the first close's on a retry.
--   - save_session_continuity: shared_recap null leaves the journal's recap alone; an empty text removes
--     it and any other replaces it, as before. saved_at moves only when the text changes.
--   - get_session_continuity: sharedRecap reads the stored recap itself, so a client that sends it back
--     never writes a chapter's summary over it. Adds hasSummary: get_last_summary has something to read.
--   - get_shared_session_recap: the text of get_last_summary, or an empty string.
--
-- Actor matrix (unchanged). close_chronicle_session, save_session_continuity and
-- get_session_continuity: the campaign DM only. get_shared_session_recap: any active member, under the
-- rules of get_last_summary. anon: no execution. The private note, next scene and pending reward stay in
-- private.session_handoffs, which only the DM's read returns.
--
-- Races. The close takes the campaign lock before it looks at the episode's chapter; a moved
-- summary_revision, or a summary over one the DM did not see, is a Stale revision and writes nothing.
-- A session closes once: a retry returns the chapter of the first close; a retry with share false still
-- takes the summary back.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. No table, column or row changes. To undo, apply again close_chronicle_session from
-- 20270119120000_chronicle_live_notes.sql, get_session_continuity from 20270108120000_gold_journal.sql,
-- and save_session_continuity and get_shared_session_recap from
-- 20261206120000_encounter_session_preparation.sql.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** The DM closes the open session into a chapter. payload: episode, title, played_on (a date or
    null), skip (ids of notes left out) and, optional, summary, summary_revision and share. A session
    closes once; closing it again returns the chapter it made, whatever chapter id comes with the
    retry. Replaces 20270119120000_chronicle_live_notes.sql. */
create or replace function public.close_chronicle_session(target_campaign uuid, target_session uuid,
  target_chapter uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  me uuid := (select auth.uid());
  s public.chronicle_sessions; n record; f public.chronicle_facts;
  new_episode smallint; new_title text; skipped uuid[] := '{}';
  body jsonb := '[]'::jsonb; block jsonb; block_id text; anchor text; anchor_index integer;
  dm_notes jsonb := '[]'::jsonb; d jsonb; text_out text;
  new_summary text := ''; seen_revision bigint; share boolean; told public.chronicle_chapters;
  fold boolean := false; brings_summary boolean := false; saved_id uuid := target_chapter; base bigint := 1;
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
  if payload->'summary' is not null and jsonb_typeof(payload->'summary') <> 'null' then
    if jsonb_typeof(payload->'summary') <> 'string' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    new_summary := private.check_text(payload->>'summary', 600, true);
    brings_summary := true;
  end if;
  if payload->'summary_revision' is not null and jsonb_typeof(payload->'summary_revision') <> 'null' then
    if jsonb_typeof(payload->'summary_revision') <> 'number'
        or payload->>'summary_revision' !~ '^[0-9]{1,15}$' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    seen_revision := (payload->>'summary_revision')::bigint;
  end if;
  if payload->'share' is not null and jsonb_typeof(payload->'share') <> 'null' then
    if jsonb_typeof(payload->'share') <> 'boolean' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    share := (payload->>'share')::boolean;
  end if;

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into s from public.chronicle_sessions x
    where x.id = target_session and x.campaign_id = target_campaign for update;
  if not found then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  if s.closed_at is not null then
    if share is false and s.chapter_id is not null then
      perform private.chronicle_share_summary(target_campaign, s.chapter_id, false, false); end if;
    return jsonb_build_object('session', private.chronicle_live_session_json(s.id, dm),
      'chapter', case when s.chapter_id is null then null
        else private.chronicle_chapter_json(s.chapter_id, dm) end);
  end if;

  -- The episode's only chapter: filled when nobody has written its body, no other session made it and
  -- nobody else is writing it now.
  if (select count(*) from public.chronicle_chapters c
      where c.campaign_id = target_campaign and c.episode = new_episode) = 1 then
    select * into told from public.chronicle_chapters c
      where c.campaign_id = target_campaign and c.episode = new_episode for update;
    fold := not told.written
      and (told.writer is null or told.writer = me or told.writer_seen_at < now() - interval '2 minutes')
      and not exists (select 1 from public.chronicle_sessions x
      where x.campaign_id = target_campaign and x.chapter_id = told.id);
    -- A title or summary never replaces one the DM did not see.
    if told.revision <> seen_revision or (fold and seen_revision is null and brings_summary
        and ((told.summary <> '' and new_summary <> '' and new_summary <> told.summary)
          or (told.title <> '' and new_title <> '' and new_title <> told.title))) then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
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

  if fold then
    saved_id := told.id;
    base := told.revision;
    perform public.set_chronicle_pen(target_campaign, saved_id, 'take');
  else
    perform public.create_chronicle_chapter(target_campaign, saved_id, jsonb_build_object(
      'episode', new_episode, 'title', new_title, 'played_on', payload->'played_on'));
  end if;
  perform public.save_chronicle_chapter(target_campaign, saved_id, base, jsonb_build_object(
    'episode', new_episode,
    'title', case when fold and told.title <> '' and (new_title = '' or not brings_summary)
      then told.title else new_title end,
    'summary', case when fold and new_summary = '' then told.summary else new_summary end,
    'cover_id', case when fold then told.cover_id end,
    'body', case when fold and jsonb_array_length(body) = 0 then told.body
      else jsonb_build_object('type', 'doc', 'content', body) end));
  for d in select x from jsonb_array_elements(dm_notes) x loop
    anchor_index := greatest((d->>'at')::integer, 0);
    anchor := (body->anchor_index->'attrs')->>'id';
    insert into private.chronicle_dm_notes (id, campaign_id, chapter_id, block_id, place_index, place,
        colour, body, created_by, updated_by)
      values (gen_random_uuid(), target_campaign, saved_id, anchor, anchor_index, 'page', 'yellow',
        d->>'body', me, me);
  end loop;
  if new_summary <> '' or share is false then
    perform private.chronicle_share_summary(target_campaign, saved_id, share,
      not fold or told.summary <> new_summary);
  end if;
  if new_summary <> '' then
    if not fold or told.summary = '' then perform private.chronicle_signal(target_campaign); end if;
  end if;
  -- A client that sends the summary has finished with the chapter; an older one goes on writing it.
  if brings_summary then
    perform public.set_chronicle_pen(target_campaign, saved_id, 'release'); end if;

  update public.chronicle_sessions x set episode = new_episode, closed_at = now(), closed_by = me,
      chapter_id = saved_id
    where x.id = s.id;
  perform private.chronicle_live_signal(target_campaign);
  return jsonb_build_object('session', private.chronicle_live_session_json(s.id, dm),
    'chapter', private.chronicle_chapter_json(saved_id, dm));
end;
$fn$;

/** Replaces 20261206120000_encounter_session_preparation.sql: a null shared_recap keeps the stored one. */
create or replace function public.save_session_continuity(target_campaign uuid,expected_revision bigint,target_encounter uuid,use_latest boolean,
  private_note text,next_scene text,pending_reward text,shared_recap text,request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare payload jsonb := jsonb_build_array('session_continuity',target_campaign,expected_revision,target_encounter,use_latest,
    private.content_digest(jsonb_build_array(private_note,next_scene,pending_reward,shared_recap)));
  replay jsonb; current_revision bigint; encounter uuid := target_encounter; publish text;
begin
  perform private.combat_require_dm(target_campaign);
  replay := private.combat_begin(target_campaign,request_id,payload);
  if replay is not null then return replay; end if;
  select h.revision into current_revision from private.session_handoffs h where h.campaign_id=target_campaign;
  if coalesce(current_revision,0) is distinct from expected_revision then raise exception 'Stale revision' using errcode='P0001'; end if;
  if use_latest then
    select e.id into encounter from public.encounters e where e.campaign_id=target_campaign and e.status='ended' order by e.ended_at desc nulls last,e.id limit 1;
  elsif encounter is not null and not exists(select from public.encounters where id=encounter and campaign_id=target_campaign) then
    raise exception 'Encounter unavailable' using errcode='42501'; end if;
  insert into private.session_handoffs(campaign_id,encounter_id,private_note,next_scene,pending_reward,revision)
    values(target_campaign,encounter,private.check_text(private_note,2000,true),private.check_text(next_scene,2000,true),
      private.check_text(pending_reward,2000,true),expected_revision+1)
    on conflict(campaign_id) do update set encounter_id=excluded.encounter_id,private_note=excluded.private_note,
      next_scene=excluded.next_scene,pending_reward=excluded.pending_reward,revision=excluded.revision;
  if shared_recap is not null then
    publish := private.check_text(shared_recap,2000,true);
    if publish='' then delete from private.session_publications where campaign_id=target_campaign;
    else insert into private.session_publications as p(campaign_id,recap,saved_at) values(target_campaign,publish,now())
      on conflict(campaign_id) do update set recap=excluded.recap,saved_at=now() where p.recap<>excluded.recap;
    end if;
  end if;
  return private.combat_finish(request_id,payload,jsonb_build_object('revision',expected_revision+1));
end;
$fn$;

/** Replaces 20270108120000_gold_journal.sql: the stored recap itself, and hasSummary. */
create or replace function public.get_session_continuity(target_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare h private.session_handoffs; recent public.encounters; scene_name text; reward_text text;
begin
  perform private.combat_require_dm(target_campaign);
  select * into h from private.session_handoffs where campaign_id=target_campaign;
  if h.campaign_id is null then
    select * into recent from public.encounters where campaign_id=target_campaign and status='ended' order by ended_at desc nulls last,id limit 1;
    select p.reward into reward_text from private.encounter_plans p where p.encounter_id=recent.id;
    select s.name into scene_name from public.encounters e join private.encounter_plans p on p.encounter_id=e.id
      join public.tabletop_scenes s on s.campaign_id=e.campaign_id and s.id=p.scene_id
      where e.campaign_id=target_campaign and e.status='draft' order by e.updated_at desc,e.id limit 1;
  else
    select * into recent from public.encounters where id=h.encounter_id and campaign_id=target_campaign;
  end if;
  return jsonb_build_object('lastEncounter',case when recent.id is not null then jsonb_build_object('id',recent.id,'name',recent.name) end,
    'privateNote',coalesce(h.private_note,''),'nextScene',coalesce(h.next_scene,scene_name,''),'pendingReward',coalesce(h.pending_reward,reward_text,''),
    'sharedRecap',coalesce((select p.recap from private.session_publications p where p.campaign_id=target_campaign),''),'revision',coalesce(h.revision,0),
    'hasSummary',public.get_last_summary(target_campaign) is not null,
    'promises',coalesce((select jsonb_agg(private.reward_promise_json(p.id) order by p.created_at,p.id)
      from public.reward_promises p where p.campaign_id=target_campaign and p.status='open'),'[]'::jsonb));
end;
$fn$;

/** What the table reads as the last time, as plain text. Replaces
    20261206120000_encounter_session_preparation.sql. */
create or replace function public.get_shared_session_recap(target_campaign uuid)
returns text language plpgsql stable security definer set search_path='' as $fn$
begin
  return coalesce(public.get_last_summary(target_campaign)->>'summary','');
end;
$fn$;

revoke all on function public.close_chronicle_session(uuid, uuid, uuid, jsonb),
  public.save_session_continuity(uuid, bigint, uuid, boolean, text, text, text, text, uuid),
  public.get_session_continuity(uuid), public.get_shared_session_recap(uuid)
  from public, anon, authenticated;
grant execute on function public.close_chronicle_session(uuid, uuid, uuid, jsonb),
  public.save_session_continuity(uuid, bigint, uuid, boolean, text, text, text, text, uuid),
  public.get_session_continuity(uuid), public.get_shared_session_recap(uuid)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.chronicle_dm_notes') is null
        or to_regclass('pre_private.session_handoffs') is null
        or to_regclass('pre.reward_promises') is null
        or to_regprocedure('pre.get_last_summary(uuid)') is null
        or to_regprocedure('pre_private.chronicle_share_summary(uuid,uuid,boolean,boolean)') is null
        or to_regprocedure('pre_private.combat_begin(uuid,uuid,jsonb)') is null
        or to_regprocedure('pre_private.chronicle_live_session_json(uuid,boolean)') is null then
      raise exception 'Incomplete PRE session summary prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
