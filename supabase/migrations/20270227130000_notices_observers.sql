-- RYT-264: what gives a notice (ADR 079): the observers, the reminders, the reading of each event just
-- before it is sent, and the minute tick. Tables and sending are in 20270227120000_notices.sql.
--
-- What.
--   push_from_turn          public.encounters: a turn arrives at a Player's character.
--   push_from_news          private.player_news, deferred to the commit, when the row has its final kind:
--                           something was given. One notice per transaction and person.
--   push_from_next_session  private.next_sessions: a date is set, moved, corrected or (before the delete,
--                           while the answers are there to read) removed. Leaves after 90 seconds, so a
--                           correction is one notice.
--   push_from_next_answer   private.next_session_answers: everybody has answered, or somebody drops out
--                           after that. An answer that disappears is not an answer.
--   push_from_join          private.campaign_join_requests: somebody asks to join.
--   private.push_reminders  at 18:00 where the table plays: the eve to who comes, two days before to who has
--                           not answered. Not for a day set less than six hours before that moment, nor
--                           while the table is already playing.
--   private.push_facts      what a waiting row says now to its recipient, or null when it is no longer
--                           true or no longer theirs to know.
--   private.push_tick       reminders, sweep and one wake; cron job rytta-push-tick, each minute.
--
-- Who gets one. Active members only, never who did it, never somebody inside through admin access, who has
-- no membership. The DM alone gets join, all_answered and dropped_out. The turn of a creature, or of
-- anybody hidden, writes no row, wakes nobody and changes nothing in any answer.
--
-- Failure. An observer never breaks, delays or rolls back the operation it watches, unlike the news of
-- ADR 072: its work is in a block of its own, whose error undoes the notice alone and leaves a warning with
-- the trigger and the SQLSTATE. Two exceptions: a lock can delay it by up to a quarter of a second, and a
-- statement timeout is not caught, so it ends the operation as it would anywhere else in it. The delete
-- observer always answers its row, since null would cancel the delete.
--
-- No actor, no notice: cron, a migration or a PRE refresh write nothing through the observers.
--
-- PRE. Same DDL with pre_admin.remap. The tick runs both environments, each in its own block.
--
-- Recovery. `select cron.unschedule('rytta-push-tick')`, drop the six triggers and the functions below.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** Whether a date is ahead and nobody has started it: what may still be announced. */
create or replace function private.push_date_set(s private.next_sessions, at timestamptz) returns boolean
language sql stable set search_path = '' as $fn$
  select coalesce(s.id is not null and s.started_at is null and s.ended_at is null and s.starts_at > at, false);
$fn$;

/** Whether the table is playing on the day of the date: a live session opened before does not start it. */
create or replace function private.push_playing(s private.next_sessions, at timestamptz) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return private.next_session_day(at, s.time_zone) = private.next_session_day(s.starts_at, s.time_zone)
    and exists (select 1 from public.chronicle_sessions c where c.campaign_id = s.campaign_id and c.closed_at is null);
end;
$fn$;

create or replace function private.push_is_dm(target_campaign uuid, viewer uuid) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from public.campaign_members m where m.campaign_id = target_campaign
    and m.user_id = viewer and m.active and m.role = 'dm');
$fn$;

/** Where a person sees the fight: combat, else the map, else null when the DM has both closed. */
create or replace function private.push_fight_module(target_campaign uuid, viewer uuid) returns text
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select case when m.role = 'dm' or 'combat' = any(c.player_modules) then 'combat'
      when 'tabletop' = any(c.player_modules) then 'tabletop' end
    from public.campaign_members m join public.campaigns c on c.id = m.campaign_id
    where m.campaign_id = target_campaign and m.user_id = viewer and m.active);
end;
$fn$;

/** The character something was given to in a transaction, as the person's own tray shows it, or null. */
create or replace function private.push_gift(target_campaign uuid, viewer uuid, tx xid8) returns uuid
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select n.character_id from private.player_news n join public.campaigns c on c.id = n.campaign_id
    where n.user_id = viewer and n.campaign_id = target_campaign and n.tx_id = tx and n.undone_at is null
      and (n.kind = 'item_received' or (n.kind = 'gold_changed' and (n.payload ->> 'delta')::numeric > 0))
      and private.news_view(n, viewer, c.player_modules) is not null
    order by n.created_at, n.id limit 1);
end;
$fn$;

/** What a row says to its recipient now: the facts to print, {"seen": true}, or null. */
create or replace function private.push_facts(o private.push_outbox, viewer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare s private.next_sessions; change text := o.facts ->> 'change'; dm boolean; going boolean; who uuid;
  character_name text; module text; given_to uuid; names text[]; total integer; answered integer; coming integer;
begin
  if o.kind = 'turn' then
    module := private.push_fight_module(o.campaign_id, viewer);
    select ch.name into character_name from public.encounters e
      join public.encounter_combatants c on c.campaign_id = e.campaign_id and c.encounter_id = e.id
        and c.id = e.active_combatant
      join public.characters ch on ch.campaign_id = c.campaign_id and ch.id = c.character_id
     where e.campaign_id = o.campaign_id and e.id = o.subject_id and e.status = 'active'
       and e.round = (o.facts ->> 'round')::integer and c.id = (o.facts ->> 'combatant')::uuid
       and c.kind = 'character' and not c.hidden and not c.defeated and ch.user_id = viewer;
    if module is null or character_name is null then return null; end if;
    return jsonb_build_object('kind', o.kind, 'character', character_name, 'module', module);
  elsif o.kind = 'gift' then
    given_to := private.push_gift(o.campaign_id, viewer, (o.facts ->> 'tx')::xid8);
    if given_to is null then return null; end if;
    return jsonb_build_object('kind', o.kind, 'character_id', given_to);
  end if;

  dm := private.push_is_dm(o.campaign_id, viewer);
  if o.kind = 'join' then
    if not dm or not exists (select 1 from private.campaign_join_requests r where r.campaign_id = o.campaign_id
        and r.status = 'pending' and r.expires_at > now()) then return null; end if;
    return jsonb_build_object('kind', o.kind);
  end if;

  select * into s from private.next_sessions x where x.campaign_id = o.campaign_id and x.id = o.subject_id;
  if o.kind = 'next' and change = 'removed' then
    -- Another date took its place: that one is told.
    if s.id is not null or exists (select 1 from private.next_sessions x
        where x.campaign_id = o.campaign_id and private.push_date_set(x, now())) then return null; end if;
    return jsonb_build_object('kind', o.kind, 'change', change, 'starts_at', o.facts -> 'starts_at',
      'time_zone', o.facts -> 'time_zone', 'dm', dm);
  end if;
  if not private.push_date_set(s, now()) then return null; end if;
  select a.going into going from private.next_session_answers a
    where a.session_id = s.id and a.user_id = viewer and a.day_revision = s.day_revision;

  if o.kind = 'next' then
    if change in ('new', 'day') then
      -- Whoever has answered for this day knows of it.
      if going is not null then return '{"seen": true}'::jsonb; end if;
    else
      if not going then return null; end if;
      if change = 'hour' and (o.facts ->> 'was')::timestamptz = s.starts_at and o.facts ->> 'was_zone' = s.time_zone then
        if not o.facts ? 'place' then return null; end if;
        change := 'place';
      end if;
    end if;
    return jsonb_build_object('kind', o.kind, 'change', change, 'starts_at', s.starts_at,
      'time_zone', s.time_zone, 'dm', dm);
  end if;

  -- Reminders and answers belong to one day, and are no news once the table plays.
  if s.day_revision is distinct from (o.facts ->> 'day')::integer or private.push_playing(s, now()) then
    return null; end if;
  if o.kind in ('remind_going', 'remind_unanswered') then
    if viewer not in (select private.next_session_expected(s.id))
        or (o.kind = 'remind_going' and going is distinct from true)
        or (o.kind = 'remind_unanswered' and going is not null) then return null; end if;
    return jsonb_build_object('kind', o.kind, 'starts_at', s.starts_at, 'time_zone', s.time_zone);
  end if;

  if not dm then return null; end if;
  if o.kind = 'all_answered' then
    select count(*), count(a.user_id), count(*) filter (where a.going) into total, answered, coming
      from private.next_session_expected(s.id) e(user_id)
      left join private.next_session_answers a on a.session_id = s.id and a.user_id = e.user_id
        and a.day_revision = s.day_revision;
    if total = 0 or answered < total then return null; end if;
    return jsonb_build_object('kind', o.kind, 'going', coming, 'total', total, 'starts_at', s.starts_at,
      'time_zone', s.time_zone);
  end if;
  who := (o.facts ->> 'who')::uuid;
  if not exists (select 1 from private.next_session_expected(s.id) e(user_id)
      join private.next_session_answers a on a.session_id = s.id and a.user_id = e.user_id
        and a.day_revision = s.day_revision and not a.going where e.user_id = who) then return null; end if;
  select count(*), array_agg(x.name order by x.name) filter (where x.name is not null) into coming, names
    from (select private.next_session_name(s.campaign_id, a.user_id) as name
      from private.next_session_expected(s.id) e(user_id)
      join private.next_session_answers a on a.session_id = s.id and a.user_id = e.user_id
        and a.day_revision = s.day_revision and a.going) x;
  names := coalesce(names, '{}'::text[]);
  return jsonb_build_object('kind', o.kind, 'name', coalesce(private.next_session_name(s.campaign_id, who), ''),
    'left', to_jsonb(names[1:5]), 'more', coming - cardinality(names[1:5]));
end;
$fn$;

-- Observers ----------------------------------------------------------------------------------------

create or replace function private.push_from_turn() returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '250ms' as $fn$
declare owner uuid; failed text;
begin
  begin
    if auth.uid() is not null and new.status = 'active' and new.active_combatant is not null
        and (tg_op = 'INSERT' or (old.status, old.round, old.active_combatant)
          is distinct from (new.status, new.round, new.active_combatant)) then
      select ch.user_id into owner from public.encounter_combatants c
        join public.characters ch on ch.campaign_id = c.campaign_id and ch.id = c.character_id
       where c.campaign_id = new.campaign_id and c.encounter_id = new.id and c.id = new.active_combatant
         and c.kind = 'character' and not c.hidden and not c.defeated;
      if owner <> auth.uid() and exists (select 1 from private.push_devices d where d.user_id = owner and d.turn_on)
          and private.push_fight_module(new.campaign_id, owner) is not null then
        perform private.push_queue(owner, new.campaign_id, 'turn',
          'turn:' || new.id || ':' || new.round || ':' || new.active_combatant, new.id,
          jsonb_build_object('round', new.round, 'combatant', new.active_combatant), now(),
          now() + interval '5 minutes');
      end if;
    end if;
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice observer % skipped: %', tg_name, failed;
  end;
  return null;
end;
$fn$;
drop trigger if exists push_from_turn on public.encounters;
create trigger push_from_turn after insert or update of status, round, active_combatant on public.encounters
  for each row execute function private.push_from_turn();

create or replace function private.push_from_news() returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '250ms' as $fn$
declare failed text;
begin
  begin
    if new.user_id is distinct from auth.uid() and auth.uid() is not null
        and exists (select 1 from private.push_devices d where d.user_id = new.user_id and d.gift_on)
        and private.push_gift(new.campaign_id, new.user_id, new.tx_id) is not null then
      perform private.push_queue(new.user_id, new.campaign_id, 'gift', 'gift:' || new.tx_id::text, null,
        jsonb_build_object('tx', new.tx_id::text), now(), now() + interval '6 hours');
    end if;
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice observer % skipped: %', tg_name, failed;
  end;
  return null;
end;
$fn$;
drop trigger if exists push_from_news on private.player_news;
create constraint trigger push_from_news after insert on private.player_news
  deferrable initially deferred for each row execute function private.push_from_news();

create or replace function private.push_from_next_session() returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '250ms' as $fn$
declare actor uuid := auth.uid(); s private.next_sessions; change text; told jsonb; member record; failed text;
begin
  begin
    if tg_op = 'DELETE' then s := old; else s := new; end if;
    change := case when tg_op = 'INSERT' then 'new' when tg_op = 'DELETE' then 'removed'
      when old.day_revision <> new.day_revision then 'day'
      when (old.starts_at, old.time_zone) is distinct from (new.starts_at, new.time_zone) then 'hour'
      when old.place <> new.place then 'place' end;
    if actor is not null and change is not null and private.push_date_set(s, now())
        and exists (select 1 from private.push_devices d where d.next_on) then
      told := jsonb_build_object('change', change) || case change
        when 'hour' then jsonb_build_object('was', old.starts_at, 'was_zone', old.time_zone)
          || case when old.place <> new.place then '{"place": true}'::jsonb else '{}'::jsonb end
        when 'removed' then jsonb_build_object('starts_at', s.starts_at, 'time_zone', s.time_zone)
        else '{}'::jsonb end;
      -- Who changes the date has seen what another DM did before.
      update private.push_outbox o set state = 'dropped', reason = 'seen', settled_at = now()
        from private.push_devices d where d.id = o.device_id and d.user_id = actor and o.subject_id = s.id
          and o.kind = 'next' and o.state = 'pending';
      for member in select m.user_id from public.campaign_members m
          where m.campaign_id = s.campaign_id and m.active and m.user_id <> actor
            and exists (select 1 from private.push_devices d where d.user_id = m.user_id and d.next_on)
            and (change in ('new', 'day') or not exists (select 1 from private.next_session_answers a
              where a.session_id = s.id and a.user_id = m.user_id and a.day_revision = s.day_revision and not a.going))
          order by m.user_id loop
        perform private.push_queue(member.user_id, s.campaign_id, 'next', 'next:' || s.id || ':'
          || case when change = 'removed' then change else s.revision::text end, s.id, told,
          now() + interval '90 seconds', s.starts_at);
      end loop;
    end if;
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice observer % skipped: %', tg_name, failed;
  end;
  if tg_op = 'DELETE' then return old; end if;
  return null;
end;
$fn$;
drop trigger if exists push_from_next_session on private.next_sessions;
create trigger push_from_next_session after insert or update on private.next_sessions
  for each row execute function private.push_from_next_session();
drop trigger if exists push_from_next_session_gone on private.next_sessions;
create trigger push_from_next_session_gone before delete on private.next_sessions
  for each row execute function private.push_from_next_session();

create or replace function private.push_from_next_answer() returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '250ms' as $fn$
declare s private.next_sessions; dm record; total integer; answered integer; failed text;
  dropped boolean := false;
begin
  begin
    if tg_op = 'UPDATE' then dropped := old.going and not new.going; end if;
    if auth.uid() is not null and (tg_op = 'INSERT' or dropped)
        and exists (select 1 from private.push_devices d where d.next_on) then
      select * into s from private.next_sessions x where x.id = new.session_id;
      if private.push_date_set(s, now()) and s.day_revision = new.day_revision
          and not private.push_playing(s, now()) then
        select count(*), count(a.user_id) into total, answered
          from private.next_session_expected(s.id) e(user_id)
          left join private.next_session_answers a on a.session_id = s.id and a.user_id = e.user_id
            and a.day_revision = s.day_revision;
        if total > 0 and answered = total then
          for dm in select m.user_id from public.campaign_members m
              where m.campaign_id = s.campaign_id and m.active and m.role = 'dm' and m.user_id <> auth.uid()
              order by m.user_id loop
            if dropped then
              perform private.push_queue(dm.user_id, s.campaign_id, 'dropped_out',
                'drop:' || s.id || ':' || s.day_revision || ':' || new.user_id, s.id,
                jsonb_build_object('day', s.day_revision, 'who', new.user_id), now() + interval '2 minutes',
                least(s.starts_at, now() + interval '3 days'));
            else
              perform private.push_queue(dm.user_id, s.campaign_id, 'all_answered',
                'all:' || s.id || ':' || s.day_revision, s.id, jsonb_build_object('day', s.day_revision),
                now() + interval '60 seconds', least(s.starts_at, now() + interval '3 days'));
            end if;
          end loop;
        end if;
      end if;
    end if;
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice observer % skipped: %', tg_name, failed;
  end;
  return null;
end;
$fn$;
drop trigger if exists push_from_next_answer on private.next_session_answers;
create trigger push_from_next_answer after insert or update on private.next_session_answers
  for each row execute function private.push_from_next_answer();

create or replace function private.push_from_join() returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '250ms' as $fn$
declare dm record; failed text;
begin
  begin
    if auth.uid() is not null and new.status = 'pending' then
      for dm in select m.user_id from public.campaign_members m
          where m.campaign_id = new.campaign_id and m.active and m.role = 'dm' and m.user_id <> auth.uid()
          order by m.user_id loop
        perform private.push_queue(dm.user_id, new.campaign_id, 'join',
          'join:' || new.campaign_id || ':' || new.user_id, new.campaign_id, '{}'::jsonb, now(), new.expires_at);
      end loop;
    end if;
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice observer % skipped: %', tg_name, failed;
  end;
  return null;
end;
$fn$;
drop trigger if exists push_from_join on private.campaign_join_requests;
create trigger push_from_join after insert on private.campaign_join_requests
  for each row execute function private.push_from_join();

-- Each minute --------------------------------------------------------------------------------------

/**
 * Queues the reminders due at a moment: from 18:00 where the table plays and for three hours, which
 * covers a database that was asleep. The key holds the day, so an hour changed does not ring again.
 */
create or replace function private.push_reminders(at timestamptz) returns void
language plpgsql security definer set search_path = '' as $fn$
declare s private.next_sessions; person record; before integer; eve timestamptz; moment timestamptz; failed text;
begin
  if not exists (select 1 from private.push_devices d where d.next_on) then return; end if;
  for s in select * from private.next_sessions x where private.push_date_set(x, at)
      and x.starts_at < at + interval '4 days' order by x.id loop
    begin
      if private.push_playing(s, at) then continue; end if;
      eve := (private.next_session_day(s.starts_at, s.time_zone) - 1 + time '18:00') at time zone s.time_zone;
      foreach before in array array[1, 2] loop
        moment := (private.next_session_day(s.starts_at, s.time_zone) - before + time '18:00') at time zone s.time_zone;
        if at < moment or at >= least(moment + interval '3 hours', s.starts_at)
            or s.day_set_at > moment - interval '6 hours' then continue; end if;
        -- As things stood at that moment: an answer given since was given by somebody who knows the day.
        for person in select m.user_id from private.next_session_expected(s.id) e(user_id)
            join public.campaign_members m on m.campaign_id = s.campaign_id and m.user_id = e.user_id
            left join private.next_session_answers a on a.session_id = s.id and a.user_id = m.user_id
              and a.day_revision = s.day_revision
            where case before when 1 then a.going and a.updated_at <= moment
              else a.user_id is null and m.joined_at <= moment end
            order by m.user_id loop
          perform private.push_queue(person.user_id, s.campaign_id,
            case before when 1 then 'remind_going' else 'remind_unanswered' end,
            case before when 1 then 'eve:' else 'ask:' end || s.id || ':' || s.day_revision, s.id,
            jsonb_build_object('day', s.day_revision), at, case before when 1 then s.starts_at else eve end);
        end loop;
      end loop;
    exception
      -- A zone this server no longer knows costs that table its reminders, not the others.
      when invalid_parameter_value then null;
      when others then
        get stacked diagnostics failed = returned_sqlstate;
        raise warning 'notice reminders of a date skipped: %', failed;
    end;
  end loop;
end;
$fn$;

/** Reminders, sweep and, if something may leave or there is no signing pair yet, one wake. */
create or replace function private.push_tick() returns void
language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $fn$
declare live integer := 0; keyless boolean; failed text;
begin
  begin
    perform private.push_reminders(now());
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice reminders failed: %', failed;
  end;
  begin
    live := private.push_sweep();
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice sweep failed: %', failed;
  end;
  keyless := exists (select 1 from private.push_settings s where s.id and s.vapid_public is null
    and (s.key_asked_at is null or s.key_asked_at <= now() - interval '10 minutes'));
  if (live > 0 or keyless) and private.push_wake() and keyless then
    update private.push_settings s set key_asked_at = now() where s.id;
  end if;
end;
$fn$;

revoke all on function private.push_date_set(private.next_sessions, timestamptz),
  private.push_playing(private.next_sessions, timestamptz), private.push_is_dm(uuid, uuid),
  private.push_fight_module(uuid, uuid), private.push_gift(uuid, uuid, xid8),
  private.push_facts(private.push_outbox, uuid), private.push_from_turn(), private.push_from_news(),
  private.push_from_next_session(), private.push_from_next_answer(), private.push_from_join(),
  private.push_reminders(timestamptz), private.push_tick()
  from public, anon, authenticated;
$ddl$;
begin
  if to_regclass('private.push_outbox') is null then raise exception 'Apply 20270227120000_notices.sql first'; end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.push_outbox') is null
        or to_regclass('pre.encounters') is null
        or to_regclass('pre.encounter_combatants') is null
        or to_regclass('pre.chronicle_sessions') is null
        or to_regclass('pre_private.player_news') is null
        or to_regclass('pre_private.next_sessions') is null
        or to_regclass('pre_private.next_session_answers') is null
        or to_regclass('pre_private.campaign_join_requests') is null
        or to_regprocedure('pre_private.next_session_expected(uuid)') is null
        or to_regprocedure('pre_private.next_session_name(uuid,uuid)') is null then
      raise exception 'Incomplete PRE prerequisites for the observers of the notices';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

do $service$
declare priv text; item text;
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then return; end if;
  foreach priv in array array['private', 'pre_private'] loop
    for item in select p.oid::regprocedure::text from pg_proc p
        where p.pronamespace = to_regnamespace(priv) and p.proname like 'push!_%' escape '!' loop
      execute format('revoke all on function %s from service_role', item);
    end loop;
  end loop;
end;
$service$;

-- One job for both environments; a fault in one never stops the other. Running it again replaces it.
do $schedule$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  create extension if not exists pg_cron;
  perform cron.schedule('rytta-push-tick', '* * * * *', $job$do $run$
declare failed text;
begin
  begin
    perform private.push_tick();
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice tick failed: %', failed;
  end;
  begin
    if to_regprocedure('pre_private.push_tick()') is not null then
      execute 'select pre_private.push_tick()';
    end if;
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice tick of PRE failed: %', failed;
  end;
end
$run$$job$);
end
$schedule$;
