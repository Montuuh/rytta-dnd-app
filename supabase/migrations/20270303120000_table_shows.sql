-- RYT-266, part 1 of 4: the DM shows a picture or a text on the Players' phones (owner's decisions M1 to M10,
-- 23 December 2026; ADR 081). Files, notice and account data are in 20270303130000, 20270303140000 and 20270303150000.
--
-- What.
--   - private.table_shows: what was shown, as it was then: kind, words, the copied file, for whom. label is the DM's
--     own name for it and never leaves for a Player. private.table_show_people: who has it, when they opened and
--     closed it, and when it was over for them.
--   - One thing at a time for each person, not for the campaign: a partial unique index refuses a second open
--     row. A show for some takes the place of what those people had; one for everybody, of everything.
--   - One for everybody also reaches who joins or comes back later; their row is written when they open it, or
--     when something else takes its place for them.
--   - It is live until the DM stops or removes it, another one for everybody comes, the live session or the game
--     ends, or 4 hours pass (computed on reading: nothing runs to end one).
--   - public.show_signals: one row per person and campaign with a revision, for realtime. It says "something of
--     yours changed". Its key is random: Realtime sends that of a deleted row without looking at RLS.
--   - Eight RPCs, below; their shapes are in src/shared/api/show-functions.ts.
--   - fire_tabletop_event gains with_card (default true): the new web sends false and shows the card by itself. A
--     show for everybody clears a card that an older web left on the table.
--   - finish_game, which leaves the live session open, also ends what is shown.
--
-- Whoever was not chosen cannot tell. No row, signal, revision or answer of theirs changes, and mark_show refuses
-- a show that is not theirs as one that does not exist. "others" counts everybody it was shown to, also who has
-- another one now: otherwise it would tell that another came. tabletop_live changes only with a show for everybody
-- and only if a card was there.
--
-- Actor matrix.
--   anon: no execution. No role has any privilege on the two private tables.
--   show_to_table, stop_showing, remove_shown, get_dm_shows: the DM, admin access included. Everybody else,
--     'Forbidden' (42501), also for a campaign that does not exist.
--   get_my_shows: anybody signed in, about themselves; empty for who is not an active Player or is absent.
--   mark_show: whoever it reaches; 'Forbidden' for the rest.
--   get_table_show: a member. The DM and the Players who have come get the live one for everybody, also who has
--     another one now; the rest null. One for some is never there: that screen is on the table.
--   list_shown: the DM, everything; a Player with the chronicle on, their own that are kept; else 'Forbidden'.
--   show_signals: own rows only. OAuth token: 'Forbidden' everywhere, and no signal.
--
-- Locks. The writes of the DM check who calls, lock the campaign and check again; then shows, people, the live
-- row of the map, signals by account id. mark_show: the show (shared), its own row, signals. The moment of a show
-- is taken behind the lock, so of two sent at once the later one wins.
--
-- Requests. private.campaign_requests keeps a digest of what was sent and the id of the show: no text.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists. The three tables join
-- pre_admin.etl_schema_only: letters are personal, and PRE has no copy of the files.
--
-- Clients already open keep working: fire_tabletop_event with four named arguments does what it did.
-- Recovery, in public and pre. To stop using it: revoke execute on show_to_table from authenticated. To undo, after
-- the recoveries of the three later files: drop the fire_tabletop_event of five arguments before the one of four
-- comes back from 20261111120000_tabletop.sql, or every named call is ambiguous; finish_game from
-- 20270301120000_absent_come_back.sql; drop the triggers live_session_ends_shows and table_show_member_changed,
-- the eight RPCs, the private functions of this file, the three tables and their rows of quota_limits and
-- etl_schema_only.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
insert into private.quota_limits (quota, max_count) values ('shows_per_campaign', 1000),
    ('shown_mb_per_campaign', 512), ('shows_per_minute', 20)
  on conflict (quota) do nothing;

create table if not exists private.table_shows (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  kind text not null check (kind in ('picture', 'letter', 'note', 'poster', 'card')),
  content jsonb not null check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 20000),
  -- The DM's own name for it.
  label text not null default '' check (char_length(label) <= 120),
  full_path text check (char_length(full_path) <= 300),
  thumb_path text check (char_length(thumb_path) <= 300),
  width integer check (width between 1 and 20000),
  height integer check (height between 1 and 20000),
  for_all boolean not null,
  keep boolean not null,
  shown_by uuid references auth.users(id) on delete set null,
  session_id uuid,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (campaign_id, id),
  foreign key (campaign_id, session_id) references public.chronicle_sessions (campaign_id, id)
    on delete set null (session_id),
  check ((full_path is null) = (width is null) and (full_path is null) = (height is null)),
  check (thumb_path is null or full_path is not null),
  check (kind <> 'picture' or full_path is not null)
);
create index if not exists table_shows_recent on private.table_shows (campaign_id, created_at desc);
create index if not exists table_shows_session on private.table_shows (campaign_id, session_id);
create index if not exists table_shows_shown_by on private.table_shows (shown_by);
create index if not exists table_shows_full on private.table_shows (full_path) where full_path is not null;
create index if not exists table_shows_thumb on private.table_shows (thumb_path) where thumb_path is not null;
create table if not exists private.table_show_people (
  show_id uuid not null,
  campaign_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  opened_at timestamptz,
  closed_at timestamptz,
  -- Replaced by another one, or the show ended.
  over_at timestamptz,
  primary key (show_id, user_id),
  foreign key (campaign_id, show_id) references private.table_shows (campaign_id, id) on delete cascade,
  foreign key (campaign_id, user_id) references public.campaign_members (campaign_id, user_id) on delete cascade
);
create unique index if not exists table_show_one_each on private.table_show_people (campaign_id, user_id)
  where over_at is null;
create index if not exists table_show_people_show on private.table_show_people (campaign_id, show_id);
create index if not exists table_show_people_member on private.table_show_people (campaign_id, user_id);
create index if not exists table_show_people_user on private.table_show_people (user_id);
create table if not exists public.show_signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  revision bigint not null default 1,
  updated_at timestamptz not null default now(),
  unique (user_id, campaign_id)
);
create index if not exists show_signals_campaign on public.show_signals (campaign_id);
alter table private.table_shows enable row level security;
alter table private.table_show_people enable row level security;
alter table public.show_signals enable row level security;
revoke all on private.table_shows, private.table_show_people, public.show_signals from public, anon, authenticated;
grant select on public.show_signals to authenticated;
drop policy if exists show_signals_read on public.show_signals;
create policy show_signals_read on public.show_signals for select to authenticated
  using (user_id = (select auth.uid()));
comment on table private.table_shows is
  'RYT-266: what the DM showed, as it was then. label never leaves for a Player. RPC access only.';
comment on table private.table_show_people is
  'RYT-266: who has what was shown. The partial unique index keeps one open thing for each person.';
comment on table public.show_signals is
  'RYT-266 realtime signal: something shown to this person, or by this DM, changed.';

-- Helpers ------------------------------------------------------------------------------------------

/** The DM of the campaign in Rytta itself, or 'Forbidden'. A write also takes the campaign's lock and asks again. */
create or replace function private.show_gate(target_campaign uuid, writing boolean) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or target_campaign is null or mcp.oauth_client() is not null
      or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if writing then
    perform 1 from public.campaigns c where c.id = target_campaign for update;
    if not private.is_campaign_dm(target_campaign) then
      raise exception 'Forbidden' using errcode = '42501'; end if;
  end if;
end;
$fn$;

create or replace function private.show_live(s private.table_shows, at timestamptz) returns boolean
language sql stable set search_path = '' as $fn$
  select s.ended_at is null and s.created_at > at - interval '4 hours';
$fn$;

/** An active Player who has come: one without a character counts as present. */
create or replace function private.show_can_see(target_campaign uuid, person uuid) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from public.campaign_members m
      left join public.characters c on c.campaign_id = m.campaign_id
        and c.id = private.next_session_character(m.campaign_id, m.user_id)
    where m.campaign_id = target_campaign and m.user_id = person and m.active and m.role = 'player'
      and not coalesce(c.absent, false));
$fn$;

/** Whether somebody has it in front of them now. */
create or replace function private.show_reaches(s private.table_shows, person uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if s.id is null or not private.show_live(s, now()) or not private.show_can_see(s.campaign_id, person) then
    return false; end if;
  return coalesce((select p.over_at is null from private.table_show_people p
    where p.show_id = s.id and p.user_id = person), s.for_all);
end;
$fn$;

/** Who has a live one, opened or not. Somebody chosen who was marked absent later stays: it waits for them. */
create or replace function private.show_holders(s private.table_shows)
  returns table (user_id uuid, opened_at timestamptz)
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return query select m.user_id, p.opened_at from public.campaign_members m
      left join private.table_show_people p on p.show_id = s.id and p.user_id = m.user_id
    where m.campaign_id = s.campaign_id and m.active and m.role = 'player'
      and case when p.show_id is null then s.for_all and private.show_can_see(s.campaign_id, m.user_id)
        else p.over_at is null end
    order by m.joined_at, m.user_id;
end;
$fn$;

/** Raises the signal of one person, unless the campaign is being deleted. */
create or replace function private.show_signal(person uuid, target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  insert into public.show_signals as g (user_id, campaign_id)
    select person, target_campaign where person is not null
      and exists (select 1 from public.campaigns c where c.id = target_campaign)
    on conflict (user_id, campaign_id) do update set revision = g.revision + 1, updated_at = now();
end;
$fn$;

/** Tells some people and every DM by id, also the one who acts: another device of theirs may be the screen. */
create or replace function private.show_tell(target_campaign uuid, people uuid[]) returns void
language plpgsql security definer set search_path = '' as $fn$
declare person uuid;
begin
  for person in select x.id from (
      select unnest(people) id
      union select m.user_id from public.campaign_members m
        where m.campaign_id = target_campaign and m.active and m.role = 'dm'
      union select auth.uid() where private.is_campaign_dm(target_campaign)) x
    where x.id is not null order by x.id loop
    perform private.show_signal(person, target_campaign);
  end loop;
end;
$fn$;

/** Holds what has not ended, before touching who has it: mark_show takes them in that order. */
create or replace function private.show_lock(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  perform 1 from private.table_shows x where x.campaign_id = target_campaign and x.ended_at is null
    order by x.id for update;
end;
$fn$;

/** Ends those for some that nobody has any more. */
create or replace function private.show_tidy(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  update private.table_shows s set ended_at = least(clock_timestamp(), s.created_at + interval '4 hours')
    where s.campaign_id = target_campaign and s.ended_at is null and not s.for_all
      and not exists (select 1 from private.table_show_people p where p.show_id = s.id and p.over_at is null);
end;
$fn$;

/** Ends one, or everything with null, and answers who had it. The caller tells them. */
create or replace function private.show_end(target_campaign uuid, target_show uuid) returns uuid[]
language plpgsql security definer set search_path = '' as $fn$
declare s private.table_shows; had uuid[] := '{}'::uuid[];
begin
  for s in select * from private.table_shows x where x.campaign_id = target_campaign and x.ended_at is null
      and (target_show is null or x.id = target_show) order by x.id for update loop
    if private.show_live(s, now()) then
      had := had || array(select h.user_id from private.show_holders(s) h); end if;
    update private.table_shows x set ended_at = least(clock_timestamp(), x.created_at + interval '4 hours')
      where x.id = s.id;
    update private.table_show_people p set over_at = clock_timestamp() where p.show_id = s.id and p.over_at is null;
  end loop;
  if target_show is null then
    -- Also a row that an opening left on one that had ended.
    update private.table_show_people p set over_at = clock_timestamp()
      where p.campaign_id = target_campaign and p.over_at is null; end if;
  return had;
end;
$fn$;

/** Who shows it, by username. An administrator who is not a member reads as the DM, unnamed. */
create or replace function private.show_by(s private.table_shows) returns text
language sql stable security definer set search_path = '' as $fn$
  select private.join_public_name(m.user_id) from public.campaign_members m
    where m.campaign_id = s.campaign_id and m.user_id = s.shown_by;
$fn$;

/** What everybody who may read it reads. */
create or replace function private.show_base(s private.table_shows) returns jsonb
language sql stable set search_path = '' as $fn$
  select jsonb_build_object('id', s.id, 'kind', s.kind, 'content', s.content, 'shown_at', s.created_at,
    'picture', case when s.full_path is not null then jsonb_build_object('full_path', s.full_path,
      'thumb_path', s.thumb_path, 'width', s.width, 'height', s.height) end);
$fn$;

/** Who else it was shown to, when it was for some: up to three names and how many more. Whether they still have it
    does not count: a number that moved would tell that they were shown something else. */
create or replace function private.show_others(s private.table_shows, viewer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare names text[]; total integer;
begin
  if s.for_all then return '{"others": [], "more": 0}'::jsonb; end if;
  select count(*), array_agg(x.name order by x.name) filter (where x.name is not null) into total, names
    from (select private.next_session_name(p.campaign_id, p.user_id) as name
      from private.table_show_people p where p.show_id = s.id and p.user_id is distinct from viewer) x;
  names := coalesce(names[1:3], '{}'::text[]);
  return jsonb_build_object('others', to_jsonb(names), 'more', total - cardinality(names));
end;
$fn$;

/** One as a Player reads it: no label, no account, nor whether others have opened it. */
create or replace function private.show_json(s private.table_shows, viewer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return private.show_base(s) || private.show_others(s, viewer) || jsonb_build_object(
    'campaign_id', s.campaign_id, 'campaign', (select c.name from public.campaigns c where c.id = s.campaign_id),
    'by', private.show_by(s), 'for_all', s.for_all, 'until', s.created_at + interval '4 hours')
    || coalesce((select jsonb_build_object('opened', p.opened_at is not null, 'closed', p.closed_at is not null)
      from private.table_show_people p where p.show_id = s.id and p.user_id = viewer),
      '{"opened": false, "closed": false}'::jsonb);
end;
$fn$;

/** Reads what the DM sends: something new, checked whole, or a former one with its words and its file. */
create or replace function private.show_snapshot(target_campaign uuid, what jsonb) returns private.table_shows
language plpgsql stable security definer set search_path = '' as $fn$
declare s private.table_shows; words jsonb; limits jsonb; needed text; field text; size text; found text; place text;
  id_shape constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
  if jsonb_typeof(what) is distinct from 'object' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if what ? 'again' then
    if what - 'again' <> '{}'::jsonb or coalesce(what ->> 'again' !~ ('^' || id_shape || '$'), true) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    select * into s from private.table_shows x
      where x.campaign_id = target_campaign and x.id = (what ->> 'again')::uuid;
    if s.id is null then raise exception 'Unavailable' using errcode = 'P0002'; end if;
    return s;
  end if;

  words := what -> 'content';
  s.kind := what ->> 'kind';
  limits := case s.kind
    when 'picture' then '{"title": 280, "alt": 500}'
    when 'letter' then '{"greeting": 120, "body": 4000, "signature": 60}'
    when 'note' then '{"body": 1200}'
    when 'poster' then
      '{"title": 40, "who": 60, "body": 600, "reward": 40, "reward_for": 80, "signature": 60}'
    when 'card' then '{"title": 80, "body": 4000}' end::jsonb;
  needed := case when s.kind in ('letter', 'note') then 'body' when s.kind in ('poster', 'card') then 'title' end;
  if limits is null or jsonb_typeof(words) is distinct from 'object'
      or what - array['kind', 'content', 'label', 'full_path', 'thumb_path', 'width', 'height'] <> '{}'::jsonb
      or exists (select 1 from jsonb_object_keys(words) k where not limits ? k) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  s.content := '{}'::jsonb;
  for field, size in select * from jsonb_each_text(limits) loop
    found := private.content_text(words, field, size::integer);
    if field = needed and found !~ '[^[:space:]]' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    s.content := s.content || jsonb_build_object(field, found);
  end loop;
  s.label := private.content_text(what, 'label', 120);
  -- Before the constraint, whose error would print the words in the log.
  if octet_length(s.content::text) > 20000 then
    raise exception 'Invalid request' using errcode = '22023'; end if;

  s.full_path := what ->> 'full_path';
  s.thumb_path := what ->> 'thumb_path';
  if s.full_path is null then
    if s.kind = 'picture' or s.thumb_path is not null or what ->> 'width' is not null
        or what ->> 'height' is not null then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    return s;
  end if;
  if s.kind in ('letter', 'note')
      or s.full_path !~ ('^(public|pre)/' || id_shape || '/' || id_shape || '/full[.](webp|jpg|png)$')
      or jsonb_typeof(what -> 'width') is distinct from 'number' or what ->> 'width' !~ '^[1-9][0-9]{0,4}$'
      or jsonb_typeof(what -> 'height') is distinct from 'number' or what ->> 'height' !~ '^[1-9][0-9]{0,4}$' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  s.width := (what ->> 'width')::integer;
  s.height := (what ->> 'height')::integer;
  place := regexp_replace(s.full_path, '/full[.][a-z]+$', '');
  if s.width > 20000 or s.height > 20000
      or (s.thumb_path is not null and s.thumb_path !~ ('^' || place || '/thumb[.](webp|jpg|png)$')) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  -- Of this campaign and environment, in place, and brought by the caller a moment ago.
  if place not like private.chronicle_env() || '/' || target_campaign || '/%'
      or exists (select 1 from unnest(array[s.full_path, s.thumb_path]) f(name) where f.name is not null
        and not exists (select 1 from media.objects m where m.bucket_id = 'shown-pictures' and m.name = f.name
          and m.stored_at is not null and m.owner = auth.uid() and m.created_at > now() - interval '20 hours')) then
    raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return s;
end;
$fn$;

-- What ends by itself ------------------------------------------------------------------------------

/** The live session closes: what is shown goes with it. It never fails the close. The name sorts before
    next_session_follows_live, which brings the absent back: they must not hear of it. */
create or replace function private.live_session_ends_shows() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare failed text;
begin
  if old.closed_at is null and new.closed_at is not null then
    begin
      perform private.show_tell(new.campaign_id, private.show_end(new.campaign_id, null));
    exception when others then
      get stacked diagnostics failed = returned_sqlstate;
      raise warning 'what was shown did not end with the session: %', failed;
    end;
  end if;
  return null;
end;
$fn$;
drop trigger if exists live_session_ends_shows on public.chronicle_sessions;
create trigger live_session_ends_shows after update of closed_at on public.chronicle_sessions
  for each row execute function private.live_session_ends_shows();

/** Whoever stops being an active Player has nothing in front of them. It never fails the change: the functions
    above leave them out anyway. */
create or replace function private.table_show_member_changed() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare failed text;
begin
  if not (new.active and new.role = 'player') then
    begin
      perform private.show_lock(new.campaign_id);
      update private.table_show_people p set over_at = clock_timestamp()
        where p.campaign_id = new.campaign_id and p.user_id = new.user_id and p.over_at is null;
      if found then
        perform private.show_tidy(new.campaign_id);
        perform private.show_tell(new.campaign_id, array[new.user_id]);
      end if;
    exception when others then
      get stacked diagnostics failed = returned_sqlstate;
      raise warning 'what was shown to a member did not end: %', failed;
    end;
  end if;
  return null;
end;
$fn$;
drop trigger if exists table_show_member_changed on public.campaign_members;
create trigger table_show_member_changed after update of active, role on public.campaign_members
  for each row execute function private.table_show_member_changed();

-- For the DM ---------------------------------------------------------------------------------------

/** What is live, newest first, and the faces to choose from. */
create or replace function public.get_dm_shows(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  perform private.show_gate(target_campaign, false);
  return jsonb_build_object('now', now(),
    'live', coalesce((select jsonb_agg(private.show_base(s) || jsonb_build_object('label', s.label,
        'for_all', s.for_all, 'keep', s.keep, 'people', h.people) order by s.created_at desc)
      from private.table_shows s cross join lateral (select coalesce(jsonb_agg(jsonb_build_object(
          'user_id', x.user_id, 'state', case when x.opened_at is null then 'waiting' else 'open' end)),
          '[]'::jsonb) people from private.show_holders(s) x) h
      where s.campaign_id = target_campaign and s.created_at > now() - interval '4 hours'
        and private.show_live(s, now()) and (s.for_all or h.people <> '[]'::jsonb)), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id,
        'name', private.join_public_name(m.user_id), 'absent', coalesce(c.absent, false),
        'character', case when c.id is not null then jsonb_build_object('id', c.id, 'name', c.name,
          'class_key', k.build ->> 'classKey') end) order by m.joined_at, m.user_id)
      from public.campaign_members m
        left join public.characters c on c.campaign_id = m.campaign_id
          and c.id = private.next_session_character(m.campaign_id, m.user_id)
        left join public.character_sheets k on k.campaign_id = c.campaign_id and k.character_id = c.id
      where m.campaign_id = target_campaign and m.active and m.role = 'player'), '[]'::jsonb));
end;
$fn$;

/** Shows something to everybody (people null) or to some. "what" is {kind, content, label, full_path, thumb_path,
    width, height} or {again: <id>}. A repeated request changes nothing and answers what is live now. */
create or replace function public.show_to_table(target_campaign uuid, what jsonb, people uuid[], keep boolean,
  request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); everybody boolean := people is null; s private.table_shows; made uuid;
  moment timestamptz; chosen uuid[]; had uuid[]; payload jsonb;
begin
  perform private.show_gate(target_campaign, true);
  payload := jsonb_build_array('show_to_table', target_campaign, private.content_digest(jsonb_build_array(what,
    everybody, (select jsonb_agg(distinct x order by x) from unnest(people) x), show_to_table.keep)));
  if private.next_session_replay(show_to_table.request_id, payload) is not null then
    return public.get_dm_shows(target_campaign); end if;

  if show_to_table.keep is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  s := private.show_snapshot(target_campaign, what);
  select coalesce(array_agg(m.user_id order by m.user_id), '{}'::uuid[]) into chosen
    from public.campaign_members m where m.campaign_id = target_campaign and m.active and m.role = 'player'
      and (everybody or m.user_id = any(people)) and private.show_can_see(target_campaign, m.user_id);
  if not everybody and (cardinality(people) = 0
      or exists (select 1 from unnest(people) x where x is null or x <> all(chosen))) then
    raise exception 'People changed' using errcode = 'P0001'; end if;
  if (select count(*) from private.table_shows x where x.campaign_id = target_campaign
      and x.created_at > now() - interval '1 minute') >= private.quota_limit('shows_per_minute') then
    raise exception 'Too many requests' using errcode = 'P0001'; end if;
  if (select count(*) from private.table_shows x where x.campaign_id = target_campaign)
      >= private.quota_limit('shows_per_campaign') then
    raise exception 'Quota exceeded' using errcode = 'P0001'; end if;

  -- After the last one: the order of the shows is the order they were made in.
  select greatest(clock_timestamp(), max(x.created_at) + interval '1 microsecond') into moment
    from private.table_shows x where x.campaign_id = target_campaign;
  if everybody then
    had := private.show_end(target_campaign, null);
    -- A card that an older web left on the table: never two things on the same screen.
    update public.tabletop_live l set card_id = null, revision = l.revision + 1, updated_at = now()
      where l.campaign_id = target_campaign and l.card_id is not null;
  else
    perform private.show_lock(target_campaign);
    update private.table_show_people p set over_at = moment
      where p.campaign_id = target_campaign and p.user_id = any(chosen) and p.over_at is null;
    -- Whoever had one for everybody without a row yet no longer has it.
    insert into private.table_show_people as t (show_id, campaign_id, user_id, over_at)
      select x.id, target_campaign, c.id, moment from private.table_shows x cross join unnest(chosen) c(id)
       where x.campaign_id = target_campaign and x.for_all and private.show_live(x, now())
      on conflict (show_id, user_id) do update set over_at = coalesce(t.over_at, excluded.over_at);
    perform private.show_tidy(target_campaign);
  end if;
  insert into private.table_shows (campaign_id, kind, content, label, full_path, thumb_path, width, height,
      for_all, keep, shown_by, session_id, created_at)
    values (target_campaign, s.kind, s.content, s.label, s.full_path, s.thumb_path, s.width, s.height,
      everybody, show_to_table.keep, viewer, (select l.id from public.chronicle_sessions l
        where l.campaign_id = target_campaign and l.closed_at is null), moment)
    returning id into made;
  insert into private.table_show_people (show_id, campaign_id, user_id)
    select made, target_campaign, c.id from unnest(chosen) c(id);
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (show_to_table.request_id, target_campaign, viewer, payload, jsonb_build_object('id', made));
  perform private.show_tell(target_campaign, chosen || had);
  return public.get_dm_shows(target_campaign);
end;
$fn$;

/** Ends one, or everything with null. One already ended, or that is not there, is no error. */
create or replace function public.stop_showing(target_campaign uuid, target_show uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
declare live boolean;
begin
  perform private.show_gate(target_campaign, true);
  live := exists (select 1 from private.table_shows x where x.campaign_id = target_campaign
    and x.ended_at is null and (target_show is null or x.id = target_show));
  if live then
    perform private.show_tell(target_campaign, private.show_end(target_campaign, target_show)); end if;
end;
$fn$;

/** Takes it away from everybody, also from who kept it. Its file goes with the hourly purge. */
create or replace function public.remove_shown(target_campaign uuid, target_show uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
declare s private.table_shows; had uuid[];
begin
  perform private.show_gate(target_campaign, true);
  select * into s from private.table_shows x where x.campaign_id = target_campaign and x.id = target_show for update;
  if s.id is null then return; end if;
  had := private.show_end(target_campaign, target_show);
  if s.keep then
    had := had || array(select p.user_id from private.table_show_people p where p.show_id = s.id); end if;
  delete from private.table_shows x where x.id = s.id;
  perform private.show_tell(target_campaign, had);
end;
$fn$;

-- For a Player -------------------------------------------------------------------------------------

/** What is live for the caller in every campaign where they are a Player, newest first. */
create or replace function public.get_my_shows() returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid();
begin
  if viewer is null or mcp.oauth_client() is not null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('now', now(), 'shows', coalesce((
    select jsonb_agg(private.show_json(s, viewer) order by s.created_at desc, s.id)
      from public.campaign_members m join private.table_shows s on s.campaign_id = m.campaign_id
     where m.user_id = viewer and m.active and m.role = 'player' and s.ended_at is null
       and s.created_at > now() - interval '4 hours' and private.show_reaches(s, viewer)), '[]'::jsonb));
end;
$fn$;

/** The caller has it on screen, or has closed it. Only the first of each counts. */
create or replace function public.mark_show(target_show uuid, closed boolean) returns void
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); s private.table_shows;
begin
  if viewer is null or mcp.oauth_client() is not null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  -- Held until the end: whoever ends it waits, and sees the row this may write.
  select * into s from private.table_shows x where x.id = target_show for share;
  if s.id is null or not private.show_reaches(s, viewer) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if mark_show.closed is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  begin
    -- Somebody who came later has no row yet.
    insert into private.table_show_people (show_id, campaign_id, user_id)
      values (s.id, s.campaign_id, viewer) on conflict do nothing;
  exception when foreign_key_violation then
    -- Removed this very moment.
    raise exception 'Forbidden' using errcode = '42501';
  end;
  update private.table_show_people p set opened_at = coalesce(p.opened_at, now()),
      closed_at = case when mark_show.closed then coalesce(p.closed_at, now()) else p.closed_at end
    where p.show_id = s.id and p.user_id = viewer and p.over_at is null
      and (p.opened_at is null or (mark_show.closed and p.closed_at is null));
  if found then perform private.show_tell(s.campaign_id, '{}'::uuid[]); end if;
end;
$fn$;

/** What the table screen draws: the live one for everybody, or null. */
create or replace function public.get_table_show(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); dm boolean;
begin
  if viewer is null or target_campaign is null or mcp.oauth_client() is not null
      or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  dm := private.is_campaign_dm(target_campaign);
  return (select private.show_base(s) || jsonb_build_object('until', s.created_at + interval '4 hours')
    from private.table_shows s
    where s.campaign_id = target_campaign and s.for_all and private.show_live(s, now())
      -- Also for who has something of their own: a screen gone blank would tell the table.
      and (dm or private.show_can_see(target_campaign, viewer))
    order by s.created_at desc limit 1);
end;
$fn$;

/** A page of what was shown, newest first: everything for the DM, with whom; for a Player, their own that is kept.
    The episode is the chapter that the session became. */
create or replace function public.list_shown(target_campaign uuid, before_at timestamptz, max_rows integer)
  returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); dm boolean; items jsonb; oldest timestamptz; rest boolean;
  size integer := least(greatest(coalesce(max_rows, 60), 1), 100);
begin
  if viewer is null or target_campaign is null or mcp.oauth_client() is not null
      or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  dm := private.is_campaign_dm(target_campaign);
  if not dm and not private.can_use_chronicles(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  with page as (
    select s as show, s.created_at at, row_number() over (order by s.created_at desc) place
      from private.table_shows s
     where s.campaign_id = target_campaign and (before_at is null or s.created_at < before_at)
       and (dm or (s.keep and exists (select 1 from private.table_show_people p
         where p.show_id = s.id and p.user_id = viewer)))
     order by s.created_at desc limit size + 1)
  select coalesce(jsonb_agg(private.show_base(x.show) || jsonb_build_object('by', private.show_by(x.show),
        'for_all', (x.show).for_all, 'keep', (x.show).keep, 'episode', (
          select jsonb_build_object('number', h.episode, 'title', h.title)
            from public.chronicle_sessions l join public.chronicle_chapters h
              on h.campaign_id = l.campaign_id and h.id = l.chapter_id
           where l.campaign_id = target_campaign and l.id = (x.show).session_id and h.episode is not null))
      || case when dm then jsonb_build_object('others', '[]'::jsonb, 'more', 0, 'label', (x.show).label,
          'people', coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id,
              'name', private.next_session_name(p.campaign_id, p.user_id)) order by m.joined_at, m.user_id)
            from private.table_show_people p join public.campaign_members m
              on m.campaign_id = p.campaign_id and m.user_id = p.user_id
            where p.show_id = (x.show).id), '[]'::jsonb))
        else private.show_others(x.show, viewer) end order by x.at desc) filter (where x.place <= size), '[]'::jsonb),
      min(x.at) filter (where x.place <= size), count(*) > size
    into items, oldest, rest from page x;
  return jsonb_build_object('items', items, 'next_before', case when rest then oldest end);
end;
$fn$;

revoke all on function private.show_gate(uuid, boolean), private.show_live(private.table_shows, timestamptz),
  private.show_can_see(uuid, uuid), private.show_reaches(private.table_shows, uuid),
  private.show_holders(private.table_shows), private.show_signal(uuid, uuid), private.show_tell(uuid, uuid[]),
  private.show_lock(uuid), private.show_tidy(uuid), private.show_end(uuid, uuid), private.show_by(private.table_shows),
  private.show_base(private.table_shows), private.show_others(private.table_shows, uuid),
  private.show_json(private.table_shows, uuid), private.show_snapshot(uuid, jsonb),
  private.live_session_ends_shows(), private.table_show_member_changed()
  from public, anon, authenticated;
revoke all on function public.get_dm_shows(uuid), public.show_to_table(uuid, jsonb, uuid[], boolean, uuid),
  public.stop_showing(uuid, uuid), public.remove_shown(uuid, uuid), public.get_my_shows(),
  public.mark_show(uuid, boolean), public.get_table_show(uuid), public.list_shown(uuid, timestamptz, integer)
  from public, anon;
grant execute on function public.get_dm_shows(uuid), public.show_to_table(uuid, jsonb, uuid[], boolean, uuid),
  public.stop_showing(uuid, uuid), public.remove_shown(uuid, uuid), public.get_my_shows(),
  public.mark_show(uuid, boolean), public.get_table_show(uuid), public.list_shown(uuid, timestamptz, integer)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_admin.etl_schema_only') is null
        or to_regclass('pre_private.quota_limits') is null
        or to_regclass('pre.chronicle_sessions') is null
        or to_regclass('pre.chronicle_chapters') is null
        or to_regclass('pre.tabletop_live') is null
        or to_regprocedure('pre_private.next_session_character(uuid,uuid)') is null
        or to_regprocedure('pre_private.next_session_name(uuid,uuid)') is null
        or to_regprocedure('pre_private.next_session_replay(uuid,jsonb)') is null
        or to_regprocedure('pre_private.join_public_name(uuid)') is null
        or to_regprocedure('pre_private.can_use_chronicles(uuid)') is null
        or to_regprocedure('pre_private.chronicle_env()') is null
        or to_regprocedure('pre_private.content_text(jsonb,text,integer)') is null
        or to_regprocedure('pre_private.content_digest(jsonb)') is null then
      raise exception 'Incomplete PRE prerequisites for what the DM shows';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Changed from their current text: a patch already there is skipped, and a changed text raises.
do $patches$
declare env text; helper text; fn regprocedure; def text; anchor text; step text[];
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;

    fn := to_regprocedure(env || '.finish_game(uuid)');
    if fn is null then raise exception '%.finish_game missing', env; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.show_end(') = 0 then
      anchor := 'perform ' || helper || '.game_finished(target_campaign);';
      if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
        raise exception '%.finish_game changed: one anchor expected', env; end if;
      -- Before the absent come back: they must not hear of it.
      execute replace(def, anchor, 'perform ' || helper || '.show_tell(target_campaign, ' || helper
        || '.show_end(target_campaign, null));' || chr(10) || '  ' || anchor);
    end if;

    fn := to_regprocedure(env || '.fire_tabletop_event(uuid,uuid,boolean,uuid)');
    if fn is null then
      if to_regprocedure(env || '.fire_tabletop_event(uuid,uuid,boolean,uuid,boolean)') is null then
        raise exception '%.fire_tabletop_event missing', env; end if;
      continue;
    end if;
    def := pg_get_functiondef(fn);
    foreach step slice 1 in array array[
        array['reset boolean, request_id uuid)', 'reset boolean, request_id uuid, with_card boolean DEFAULT true)'],
        array['actions := coalesce(i.secret->''actions'', ''{}''::jsonb);',
          'actions := coalesce(i.secret->''actions'', ''{}''::jsonb);' || chr(10)
          || '  -- RYT-266: the web that asks shows the card to everybody by itself.' || chr(10)
          || '  if not coalesce(with_card, true) then actions := actions - ''card_id''; end if;']] loop
      if (length(def) - length(replace(def, step[1], ''))) / length(step[1]) <> 1 then
        raise exception '%.fire_tabletop_event changed: one anchor expected', env; end if;
      def := replace(def, step[1], step[2]);
    end loop;
    -- Both at once would make the call with four names ambiguous.
    execute format('drop function %s', fn);
    execute def;
    execute format('revoke all on function %I.fire_tabletop_event(uuid, uuid, boolean, uuid, boolean) '
      'from public, anon', env);
    execute format('grant execute on function %I.fire_tabletop_event(uuid, uuid, boolean, uuid, boolean) '
      'to authenticated', env);
  end loop;
end;
$patches$;

do $owner_only$
declare tbl text;
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then return; end if;
  foreach tbl in array array['private.table_shows', 'private.table_show_people', 'pre_private.table_shows',
      'pre_private.table_show_people'] loop
    if to_regclass(tbl) is not null then execute format('revoke all on %s from service_role', tbl); end if;
  end loop;
end;
$owner_only$;

do $etl$
begin
  if to_regclass('pre_admin.etl_schema_only') is null then return; end if;
  insert into pre_admin.etl_schema_only (source_schema, source_table, reason) values
    ('private', 'table_shows', 'RYT-266: letters are personal, and PRE has no copy of the files'),
    ('private', 'table_show_people', 'RYT-266: who was shown what is not copied'),
    ('public', 'show_signals', 'RYT-266: signals of the shows that are not copied')
    on conflict (source_schema, source_table) do nothing;
end;
$etl$;

-- Realtime follows the signal, and an OAuth token never reads it (both environments).
do $realtime$
declare env text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(format('%I.show_signals', env)) is null then continue; end if;
    if not exists (select 1 from pg_policies where schemaname = env
        and tablename = 'show_signals' and policyname = 'mcp_first_party') then
      execute format('create policy mcp_first_party on %I.show_signals as restrictive '
        'for select to authenticated using ((select mcp.first_party()))', env);
    end if;
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
        and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
          and schemaname = env and tablename = 'show_signals') then
      execute format('alter publication supabase_realtime add table %I.show_signals', env);
    end if;
  end loop;
end;
$realtime$;
