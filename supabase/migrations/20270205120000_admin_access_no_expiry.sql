-- RYT-185: admin access no longer expires (owner, 2026-12-17: "rytta.dnd debe tener acceso
-- siempre", then "No expiry" when asked whether it should stop expiring after two hours).
--
-- What.
--   - public.admin_enter_campaign opens access with expires_at = 'infinity' instead of two hours.
--     The access lasts until admin_exit_campaign or until the super admin role is withdrawn
--     (private.admin_role_withdrawn closes open rows, as before). Every reader keeps working
--     unchanged: `expires_at > now()` holds for infinity, `least(now(), expires_at)` is now() and
--     the check `expires_at > started_at` holds.
--   - Accesses open right now are extended the same way, so the one in use does not end.
--   - The audit still records every enter (with its expiry) and exit (with the time spent).
--
-- Actor matrix. Unchanged: only super admins enter (private.admin_require); anon, members,
-- outsiders and DMs get Forbidden; an access is still the caller's own, for one campaign, never a
-- membership. What changes is how long an entered access lasts.
--
-- No table, no deletion. One data update: open admin accesses get no expiry.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** Opens DM access to a campaign until the super admin leaves it (a new access replaces an open one). Audited. */
create or replace function public.admin_enter_campaign(target_campaign uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); expires timestamptz := 'infinity';
begin
  perform private.admin_require();
  if not exists (select 1 from public.campaigns where id = target_campaign) then
    raise exception 'Campaign not found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.campaign_members m
      where m.campaign_id = target_campaign and m.user_id = viewer and m.active) then
    raise exception 'Invalid request: already a member' using errcode = '22023'; end if;
  update private.admin_campaign_access set ended_at = now()
   where user_id = viewer and campaign_id = target_campaign and ended_at is null;
  insert into private.admin_campaign_access (user_id, campaign_id, expires_at)
    values (viewer, target_campaign, expires);
  insert into private.admin_audit (actor_id, action, campaign_id, detail)
    values (viewer, 'enter', target_campaign, jsonb_build_object('expires_at', expires));
  return jsonb_build_object('campaign_id', target_campaign, 'expires_at', expires);
end;
$fn$;

update private.admin_campaign_access a set expires_at = 'infinity'
 where a.ended_at is null and a.expires_at > now()
   and exists (select 1 from private.super_admins s where s.user_id = a.user_id);
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre.admin_enter_campaign(uuid)') is null
        or to_regprocedure('pre_private.admin_require()') is null
        or to_regclass('pre_private.admin_campaign_access') is null
        or to_regclass('pre_private.super_admins') is null then
      raise exception 'Incomplete PRE prerequisites for admin access without expiry';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
