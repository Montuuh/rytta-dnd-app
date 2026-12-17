-- RYT-243: the DM orders the quest journal and the objectives of a quest.
--
-- Owner, 17 December 2026: "Poder reordenar subtareas de las misiones. Poder reordenar las
-- misiones." Answers: Players see the DM's order; a grip as in the Libro index; reordering
-- visible objectives does not mark a quest as changed for Players.
--
-- What.
--   - public.quests.position: the DM's order (lower first). Existing quests keep the order the DM
--     saw (last updated first), backfilled only when the column is added; a new quest takes the
--     top. The status groups of the journal keep
--     this order inside each group.
--   - public.list_quests(target_campaign): the DM and Players both read quests by position (it
--     was last update for the DM and last visible change for Players).
--   - public.reorder_quests(target_campaign, ordered uuid[]): DM only. The listed quests take the
--     positions they already hold among themselves in the new order, so reordering one status
--     group never moves another. No revision bump: an editor open on a quest stays current. The
--     quest signal is bumped only when the order of published quests changed.
--   - public.save_quest: same contract; objectives already kept the payload order. A change that
--     only reorders visible objectives bumps the signal (Players refresh) but not the quest's
--     player_changed_at, so it is not marked as new. Publishing a draft moves it to the top, so
--     its place says nothing about when the DM wrote it.
--
-- Actor matrix. anon: no execution. Outsider, Player, DM of another campaign: Forbidden for
-- reorder_quests; list_quests unchanged (members while the module is on). DM (or admin access,
-- as private.is_campaign_dm): reorder.
--
-- Data. One integer column with a backfill; at most 200 quests per campaign, so a reorder list
-- holds at most 200 ids.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
-- Added and backfilled once: a later run (PRE when production applies) keeps the order set since.
do $add$
begin
  if not exists (select 1 from pg_attribute a
                  where a.attrelid = 'public.quests'::regclass and a.attname = 'position'
                    and not a.attisdropped) then
    alter table public.quests add column position integer not null default 0;
    update public.quests q set position = o.n
      from (select q2.id, (row_number() over (partition by q2.campaign_id
              order by q2.updated_at desc, q2.id))::integer as n
              from public.quests q2) o
     where o.id = q.id;
  end if;
end;
$add$;
comment on column public.quests.position is
  'RYT-243 the DM''s order, lower first. One quest per place in a campaign: save_quest inserts at '
  'min - 1 under the campaign lock and reorder_quests only permutes the places it is given.';
create index if not exists quests_campaign_position on public.quests (campaign_id, position);

/** A quest's Player view with its visible objectives in id order, to tell a reorder apart. */
create or replace function private.quest_visible_unordered(view jsonb)
returns jsonb language sql immutable set search_path = '' as $fn$
  select case when view is null then null
    else jsonb_set(view, '{objectives}', coalesce((
      select jsonb_agg(o order by o->>0) from jsonb_array_elements(view->'objectives') o),
      '[]'::jsonb)) end;
$fn$;

/** The campaign's quests in the DM's order: every quest for its DM, published ones for Players. */
create or replace function public.list_quests(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean;
begin
  if not private.can_read_quests(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  dm := private.is_campaign_dm(target_campaign);
  return jsonb_build_object('dm', dm, 'quests', coalesce((
    select jsonb_agg(case when dm then private.quest_dm_json(q.id)
        else private.quest_player_json(q.id, (select auth.uid())) end
      order by q.position, q.created_at desc, q.id)
      from public.quests q
     where q.campaign_id = target_campaign and (dm or q.published)), '[]'::jsonb));
end;
$fn$;

/** Puts the listed quests in this order among the positions they already hold (DM only). */
create or replace function public.reorder_quests(target_campaign uuid, ordered uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare slots integer[]; seen_before uuid[]; seen_after uuid[];
begin
  if target_campaign is null or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if ordered is null or cardinality(ordered) = 0 or cardinality(ordered) > 200
      or array_position(ordered, null) is not null
      or (select count(distinct x) from unnest(ordered) x) <> cardinality(ordered) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  -- One writer per campaign at a time, as save_quest.
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if (select count(*) from public.quests q
       where q.campaign_id = target_campaign and q.id = any(ordered)) <> cardinality(ordered) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  slots := array(select q.position from public.quests q
                  where q.campaign_id = target_campaign and q.id = any(ordered)
                  order by q.position, q.created_at desc, q.id);
  seen_before := array(select q.id from public.quests q
                         where q.campaign_id = target_campaign and q.published
                         order by q.position, q.created_at desc, q.id);
  update public.quests q set position = slots[o.n]
    from unnest(ordered) with ordinality o(id, n)
   where q.campaign_id = target_campaign and q.id = o.id and q.position <> slots[o.n];
  seen_after := array(select q.id from public.quests q
                        where q.campaign_id = target_campaign and q.published
                        order by q.position, q.created_at desc, q.id);
  if seen_after is distinct from seen_before then perform private.quest_signal(target_campaign); end if;
  return jsonb_build_object('ids', to_jsonb(ordered));
end;
$fn$;

/** Creates or replaces a quest and its objectives (DM only), with a revision check. */
create or replace function public.save_quest(target_campaign uuid, target_quest uuid,
  expected_revision bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  current public.quests;
  new_title text;
  new_summary text;
  new_status text;
  new_published boolean;
  new_note text;
  objectives jsonb := '[]'::jsonb;
  item jsonb;
  old_objectives jsonb;
  old_item jsonb;
  before_view jsonb;
  after_view jsonb;
  next_position integer := 0;
  objective_id uuid;
  new_body text;
  new_visible boolean;
  new_done boolean;
  changed timestamptz;
begin
  if target_campaign is null or target_quest is null or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  -- The whole quest is replaced, so a payload must carry every part, objectives and note included.
  if jsonb_typeof(payload) is distinct from 'object' or jsonb_typeof(payload->'objectives') is distinct from 'array'
      or jsonb_typeof(payload->'note') is distinct from 'string' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_title := private.check_text(payload->>'title', 120, false);
  new_summary := private.check_text(payload->>'summary', 4000, true);
  new_note := nullif(private.check_text(payload->>'note', 4000, true), '');
  new_status := payload->>'status';
  if new_status is null or new_status not in ('rumour', 'active', 'completed', 'failed') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if jsonb_typeof(payload->'published') is distinct from 'boolean' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_published := (payload->>'published')::boolean;
  if jsonb_array_length(payload->'objectives') > 20 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  begin
    for item in select * from jsonb_array_elements(payload->'objectives') loop
      if jsonb_typeof(item) <> 'object' or jsonb_typeof(item->'id') <> 'string'
          or jsonb_typeof(item->'visible') <> 'boolean' or jsonb_typeof(item->'done') <> 'boolean' then
        raise exception 'Invalid request' using errcode = '22023'; end if;
      begin
        objective_id := (item->>'id')::uuid;
      exception when invalid_text_representation then
        raise exception 'Invalid request' using errcode = '22023';
      end;
      if objectives @> jsonb_build_array(jsonb_build_object('id', objective_id)) then
        raise exception 'Invalid request' using errcode = '22023'; end if;
      objectives := objectives || jsonb_build_array(jsonb_build_object('id', objective_id,
        'body', private.check_text(item->>'body', 200, false),
        'visible', (item->>'visible')::boolean, 'done', (item->>'done')::boolean));
    end loop;
  end;

  -- One writer per campaign at a time: concurrent creates of the same id replay instead of failing.
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select * into current from public.quests q where q.id = target_quest for update;
  -- An id taken in another campaign looks like any other collision.
  if found and current.campaign_id <> target_campaign then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if not found then
    if expected_revision is not null then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if (select count(*) from public.quests q where q.campaign_id = target_campaign) >= 200 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    -- A new quest takes the top of the journal.
    insert into public.quests (id, campaign_id, title, summary, status, published, created_by, position)
      values (target_quest, target_campaign, new_title, new_summary, new_status, new_published,
        (select auth.uid()),
        coalesce((select min(q.position) from public.quests q where q.campaign_id = target_campaign), 1) - 1);
  else
    if expected_revision is null then
      -- A retried create: the same content is a replay; anything else is a conflict.
      if current.revision = 1 and current.title = new_title and current.summary = new_summary
          and current.status = new_status and current.published = new_published
          and (select n.body from private.quest_notes n where n.quest_id = target_quest) is not distinct from new_note
          and coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'body', o.body,
                'visible', o.visible, 'done', o.done) order by o.position)
              from public.quest_objectives o where o.quest_id = target_quest), '[]'::jsonb) = objectives then
        return private.quest_dm_json(target_quest);
      end if;
      raise exception 'Stale revision' using errcode = 'P0001';
    end if;
    if current.revision <> expected_revision then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    before_view := private.quest_visible(target_quest);
    update public.quests q set title = new_title, summary = new_summary,
        status = new_status, published = new_published,
        revision = q.revision + 1, updated_at = now(),
        -- Publishing a draft brings it to the top, where Players look for news.
        position = case when new_published and not current.published
          then coalesce((select min(q2.position) from public.quests q2
                          where q2.campaign_id = target_campaign), 1) - 1
          else q.position end
      where q.id = target_quest;
  end if;

  select coalesce(jsonb_object_agg(o.id::text, jsonb_build_object('body', o.body,
      'visible', o.visible, 'done', o.done, 'changed_at', o.player_changed_at)), '{}'::jsonb)
    into old_objectives
    from public.quest_objectives o where o.quest_id = target_quest;
  delete from public.quest_objectives o where o.quest_id = target_quest;
  for item in select * from jsonb_array_elements(objectives) loop
    objective_id := (item->>'id')::uuid;
    new_body := item->>'body';
    new_visible := (item->>'visible')::boolean;
    new_done := (item->>'done')::boolean;
    old_item := old_objectives->(objective_id::text);
    changed := case
      when not new_visible then null
      when old_item is null or not (old_item->>'visible')::boolean or old_item->>'body' <> new_body
        or (old_item->>'done')::boolean <> new_done then now()
      else (old_item->>'changed_at')::timestamptz end;
    begin
      insert into public.quest_objectives (id, campaign_id, quest_id, position, body, visible, done,
          player_changed_at)
        values (objective_id, target_campaign, target_quest, next_position, new_body, new_visible, new_done, changed);
    exception when unique_violation then
      raise exception 'Invalid request' using errcode = '22023';
    end;
    next_position := next_position + 1;
  end loop;

  if new_note is null then
    delete from private.quest_notes n where n.quest_id = target_quest;
  else
    insert into private.quest_notes (quest_id, campaign_id, body)
      values (target_quest, target_campaign, new_note)
      on conflict (quest_id) do update set body = excluded.body;
  end if;

  after_view := private.quest_visible(target_quest);
  if after_view is not null and after_view is distinct from before_view then
    -- Only a new order of the same visible objectives: Players refresh without a "new" mark.
    if private.quest_visible_unordered(after_view)
        is distinct from private.quest_visible_unordered(before_view) then
      update public.quests q set player_changed_at = now() where q.id = target_quest;
    end if;
    perform private.quest_signal(target_campaign);
  elsif after_view is null and before_view is not null then
    perform private.quest_signal(target_campaign);
  end if;
  return private.quest_dm_json(target_quest);
end;
$fn$;

revoke all on function private.quest_visible_unordered(jsonb) from public, anon, authenticated;
revoke all on function public.reorder_quests(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_quests(uuid, uuid[]) to authenticated;
revoke all on function public.list_quests(uuid) from public, anon;
grant execute on function public.list_quests(uuid) to authenticated;
revoke all on function public.save_quest(uuid, uuid, bigint, jsonb) from public, anon;
grant execute on function public.save_quest(uuid, uuid, bigint, jsonb) to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.quests') is null
        or to_regclass('pre.quest_objectives') is null
        or to_regprocedure('pre_private.quest_visible(uuid)') is null
        or to_regprocedure('pre_private.quest_signal(uuid)') is null
        or to_regprocedure('pre_private.can_read_quests(uuid)') is null then
      raise exception 'Incomplete PRE quest prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
