-- RYT-265, part 4 of 5: what the table hears of the stash, what waits for whoever has not come, and the stash
-- in the treasury (owner's decisions G7 and G8, 23 December 2026; ADR 080). Parts 1 to 3 are
-- 20270302120000_stash.sql, 20270302125000_stash_rpcs.sql and 20270302130000_stash_loot_and_sales.sql.
--
-- What.
--   - One kind of news more, 'stash_left' (module inventory): the DM left loot in the stash. Its subject is
--     the request, so a batch is one row and one card. private.stash_news of part 3 already writes it. Its
--     character is null; private.news_view adds subject.things, what the card paints of its first three.
--   - player_news.held: the row was written while its character was absent. It waits (private.news_waits)
--     until the character is back, and until then private.news_view answers null, so the list, the bell, the
--     dots, the card and the phone do not have it, and the marks do not touch it. When the character is back,
--     by hand or because the game ended, private.news_back writes back_at and brings updated_at to that
--     moment: the row counts as arrived now. created_at stays, so the card says the day it was given, and
--     news_view says away. A row that waits more than 30 days is never read, as any other; the thing is in
--     the satchel all the same. What was news before the absence stays readable during it.
--   - news_summary counts 'stash_left' among the cards.
--   - The phone: no new kind and no new switch. private.push_stash answers a 'gift' without a character and
--     with "stash": true; a gift for the person in the same transaction wins, so there is one notice. Coming
--     back rings nothing: the card and the bell tell it.
--   - get_economy_snapshot gains the key 'stash' (private.economy_stash: gold, holdings, the flows of its
--     purse per level, reward groups), prices the definitions that only the stash holds, and leaves the
--     movements of kind 'stash' out of flows and river: gold that changes place is no income.
--
-- Actor matrix. Unchanged: news are read by their own Player only, the snapshot by the DM. The new functions
--   have no grants. An absent Player learns nothing from a mark: mark_news_seen does not count what waits.
--   export_my_data still has every row of the caller, also what waits.
--
-- Locks. news_back runs inside the update of the character, after the campaign and the character; the marks
-- of the tray skip locked rows, so neither waits for the other. A row written at the very moment of a return
-- could miss it: news_waits also asks whether the character is absent now, so nothing is hidden for good.
--
-- How. news_module and news_view are replaced, from 20270216120000_player_news.sql. The others are changed in
-- place from pg_get_functiondef: each anchor is counted, a patch already there is skipped, a changed text raises.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists, and the patches run
-- in both.
-- Clients already open keep working. They drop a row whose kind they do not know and the keys they do not
-- know; until they reload, their bell can count a 'stash_left' they do not show.
-- Recovery, in both environments, before the one of part 3. Drop the triggers hold_news and bring_news_back; take
-- news_module and news_view from 20270216120000_player_news.sql; remove what the patches add to
-- news_payload_ok, news_summary, mark_news_seen, mark_news_card_shown, push_facts, push_from_news and
-- get_economy_snapshot; then drop news_waits, news_hold, news_back, push_stash and economy_stash. Keep the
-- columns and the kind of the CHECK: with the former news_module nothing writes it.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table private.player_news add column if not exists held boolean not null default false;
alter table private.player_news add column if not exists back_at timestamptz;
comment on column private.player_news.held is
  'RYT-265: written while its character was absent. Hidden until back_at.';
do $kinds$
declare con record;
begin
  for con in select c.conname from pg_constraint c
      where c.conrelid = 'private.player_news'::regclass and c.contype = 'c'
        and pg_get_constraintdef(c.oid) like '%kit_undone%' loop
    execute format('alter table private.player_news drop constraint %I', con.conname);
  end loop;
end;
$kinds$;
alter table private.player_news add constraint player_news_kind_check check (kind in ('kit_undone',
  'order_decided', 'proposal_decided', 'trade_ended', 'trade_invited', 'item_received', 'item_removed',
  'gold_changed', 'quest_revealed', 'quest_changed', 'shop_opened', 'chronicle_revealed', 'level_available',
  'rest_resolved', 'stash_left'));

/** The module a kind belongs to; null for an unknown kind. */
create or replace function private.news_module(news_kind text) returns text
language sql immutable set search_path = '' as $fn$
  select case
    when news_kind in ('kit_undone', 'proposal_decided', 'trade_ended', 'trade_invited', 'item_received',
      'item_removed', 'gold_changed', 'stash_left') then 'inventory'
    when news_kind in ('order_decided', 'shop_opened') then 'shops'
    when news_kind in ('quest_revealed', 'quest_changed') then 'quests'
    when news_kind = 'chronicle_revealed' then 'chronicles'
    when news_kind in ('level_available', 'rest_resolved') then 'party'
  end;
$fn$;

/** Whether a row still waits for its character, who was absent when it was written, to be back. */
create or replace function private.news_waits(n private.player_news) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select n.held and n.back_at is null and exists (select 1 from public.characters c
    where c.campaign_id = n.campaign_id and c.id = n.character_id and c.absent);
$fn$;

create or replace function private.news_hold() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  new.held := exists (select 1 from public.characters c
    where c.campaign_id = new.campaign_id and c.id = new.character_id and c.absent);
  return new;
end;
$fn$;
drop trigger if exists hold_news on private.player_news;
create trigger hold_news before insert on private.player_news
  for each row execute function private.news_hold();

/** The character is back: what waited for it arrives now, in the order it was given. */
create or replace function private.news_back() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare reader uuid;
begin
  for reader in
    with waiting as (
      select n.id, row_number() over (order by n.created_at desc, n.id desc) - 1 place
        from private.player_news n
       where n.campaign_id = new.campaign_id and n.character_id = new.id and n.held and n.back_at is null),
    back as (
      update private.player_news n set back_at = now(),
          -- A microsecond apart: a page of the tray ends between two of them.
          updated_at = case when n.seen_at is null and n.card_shown_at is null
            then now() - w.place * interval '1 microsecond' else n.updated_at end
        from waiting w where n.id = w.id returning n.user_id)
    select distinct b.user_id from back b order by b.user_id loop
    if reader = new.user_id then perform private.news_signal(reader, new.campaign_id); end if;
  end loop;
  return null;
end;
$fn$;
drop trigger if exists bring_news_back on public.characters;
create trigger bring_news_back after update of absent on public.characters
  for each row when (old.absent and not new.absent) execute function private.news_back();

/**
 * A row as its recipient reads it, or null when it must not be shown: module switched off for
 * Players, a character the viewer no longer plays or who has not come yet, or a subject the viewer can no
 * longer read.
 */
create or replace function private.news_view(n private.player_news, viewer uuid, modules text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare
  character_name text;
  title text;
  picture text;
  entries jsonb;
  shown jsonb := n.payload;
  subject jsonb;
  target uuid;
begin
  if n.user_id is distinct from viewer or n.created_at <= now() - interval '30 days'
      or n.created_at < private.news_visible_from()
      or not n.module = any(coalesce(modules, '{}'::text[])) or private.news_waits(n) then
    return null; end if;
  if n.character_id is not null then
    select c.name into character_name from public.characters c
      where c.campaign_id = n.campaign_id and c.id = n.character_id and c.user_id = viewer;
    if character_name is null then return null; end if;
  end if;
  if n.kind in ('quest_revealed', 'quest_changed') then
    if not exists (select 1 from public.quests q where q.campaign_id = n.campaign_id and q.id = n.subject_id) then
      return null; end if;
    title := private.quest_visible(n.subject_id) ->> 'title';
    if title is null then return null; end if;
    subject := jsonb_build_object('title', title);
  elsif n.kind = 'shop_opened' then
    if not private.shop_visible(n.subject_id, n.character_id) then return null; end if;
    select s.name, s.image_path into title, picture from public.shops s
      where s.campaign_id = n.campaign_id and s.id = n.subject_id;
    if title is null then return null; end if;
    subject := jsonb_build_object('title', title, 'picture_path', picture);
  elsif n.kind = 'chronicle_revealed' then
    select coalesce(jsonb_agg(x.entry order by x.k), '[]'::jsonb) into entries from (
      select s.k, case s.e ->> 'type'
          when 'person' then (select jsonb_build_object('type', 'person', 'id', p.id, 'title', p.name)
            from public.chronicle_people p
            where p.campaign_id = n.campaign_id and p.id = (s.e ->> 'id')::uuid and not p.dm_only)
          when 'chapter' then (select jsonb_build_object('type', 'chapter', 'id', h.id, 'title', h.title,
              'episode', h.episode)
            from public.chronicle_chapters h
            where h.campaign_id = n.campaign_id and h.id = (s.e ->> 'id')::uuid)
        end entry
      from jsonb_array_elements(coalesce(n.payload -> 'subjects', '[]'::jsonb)) with ordinality s(e, k)) x
      where x.entry is not null;
    if jsonb_array_length(entries) = 0 then return null; end if;
    shown := jsonb_build_object('subjects', (select jsonb_agg(jsonb_build_object('type', e ->> 'type', 'id', e -> 'id')
      order by k) from jsonb_array_elements(entries) with ordinality t(e, k)));
    subject := jsonb_build_object('title', entries -> 0 ->> 'title', 'entries', entries);
  elsif n.kind in ('item_received', 'item_removed') then
    select d.image_path into picture from public.item_definitions d
      where d.campaign_id = n.campaign_id and d.id = (n.payload #>> '{items,0,definition_id}')::uuid;
    subject := jsonb_build_object('title', n.payload #>> '{items,0,name}', 'picture_path', picture);
  elsif n.kind = 'stash_left' then
    -- A Player cannot read these definitions by themselves. The lot says which one it is after a merge.
    select coalesce(jsonb_agg(jsonb_build_object('definition_id', d.id, 'name', d.name,
        'translations', d.translations, 'icon', d.icon, 'category', d.category, 'basic_key', d.basic_key,
        'image_path', coalesce(l.image_path, d.image_path)) order by t.k), '[]'::jsonb) into entries
      from jsonb_array_elements(coalesce(n.payload -> 'items', '[]'::jsonb)) with ordinality t(e, k)
        join private.stash_lots l on l.campaign_id = n.campaign_id and l.id = (t.e ->> 'item_id')::uuid
        join public.item_definitions d on d.campaign_id = n.campaign_id and d.id = l.definition_id
      where t.k <= 3;
    subject := jsonb_build_object('title', n.payload #>> '{items,0,name}',
      'picture_path', entries #>> '{0,image_path}', 'things', entries);
  elsif n.kind = 'order_decided' then
    subject := jsonb_build_object('title', n.payload ->> 'shop_name');
  elsif n.kind = 'proposal_decided' then
    select d.image_path into picture from public.item_definitions d
      where d.campaign_id = n.campaign_id and d.id = (n.payload ->> 'definition_id')::uuid;
    subject := jsonb_build_object('title', n.payload ->> 'item_name', 'picture_path', picture);
  elsif n.kind in ('trade_ended', 'trade_invited') then
    subject := jsonb_build_object('title', n.payload ->> 'partner_name');
  end if;
  -- What touching the row opens, only while the viewer may still see it. Null for the stash: it is one place.
  target := case
    when n.kind in ('quest_revealed', 'quest_changed', 'shop_opened') then n.subject_id
    when n.kind = 'chronicle_revealed' then (entries -> 0 ->> 'id')::uuid
    when n.kind in ('item_received', 'item_removed') then (select i.id from public.inventory_items i
      where i.campaign_id = n.campaign_id and i.character_id = n.character_id
        and i.id = (n.payload #>> '{items,0,item_id}')::uuid and i.quantity > 0)
    when n.kind = 'order_decided' then (select o.id from public.shop_orders o
      where o.campaign_id = n.campaign_id and o.id = n.subject_id and o.character_id = n.character_id)
    when n.kind = 'proposal_decided' then (select p.id from public.item_proposals p
      where p.campaign_id = n.campaign_id and p.id = n.subject_id and p.character_id = n.character_id)
    when n.kind in ('trade_ended', 'trade_invited') then (select t.id from public.trades t
      where t.campaign_id = n.campaign_id and t.id = n.subject_id
        and n.character_id in (t.initiator_character, t.partner_character))
    else n.character_id end;
  return jsonb_build_object('id', n.id, 'kind', n.kind, 'module', n.module, 'subject_id', target,
    'character_id', n.character_id, 'character_name', character_name,
    -- Someone outside the members (a super admin through admin access) reads as the DM, unnamed.
    'actor_name', (select p.username from public.profiles p where p.user_id = n.actor_id
      and exists (select 1 from public.campaign_members m
        where m.campaign_id = n.campaign_id and m.user_id = n.actor_id)),
    'actor_role', coalesce((select m.role from public.campaign_members m
      where m.campaign_id = n.campaign_id and m.user_id = n.actor_id),
      case when n.actor_id is not null then 'dm' end),
    'payload', shown, 'subject', subject, 'created_at', n.created_at, 'updated_at', n.updated_at,
    'session', (select jsonb_build_object('id', s.id, 'episode', s.episode, 'opened_at', s.opened_at)
      from public.chronicle_sessions s where s.campaign_id = n.campaign_id and s.id = n.session_id),
    'seen', n.seen_at is not null,
    'card_pending', n.kind in ('item_received', 'stash_left') and n.card_shown_at is null
      and n.seen_at is null and n.undone_at is null,
    'undone', n.undone_at is not null, 'away', n.held);
end;
$fn$;

/** What a notice says when a transaction left something in the stash and the person's tray shows it, or null. */
create or replace function private.push_stash(target_campaign uuid, viewer uuid, tx xid8) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if exists (select 1 from private.player_news n join public.campaigns c on c.id = n.campaign_id
      where n.user_id = viewer and n.campaign_id = target_campaign and n.tx_id = tx and n.kind = 'stash_left'
        and private.news_view(n, viewer, c.player_modules) is not null) then
    return '{"kind": "gift", "character_id": null, "stash": true}'::jsonb;
  end if;
  return null;
end;
$fn$;

/**
 * The stash for the treasury: what it has now and, for each level of the snapshot's river, what came into its
 * purse from outside and what left it for nowhere. Gold put in, taken out or shared between the stash and the
 * characters only changes place. A move without a character is the DM's own: characters are never deleted alone.
 */
create or replace function private.economy_stash(target_campaign uuid, oldest timestamptz,
  level_from timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $fn$
  with levels as (
    select a.from_at, a.to_at, greatest(a.from_at, oldest) starts from (
      select e.id, e.created_at from_at, lead(e.created_at) over (order by e.created_at, e.id) to_at
        from public.campaign_events e
       where e.campaign_id = target_campaign and e.kind = 'party_level'
         and jsonb_typeof(e.after_value -> 'party_level') = 'number'
       order by e.created_at desc, e.id desc limit 6) a
    union all
    select null, null, oldest where not exists (select 1 from public.campaign_events e
      where e.campaign_id = target_campaign and e.kind = 'party_level'))
  select jsonb_build_object(
    'gold', coalesce((select s.gold from private.stashes s where s.campaign_id = target_campaign), 0),
    'holdings', coalesce((select jsonb_agg(jsonb_build_object('definition_id', h.definition_id,
        'source', h.source, 'quantity', h.quantity) order by h.definition_id, h.source)
      from (select l.definition_id, l.source, sum(l.quantity) quantity from private.stash_lots l
             where l.campaign_id = target_campaign and l.quantity > 0
             group by l.definition_id, l.source) h), '[]'::jsonb),
    'river', (select coalesce(jsonb_agg(jsonb_build_object('from', v.from_at,
        'loot', coalesce(f.loot, 0), 'sale', coalesce(f.sale, 0), 'manual_in', coalesce(f.manual_in, 0),
        'manual_out', coalesce(f.manual_out, 0)) order by v.from_at nulls first), '[]'::jsonb)
      from levels v left join lateral (select
          sum(m.delta) filter (where m.kind = 'gold_loot') loot,
          sum(m.delta) filter (where m.kind in ('sold', 'sold_back')) sale,
          sum(m.delta) filter (where m.kind = 'gold_in' and m.character_id is null) manual_in,
          -sum(m.delta) filter (where m.kind = 'gold_out' and m.character_id is null) manual_out
        from private.stash_moves m
       where m.campaign_id = target_campaign and m.lot_id is null and m.created_at >= v.starts
         and (v.to_at is null or m.created_at < v.to_at)) f on true),
    'reward_groups', (select count(distinct m.group_id)::integer from private.stash_moves m
      where m.campaign_id = target_campaign and m.kind = 'gold_loot' and m.created_at >= level_from));
$fn$;

revoke all on function private.news_module(text), private.news_waits(private.player_news),
  private.news_hold(), private.news_back(), private.news_view(private.player_news, uuid, text[]),
  private.push_stash(uuid, uuid, xid8), private.economy_stash(uuid, timestamptz, timestamptz)
  from public, anon, authenticated;
$ddl$;
begin
  if to_regprocedure('private.stash_news(uuid,uuid,text)') is null then
    raise exception 'Apply 20270302130000_stash_loot_and_sales.sql first'; end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.stash_news(uuid,uuid,text)') is null
        or to_regprocedure('pre_private.news_view(pre_private.player_news,uuid,text[])') is null
        or to_regprocedure('pre_private.news_signal(uuid,uuid)') is null
        or to_regprocedure('pre_private.push_gift(uuid,uuid,xid8)') is null
        or to_regclass('pre.campaign_events') is null then
      raise exception 'Incomplete PRE prerequisites for the news of the stash';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

do $patches$
declare env text; helper text; patch record; fn regprocedure; def text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    for patch in select * from (values
      (helper || '.news_payload_ok(text,jsonb)', '''stash_left''', 1,
        'when ''item_removed'' then array[''items'', ''more'', ''more_undone'', ''gold'']',
        'when ''item_removed'' then array[''items'', ''more'', ''more_undone'', ''gold'']' || chr(10)
          || '    when ''stash_left'' then array[''items'', ''more'', ''gold'']'),
      (env || '.news_summary(uuid)', '''stash_left''', 1,
        'v.kind = ''item_received''', 'v.kind in (''item_received'', ''stash_left'')'),
      (env || '.mark_news_seen(uuid,timestamptz)', '.news_waits(', 1,
        'and x.updated_at <= shown_until',
        'and x.updated_at <= shown_until and not ' || helper || '.news_waits(x)'),
      (env || '.mark_news_card_shown(uuid,uuid[])', '.news_waits(', 1,
        'and (x.card_shown_at is null or x.seen_at is null)',
        'and (x.card_shown_at is null or x.seen_at is null) and not ' || helper || '.news_waits(x)'),
      (helper || '.push_facts(' || helper || '.push_outbox,uuid)', '.push_stash(', 1,
        'if given_to is null then return null; end if;',
        'if given_to is null then return ' || helper
          || '.push_stash(o.campaign_id, viewer, (o.facts ->> ''tx'')::xid8); end if;'),
      (helper || '.push_from_news()', '.push_stash(', 1,
        'and ' || helper || '.push_gift(new.campaign_id, new.user_id, new.tx_id) is not null',
        'and (' || helper || '.push_gift(new.campaign_id, new.user_id, new.tx_id) is not null' || chr(10)
          || '          or ' || helper || '.push_stash(new.campaign_id, new.user_id, new.tx_id) is not null)'),
      (env || '.get_economy_snapshot(uuid,timestamptz)', '.economy_stash(', 1,
        '''quests'', (select jsonb_build_object(',
        '-- RYT-265 (optional in version 1).' || chr(10) || '    ''stash'', ' || helper
          || '.economy_stash(target_campaign, oldest, level_from),' || chr(10)
          || '    ''quests'', (select jsonb_build_object('),
      (env || '.get_economy_snapshot(uuid,timestamptz)', '.stash_lots', 2,
        'd.id in (select id from held)',
        'd.id in (select id from held) or d.id in (select sl.definition_id from ' || helper
          || '.stash_lots sl where sl.campaign_id = target_campaign and sl.quantity > 0)'),
      (env || '.get_economy_snapshot(uuid,timestamptz)', 'g.kind <> ''stash''', 3,
        'g.kind <> ''opening''', 'g.kind <> ''opening'' and g.kind <> ''stash''')
      ) x(signature, done, times, anchor, replacement) loop
      fn := to_regprocedure(patch.signature);
      if fn is null then raise exception '% missing', patch.signature; end if;
      def := pg_get_functiondef(fn);
      if strpos(def, patch.done) > 0 then continue; end if;
      if (length(def) - length(replace(def, patch.anchor, ''))) / length(patch.anchor) <> patch.times then
        raise exception '% changed: % of its anchor expected', patch.signature, patch.times; end if;
      execute replace(def, patch.anchor, patch.replacement);
    end loop;
  end loop;
end;
$patches$;
