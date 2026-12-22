-- RYT-263: the campaign's next session. The DM sets one date; each Player says whether they come.
--
-- What.
--   - private.next_sessions: at most one row per campaign: instant and zone, place, note, revision (any
--     change made by a DM), day_revision and day_set_at (only a change of calendar day), the day before
--     the last move, and when it started and ended. There is no state column: a date is set while its
--     row has not started and private.next_session_over(row, now()) is false. A row that is over stays,
--     so that the DM's next form starts from its hour and place, and goes after 90 days.
--   - private.next_session_answers: one row per person. Its foreign key holds (session, campaign,
--     day_revision), so day_revision cannot rise while an answer points at it, and an answer for a
--     former day has nothing to point at. No function can count an answer given for another day.
--   - public.get_next_session, set_next_session, remove_next_session and answer_next_session. The
--     three writes answer the same state as the read; set_next_session adds "change": new, moved,
--     edited or same.
--   - Triggers: next_session_follows_live on public.chronicle_sessions starts and ends the date with
--     the game, whichever function opens it; next_session_member_left on public.campaign_members
--     erases the answers of whoever stops being an active Player.
--   - private.quota_limits gains next_session_answers_per_minute (20), per Player and campaign:
--     'Too many requests'.
--
-- Actor matrix.
--   anon: no execution. No role has any privilege on the two tables.
--   outsider, removed member, DM of another campaign, super admin without access: 'Forbidden' (42501),
--     the same answer as for a campaign that does not exist.
--   Player: reads, without the ids of other accounts and without absent, started or the last date;
--     answers, only for themselves.
--   DM, and a super admin inside through admin access: reads, sets, moves and removes; never answers.
--   OAuth token (MCP): reads as its member; the three writes are 'Forbidden'.
--
-- Time. The DM types a day and an hour in a zone of pg_timezone_names (AT TIME ZONE alone accepts
-- 'FOO+3'). An hour the clocks skip becomes the one an hour later; one that happens twice is the
-- second. Days are compared in the zone of the session. A date that never started is over at the
-- midnight that ends its day, or four hours after its hour if that is later; one that started, when
-- the live session closes, or after 24 hours. A date starts on its day when a DM opens the live session,
-- or when anybody's note opens it once the hour has come: a Player's note in the morning closes nothing.
--
-- Locks and races. Every write checks who calls, locks the campaign row and checks again, so an outsider
-- never holds the lock and a role lost while waiting counts. Then the date, then the answers, as the
-- functions that open and close a session and change members do. Two moves run one after the other
-- and the second is 'Stale revision'; an answer that waited for a move is refused the same way. The
-- zone is looked up before the lock, and not at all when it is the stored one: the view is slow.
--
-- Idempotency. Request ids are stored in private.campaign_requests. A repeated request changes nothing
-- and answers the state of today. The same answer sent under a new id keeps its row too: without it, a
-- late retry of that id could undo a later change of mind.
--
-- Privacy. A place is often a home address: it is in private.next_sessions and nowhere else. Request
-- rows keep a digest of the place, the notes and the answer, there is no campaign_events row, no
-- realtime table and no author column, and the texts are checked before any constraint could print
-- them. Removing a date that is over erases its place at once. Players get no "started" and no hour of
-- the start (20270219120000_dm_command_centre.sql); that answers are closed does tell them that the
-- game began. The trigger leaves revision and updated_at alone.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists. Both tables
-- join pre_admin.etl_schema_only, and so does private.campaign_requests, whose rows say who asked for
-- what in production: the PRE refresh creates the three empty.
--
-- Clients already open keep working: nothing existing changes.
--
-- Recovery. Nothing existing is written. To undo: apply the recovery of
-- 20270226130000_next_session_account_data.sql, then drop the four public functions, the two triggers
-- with their functions, the two tables and the private.next_session_* helpers, the quota row and the
-- three rows of pre_admin.etl_schema_only.
--
-- The triggers and foreign keys take short locks on campaign_members, chronicle_sessions and
-- campaigns: give up quickly instead of queueing.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
insert into private.quota_limits (quota, max_count) values ('next_session_answers_per_minute', 20)
  on conflict (quota) do nothing;

create table if not exists private.next_sessions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null unique references public.campaigns(id) on delete cascade,
  starts_at timestamptz not null,
  time_zone text not null check (char_length(time_zone) between 1 and 64),
  place text not null default '' check (char_length(place) <= 80),
  note text not null default '' check (char_length(note) <= 300),
  revision integer not null default 1 check (revision >= 1),
  day_revision integer not null default 1 check (day_revision >= 1),
  day_set_at timestamptz not null default now(),
  moved_from date,
  moved_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((moved_from is null) = (moved_at is null)),
  unique (id, campaign_id, day_revision)
);
alter table private.next_sessions enable row level security;
revoke all on private.next_sessions from public, anon, authenticated;
comment on table private.next_sessions is
  'RYT-263: the next session of a campaign, one row at most. Holds addresses: no client grants, never copied to PRE.';

create table if not exists private.next_session_answers (
  session_id uuid not null,
  campaign_id uuid not null,
  day_revision integer not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  going boolean not null,
  note text not null default '' check (char_length(note) <= 80),
  answered_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, user_id),
  foreign key (session_id, campaign_id, day_revision)
    references private.next_sessions (id, campaign_id, day_revision) on delete cascade,
  foreign key (campaign_id, user_id)
    references public.campaign_members (campaign_id, user_id) on delete cascade
);
create index if not exists next_session_answers_day
  on private.next_session_answers (session_id, campaign_id, day_revision);
create index if not exists next_session_answers_member on private.next_session_answers (campaign_id, user_id);
create index if not exists next_session_answers_user on private.next_session_answers (user_id);
alter table private.next_session_answers enable row level security;
revoke all on private.next_session_answers from public, anon, authenticated;
comment on table private.next_session_answers is
  'RYT-263: who comes to the next session. The key with day_revision makes an answer for a former day impossible. No client grants.';

-- Helpers ------------------------------------------------------------------------------------------

/** The calendar day of a session where it is played. */
create or replace function private.next_session_day(starts_at timestamptz, time_zone text) returns date
language sql stable set search_path = '' as $fn$
  select (starts_at at time zone time_zone)::date;
$fn$;

/** When a date is over if nothing else happens to it. */
create or replace function private.next_session_ends(s private.next_sessions) returns timestamptz
language plpgsql stable set search_path = '' as $fn$
begin
  if s.started_at is not null then return s.started_at + interval '24 hours'; end if;
  return greatest(
    (private.next_session_day(s.starts_at, s.time_zone) + 1)::timestamp at time zone s.time_zone,
    s.starts_at + interval '4 hours');
end;
$fn$;

/** Whether the date no longer counts as the next session at that moment. */
create or replace function private.next_session_over(s private.next_sessions, at timestamptz) returns boolean
language plpgsql stable set search_path = '' as $fn$
begin
  return s.ended_at is not null or at >= private.next_session_ends(s);
end;
$fn$;

/** Who is expected to answer: the active Players of its campaign. */
create or replace function private.next_session_expected(target_session uuid) returns setof uuid
language sql stable security definer set search_path = '' as $fn$
  select m.user_id from private.next_sessions n
    join public.campaign_members m on m.campaign_id = n.campaign_id
   where n.id = target_session and m.active and m.role = 'player';
$fn$;

/** The character that stands for a person: the one in play, else one left absent, never an archived one. */
create or replace function private.next_session_character(target_campaign uuid, target_user uuid) returns uuid
language sql stable security definer set search_path = '' as $fn$
  select c.id from public.characters c
   where c.campaign_id = target_campaign and c.user_id = target_user
     and c.archived_at is null and (c.is_active or c.absent)
   order by c.is_active desc, c.created_at, c.id
   limit 1;
$fn$;

/** What the table calls a person: their character, else their username, else null. Never the email. */
create or replace function private.next_session_name(target_campaign uuid, target_user uuid) returns text
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return coalesce(
    (select c.name from public.characters c
      where c.id = private.next_session_character(target_campaign, target_user)),
    private.join_public_name(target_user));
end;
$fn$;

/** Whether the caller may answer in the campaign: an active Player, never a DM or an admin inside. */
create or replace function private.next_session_player(target_campaign uuid) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from public.campaign_members m where m.campaign_id = target_campaign
    and m.user_id = (select auth.uid()) and m.active and m.role = 'player');
$fn$;

/** The stored result of a request already made, or null. The same id with anything else is refused. */
create or replace function private.next_session_replay(target_request uuid, target_payload jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare prior private.campaign_requests;
begin
  if target_request is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select * into prior from private.campaign_requests r where r.request_id = target_request;
  if prior.request_id is null then return null; end if;
  if prior.actor_id is distinct from auth.uid() or prior.payload <> target_payload then
    raise exception 'Request mismatch' using errcode = '22023'; end if;
  return prior.result;
end;
$fn$;

revoke all on function private.next_session_day(timestamptz, text),
  private.next_session_ends(private.next_sessions),
  private.next_session_over(private.next_sessions, timestamptz),
  private.next_session_expected(uuid), private.next_session_character(uuid, uuid),
  private.next_session_name(uuid, uuid), private.next_session_player(uuid),
  private.next_session_replay(uuid, jsonb)
  from public, anon, authenticated;

-- The date follows the game and the members ----------------------------------------------------------

/** Opening a live session on the day of the date starts it, if a DM opens it or the hour has come.
    Closing one ends the date once its hour has passed; before that nobody has played, so the date
    goes back to not started and its answers count again. */
create or replace function private.next_session_follows_live() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if tg_op = 'INSERT' then
    if new.closed_at is null then
      update private.next_sessions n set started_at = now()
       where n.campaign_id = new.campaign_id and n.started_at is null
         and not private.next_session_over(n, now())
         and (now() >= n.starts_at or private.is_campaign_dm(new.campaign_id))
         and now() >= private.next_session_day(n.starts_at, n.time_zone)::timestamp at time zone n.time_zone;
    end if;
  elsif old.closed_at is null and new.closed_at is not null then
    update private.next_sessions n
       set started_at = case when n.starts_at <= now() then n.started_at end,
           ended_at = case when n.starts_at <= now() then now() end
     where n.campaign_id = new.campaign_id and not private.next_session_over(n, now())
       and (n.started_at is not null or n.starts_at <= now());
  end if;
  return null;
exception when invalid_parameter_value then
  -- A stored zone that a later server no longer knows must not keep a table from playing.
  return null;
end;
$fn$;
revoke all on function private.next_session_follows_live() from public, anon, authenticated;
drop trigger if exists next_session_follows_live on public.chronicle_sessions;
create trigger next_session_follows_live after insert or update of closed_at on public.chronicle_sessions
  for each row execute function private.next_session_follows_live();

/** Whoever stops being an active Player leaves no answer; coming back means answering again. */
create or replace function private.next_session_member_left() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if not (new.active and new.role = 'player') then
    delete from private.next_session_answers a
     where a.campaign_id = new.campaign_id and a.user_id = new.user_id;
  end if;
  return null;
end;
$fn$;
revoke all on function private.next_session_member_left() from public, anon, authenticated;
drop trigger if exists next_session_member_left on public.campaign_members;
create trigger next_session_member_left after update of active, role on public.campaign_members
  for each row execute function private.next_session_member_left();

-- RPCs ---------------------------------------------------------------------------------------------

/** The next session as the caller may see it. A date that is over is no date for anybody; the DM
    alone still gets its day, hour and place as "last", with the id that removes it. */
create or replace function public.get_next_session(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); dm boolean; me public.campaign_members; n private.next_sessions;
  told private.next_sessions; live boolean; answerable boolean; clock timestamp; people jsonb := '[]'::jsonb;
begin
  if viewer is null or target_campaign is null or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  dm := private.is_campaign_dm(target_campaign);
  select * into me from public.campaign_members m
    where m.campaign_id = target_campaign and m.user_id = viewer and m.active;
  select * into n from private.next_sessions x where x.campaign_id = target_campaign;
  live := n.id is not null and not private.next_session_over(n, now());
  answerable := live and n.started_at is null;
  clock := n.starts_at at time zone n.time_zone;
  -- A Player reads the end of a date as if it had not started: the other one tells when it did.
  told := n;
  if not dm then told.started_at := null; end if;
  if live then
    select coalesce(jsonb_agg(jsonb_build_object(
        'me', m.user_id = viewer,
        'user_id', case when dm or m.user_id = viewer then m.user_id end,
        'name', case when c.id is null then private.join_public_name(m.user_id) end,
        'character', case when c.id is not null then
          jsonb_build_object('id', c.id, 'name', c.name, 'class_key', s.build ->> 'classKey')
            || case when dm then jsonb_build_object('absent', c.absent) else '{}'::jsonb end end,
        'answer', case when a.going then 'yes' when not a.going then 'no' end,
        'note', coalesce(a.note, '')) order by m.joined_at, m.user_id), '[]'::jsonb)
      into people
      from private.next_session_expected(n.id) e(user_id)
      join public.campaign_members m on m.campaign_id = target_campaign and m.user_id = e.user_id
      left join public.characters c on c.campaign_id = target_campaign
        and c.id = private.next_session_character(target_campaign, m.user_id)
      left join public.character_sheets s on s.campaign_id = c.campaign_id and s.character_id = c.id
      left join private.next_session_answers a on a.session_id = n.id and a.user_id = m.user_id;
  end if;
  return jsonb_build_object('now', now(), 'dm', dm,
    'can_answer', coalesce(answerable and me.role = 'player', false),
    'next', case when live then jsonb_build_object('id', n.id, 'revision', n.revision,
        'day_revision', n.day_revision, 'day_set_at', n.day_set_at, 'starts_at', n.starts_at,
        'updated_at', n.updated_at, 'time_zone', n.time_zone, 'day', clock::date,
        'time', to_char(clock, 'HH24:MI'),
        'over_at', private.next_session_ends(told),
        'place', n.place, 'note', n.note,
        'moved_from', case when me.joined_at > n.moved_at then null else n.moved_from end,
        'answers_open', answerable)
      || case when dm then jsonb_build_object('started', n.started_at is not null) else '{}'::jsonb end end,
    'people', people,
    'last', case when dm and n.id is not null and not live then jsonb_build_object('id', n.id,
        'day', clock::date, 'time', to_char(clock, 'HH24:MI'), 'time_zone', n.time_zone, 'place', n.place) end);
end;
$fn$;

/** The DM sets the date, corrects it or moves it to another day; only another day erases the
    answers. seen_session and seen_revision are the date the DM had on screen, null for none. */
create or replace function public.set_next_session(target_campaign uuid, session_day date, session_time time,
  session_zone text, session_place text, session_note text, seen_session uuid, seen_revision integer,
  request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); n private.next_sessions; done jsonb; change text; live boolean;
  today date; new_start timestamptz; new_day date; old_day date; new_place text; new_note text;
  payload jsonb := jsonb_build_array('next_session', target_campaign, session_day, session_time, session_zone,
    private.content_digest(jsonb_build_array(session_place, session_note)), seen_session, seen_revision);
begin
  if viewer is null or target_campaign is null or mcp.oauth_client() is not null
      or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if session_zone is null or char_length(session_zone) not between 1 and 64
      or (session_zone is distinct from (select x.time_zone from private.next_sessions x
            where x.campaign_id = target_campaign)
        and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = session_zone)) then
    raise exception 'Invalid time zone' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  done := private.next_session_replay(set_next_session.request_id, payload);
  if done is not null then
    return public.get_next_session(target_campaign) || jsonb_build_object('change', done -> 'change');
  end if;

  new_place := private.check_text(session_place, 80, true);
  new_note := private.check_text(session_note, 300, true);
  -- 24:00 is a valid "time" and means the next day.
  if session_time is null or session_time >= time '24:00'
      or session_time <> date_trunc('minute', session_time::interval)::time then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  today := (now() at time zone session_zone)::date;
  if session_day is null or session_day < today or session_day > today + 366 then
    raise exception 'Invalid date' using errcode = '22023'; end if;
  new_start := (session_day + session_time) at time zone session_zone;

  select * into n from private.next_sessions x where x.campaign_id = target_campaign for update;
  live := n.id is not null and not private.next_session_over(n, now());
  if (live and (seen_session is distinct from n.id or seen_revision is distinct from n.revision))
      or (not live and seen_session is not null and seen_session is distinct from n.id) then
    raise exception 'Stale revision' using errcode = 'P0001'; end if;

  if live then
    new_day := private.next_session_day(new_start, session_zone);
    old_day := private.next_session_day(n.starts_at, n.time_zone);
    change := case
      -- Played already, or being played: another day is another session, not a move.
      when new_day <> old_day and (n.started_at is not null or n.starts_at <= now()) then 'new'
      when new_day <> old_day then 'moved'
      when (new_start, session_zone, new_place, new_note)
        is distinct from (n.starts_at, n.time_zone, n.place, n.note) then 'edited'
      else 'same' end;
  else
    change := 'new';
  end if;

  if change = 'new' then
    delete from private.next_sessions x where x.campaign_id = target_campaign;
    insert into private.next_sessions (campaign_id, starts_at, time_zone, place, note)
      values (target_campaign, new_start, session_zone, new_place, new_note)
      returning * into n;
  elsif change = 'moved' then
    delete from private.next_session_answers a where a.session_id = n.id;
    update private.next_sessions x set starts_at = new_start, time_zone = session_zone, place = new_place,
        note = new_note, revision = x.revision + 1, day_revision = x.day_revision + 1,
        day_set_at = now(), moved_from = old_day, moved_at = now(), updated_at = now()
      where x.id = n.id;
  elsif change = 'edited' then
    update private.next_sessions x set starts_at = new_start, time_zone = session_zone, place = new_place,
        note = new_note, revision = x.revision + 1, updated_at = now()
      where x.id = n.id;
  end if;
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (set_next_session.request_id, target_campaign, viewer, payload,
      jsonb_build_object('id', n.id, 'change', change));
  return public.get_next_session(target_campaign) || jsonb_build_object('change', change);
end;
$fn$;

/** The DM takes the date away, and the answers with it; also one that is over, to erase its place.
    One already gone is no error. */
create or replace function public.remove_next_session(target_campaign uuid, seen_session uuid,
  seen_revision integer, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); n private.next_sessions;
  payload jsonb := jsonb_build_array('next_session_remove', target_campaign, seen_session, seen_revision);
begin
  if viewer is null or target_campaign is null or mcp.oauth_client() is not null
      or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if private.next_session_replay(remove_next_session.request_id, payload) is null then
    select * into n from private.next_sessions x where x.campaign_id = target_campaign for update;
    if n.id is not null and not private.next_session_over(n, now())
        and (seen_session is distinct from n.id or seen_revision is distinct from n.revision) then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    delete from private.next_sessions x where x.campaign_id = target_campaign and x.id = seen_session;
    insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
      values (remove_next_session.request_id, target_campaign, viewer, payload,
        jsonb_build_object('id', seen_session));
  end if;
  return public.get_next_session(target_campaign);
end;
$fn$;

/** A Player says whether they come, for themselves only. seen_day is the day_revision they read. */
create or replace function public.answer_next_session(target_campaign uuid, target_session uuid,
  seen_day integer, going boolean, answer_note text, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); n private.next_sessions; new_note text;
  payload jsonb := jsonb_build_array('next_session_answer', target_campaign, target_session, seen_day,
    private.content_digest(jsonb_build_array(answer_next_session.going, answer_note)));
begin
  if viewer is null or target_campaign is null or mcp.oauth_client() is not null
      or not private.next_session_player(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.next_session_player(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if private.next_session_replay(answer_next_session.request_id, payload) is null then
    if answer_next_session.going is null then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    new_note := private.check_text(answer_note, 80, true);
    if (select count(*) from private.campaign_requests r
          where r.campaign_id = target_campaign and r.actor_id = viewer
            and r.payload ->> 0 = 'next_session_answer' and r.created_at > now() - interval '1 minute')
        >= private.quota_limit('next_session_answers_per_minute') then
      raise exception 'Too many requests' using errcode = 'P0001'; end if;
    select * into n from private.next_sessions x where x.campaign_id = target_campaign for update;
    if n.id is null or n.id is distinct from target_session or n.day_revision is distinct from seen_day
        or private.next_session_over(n, now()) then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    if n.started_at is not null then raise exception 'Answers closed' using errcode = 'P0001'; end if;
    insert into private.next_session_answers as a
        (session_id, campaign_id, day_revision, user_id, going, note)
      values (n.id, target_campaign, n.day_revision, viewer, answer_next_session.going, new_note)
      on conflict (session_id, user_id) do update
        set going = excluded.going, note = excluded.note, updated_at = now()
        where (a.going, a.note) is distinct from (excluded.going, excluded.note);
    insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
      values (answer_next_session.request_id, target_campaign, viewer, payload,
        jsonb_build_object('id', n.id));
  end if;
  return public.get_next_session(target_campaign);
end;
$fn$;

revoke all on function public.get_next_session(uuid),
  public.set_next_session(uuid, date, time, text, text, text, uuid, integer, uuid),
  public.remove_next_session(uuid, uuid, integer, uuid),
  public.answer_next_session(uuid, uuid, integer, boolean, text, uuid) from public, anon;
grant execute on function public.get_next_session(uuid),
  public.set_next_session(uuid, date, time, text, text, text, uuid, integer, uuid),
  public.remove_next_session(uuid, uuid, integer, uuid),
  public.answer_next_session(uuid, uuid, integer, boolean, text, uuid) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_admin.etl_schema_only') is null
        or to_regclass('pre.campaign_members') is null
        or to_regclass('pre.characters') is null
        or to_regclass('pre.character_sheets') is null
        or to_regclass('pre.chronicle_sessions') is null
        or to_regclass('pre_private.campaign_requests') is null
        or to_regclass('pre_private.quota_limits') is null
        or to_regprocedure('pre_private.quota_limit(text)') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or to_regprocedure('pre_private.is_campaign_member(uuid)') is null
        or to_regprocedure('pre_private.join_public_name(uuid)') is null
        or to_regprocedure('pre_private.content_digest(jsonb)') is null
        or to_regprocedure('pre_private.check_text(text,integer,boolean)') is null then
      raise exception 'Incomplete PRE prerequisites for the next session';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Hosted projects have service_role; a local test database may not.
do $owner_only$
declare tbl text;
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then return; end if;
  foreach tbl in array array['private.next_sessions', 'private.next_session_answers',
      'pre_private.next_sessions', 'pre_private.next_session_answers'] loop
    if to_regclass(tbl) is not null then execute format('revoke all on %s from service_role', tbl); end if;
  end loop;
end;
$owner_only$;

do $etl$
begin
  if to_regclass('pre_admin.etl_schema_only') is null then return; end if;
  insert into pre_admin.etl_schema_only (source_schema, source_table, reason) values
    ('private', 'next_sessions', 'RYT-263: PRE must not hold the places where people play'),
    ('private', 'next_session_answers', 'RYT-263: answers to the dates that are not copied'),
    ('private', 'campaign_requests', 'RYT-263: who asked for what in production; PRE keeps its own requests')
    on conflict (source_schema, source_table) do nothing;
end;
$etl$;
