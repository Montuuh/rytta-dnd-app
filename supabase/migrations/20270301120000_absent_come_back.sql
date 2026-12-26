-- RYT-263: whoever was left absent comes back when the game ends (owner's decision, 23 December 2026).
--
-- What.
--   - private.game_finished(campaign): what the end of a game means, in one place. The date of tonight ends,
--     under the rule of 20270226120000_next_session.sql, and every absent character with a Player is
--     present again. If the hour of today's date has not come nobody has played: the date goes back to not
--     started, as before, and the absences of tonight stay.
--   - private.next_session_follows_live, replaced: the close of a live session calls it. The part that
--     starts a date is the same.
--   - public.finish_game(campaign): the same for a DM who finishes without closing the live session
--     ("Terminar sin capítulo" keeps its notes open) or who had none.
--
-- Who comes back. A character marked absent by hand comes back too: absent means "not at this session"
-- (20261114120000_group_rest_absence.sql). One without a Player does not: nobody is coming with it, and a
-- Player who left while absent leaves theirs so (20261129120000_absent_character_leave.sql). It is active
-- again when its Player has no other active one, as when a DM marks it present; of two absent ones, the
-- one that stands for the person in private.next_session_character.
--
-- Actor matrix. finish_game: the DM of the campaign only, never through an assistant's token; anon has no
-- execution and everybody else gets 'Forbidden' (42501), also for a campaign that does not exist.
-- close_chronicle_session was already for the DM only. The two private functions have no grants.
--
-- Locks. Campaign, date, characters: the order of the close and of set_character_absent. finish_game checks
-- who calls before the lock and after it. Repeating it changes nothing.
--
-- Accepted. A session left open by "Terminar sin capítulo" and closed days later is taken for another game:
-- whoever was marked absent in between comes back, and the DM marks them again. A game that runs past
-- midnight, with the next date already set for that same day, ends as if its hour had not come: the
-- absences stay. A return that fails undoes the close, and the DM is told.
--
-- History. The audit trigger of public.characters records each return with the DM as its author.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
-- Clients already open keep working: they close the session as before. The web that calls finish_game
-- goes out after this file.
-- Recovery, in public / private and in pre / pre_private. First a web that does not call finish_game; then
-- private.next_session_follows_live from 20270226120000_next_session.sql, without which no session could
-- close; then drop public.finish_game(uuid) and private.game_finished(uuid). No table or column changes.
-- Who came back stays so; the audit says who they were.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** The game is over: tonight's date ends and whoever was left absent is back in the party. */
create or replace function private.game_finished(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
declare early boolean := false; c record;
begin
  begin
    -- Before its hour nobody has played: the date goes back to not started and its answers count again.
    update private.next_sessions n
       set started_at = case when n.starts_at <= now() then n.started_at end,
           ended_at = case when n.starts_at <= now() then now() end
     where n.campaign_id = target_campaign and not private.next_session_over(n, now())
       and (n.started_at is not null or n.starts_at <= now());
    early := exists (select 1 from private.next_sessions n
      where n.campaign_id = target_campaign and not private.next_session_over(n, now())
        and n.starts_at > now()
        and private.next_session_day(n.starts_at, n.time_zone) <= private.next_session_day(now(), n.time_zone));
  exception when invalid_parameter_value then
    -- A stored zone that a later server no longer knows must not keep a table from finishing.
    early := false;
  end;
  if early then return; end if;
  for c in select x.id, x.user_id from public.characters x
      where x.campaign_id = target_campaign and x.absent and x.archived_at is null and x.user_id is not null
      order by x.created_at, x.id for update loop
    update public.characters x set absent = false, is_active = not exists (
        select 1 from public.characters o where o.campaign_id = target_campaign
          and o.user_id = c.user_id and o.is_active)
      where x.id = c.id;
  end loop;
end;
$fn$;
revoke all on function private.game_finished(uuid) from public, anon, authenticated;

/** Opening a live session on the day of the date starts it, if a DM opens it or the hour has come.
    Closing one finishes the game. Replaces 20270226120000_next_session.sql. */
create or replace function private.next_session_follows_live() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if tg_op = 'UPDATE' then
    if old.closed_at is null and new.closed_at is not null then
      perform private.game_finished(new.campaign_id); end if;
    return null;
  end if;
  if new.closed_at is null then
    begin
      update private.next_sessions n set started_at = now()
       where n.campaign_id = new.campaign_id and n.started_at is null
         and not private.next_session_over(n, now())
         and (now() >= n.starts_at or private.is_campaign_dm(new.campaign_id))
         and now() >= private.next_session_day(n.starts_at, n.time_zone)::timestamp at time zone n.time_zone;
    exception when invalid_parameter_value then
      -- A stored zone that a later server no longer knows must not keep a table from playing.
      null;
    end;
  end if;
  return null;
end;
$fn$;
revoke all on function private.next_session_follows_live() from public, anon, authenticated;

/** The DM finishes tonight's game and the live session, if there is one, stays open. */
create or replace function public.finish_game(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or target_campaign is null or mcp.oauth_client() is not null
      or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  perform private.game_finished(target_campaign);
end;
$fn$;
revoke all on function public.finish_game(uuid) from public, anon;
grant execute on function public.finish_game(uuid) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.next_sessions') is null
        or to_regprocedure('pre_private.next_session_over(pre_private.next_sessions,timestamptz)') is null
        or to_regprocedure('pre_private.next_session_day(timestamptz,text)') is null
        or to_regprocedure('pre_private.next_session_follows_live()') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or not exists (select 1 from information_schema.columns
          where table_schema = 'pre' and table_name = 'characters' and column_name = 'absent') then
      raise exception 'Incomplete PRE prerequisites for the end of a game';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
