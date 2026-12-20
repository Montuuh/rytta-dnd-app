-- RYT-245: joining a table by link, QR or table code; email invitations stay as an alternative.
--
-- What.
--   - private.campaign_join_codes: one live code per campaign, six characters of the alphabet
--     23456789ABCDEFGHJKMNPQRSTVWXYZ, stored plain (the DM must read it again; 30^6 values fall to
--     an offline search anyway, so the defence is the online rate limit plus the DM's approval).
--     A code lives 7 days. Renewing overwrites the row, so the previous code stops working at once,
--     and raises its generation.
--   - private.campaign_join_requests: who asked to join which table. Nobody enters until an active
--     DM accepts. A request waits 48 hours; a pending row past expires_at reads as lapsed (no job).
--     A refusal holds while the code issued before it is in force (until the code is renewed or
--     expires and a new one is issued).
--   - private.join_code_attempts: every code lookup of an account, matched or not, pruned after a
--     day. Failures per account per hour and per day are capped. Failures of everyone per hour
--     trip a breaker that refuses only accounts with a failure in the last hour, so a crowd of
--     failing accounts cannot lock out someone who types the right code first time. Account
--     deletion does not delete these rows (the Auth user's own deletion cascades to them), so
--     deleting a PRE account, whose shared Auth user survives, does not clear its limits.
--   - public.join_request_signals: realtime only. One row per request with ids, status and a
--     revision; no names, emails or codes.
--   - Quotas: join_failures_per_hour 10, join_failures_per_day 30, join_failures_global_per_hour
--     2000, join_requests_pending_per_campaign 20, join_requests_pending_per_user 5. The table cap
--     (members_per_campaign) is checked when a request is made (status 'full') and again when
--     the DM accepts ('Member limit'); waiting requests take no seat. A table whose waiting list
--     is at its cap also reads 'full'.
--   - RPCs: ensure_campaign_join_code, renew_campaign_join_code, preview_campaign_join,
--     request_campaign_join, withdraw_campaign_join, my_join_requests,
--     list_campaign_join_requests, decide_campaign_join and decide_all_campaign_joins.
--
-- Attempts. preview_campaign_join and request_campaign_join never raise on a wrong, renewed or
-- expired code: they answer status 'unknown', so the failed attempt row commits and counts. The
-- attempt is written as unmatched before the code is looked up and marked matched afterwards, so
-- no statement whose outcome depends on the code runs before it. Both refuse a read-only
-- transaction (PostgREST runs GET calls read-only, where no attempt could be written) with
-- 'Invalid request' (22023) before anything else, the same answer for any code. A malformed
-- code raises 'Invalid code' (22023) before any lookup and is not counted, since it can never
-- match. Once the limits are reached every lookup raises 'Too many attempts', the right code
-- included. Several lookups can share one transaction (a batching entry point), so nothing that
-- depends on whether the code matched may raise: request_campaign_join checks the caller's own
-- waiting-request cap before the lookup ('Too many requests'), and answers status 'full' for a
-- table without a seat or with its waiting list at the cap ('Member limit' is raised only by the
-- DM's decisions). The only raise left after a match is 'Forbidden' for a super admin holding
-- admin access to that very table.
--
-- Names. The confirmation screen shows the Rytta username of the DMs and Players, the name members
-- see of each other; members without a username are counted but not named. Never the Auth full
-- name, never an email. list_campaign_join_requests (DM only) shows what the DM's members panel
-- already shows of members: private.member_name and the email.
--
-- Seats. private.campaign_seats_taken is the formula of private.quota_invitations: active members
-- plus pending, unexpired email invitations of people who are not members yet.
--
-- Email invitations. Someone holding a pending email invitation to the table joins at once with
-- the code (the DM already named them); their membership-only invitations are marked accepted and
-- a character invitation stays pending to be claimed. When the DM accepts a request, that
-- person's pending membership-only invitations to the campaign are revoked.
--
-- Actor matrix.
--   anon: no execution, no signal rows.
--   any signed-in account with a confirmed email: preview and request with a code; withdraw and
--     list its own requests; reads the signals of its own requests.
--   active member asking with the code: 'member', nothing written, role untouched (a DM stays DM).
--   removed member: like anyone else; accepting reactivates the membership as Player.
--   super admin with open admin access to the campaign: Forbidden on preview, request, ensure,
--     renew and decide (only active DM memberships manage the code and the requests; admin access
--     never turns into a seat); list_campaign_join_requests and the signals stay readable, as for
--     every DM-only read.
--   Player, outsider, DM of another campaign: Forbidden on ensure, renew, list, decide and
--     decide_all; no signal rows of other people's requests.
--
-- Locks. Every write locks the campaign row before request rows, as every membership write does.
-- Lookups also hold a per-account advisory lock until commit, so concurrent attempts of one
-- account cannot overshoot its limits.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists. The
-- realtime publication and the restrictive mcp_first_party policy are added for both schemas
-- outside the remapped DDL. The PRE refresh copies the four tables of this file without their
-- rows: production codes must not work in PRE, and PRE starts with no attempts, requests or
-- signals. New owner-only table pre_admin.etl_schema_only lists the source tables whose rows
-- the refresh does not copy; pre_admin.refresh is patched in place to skip their rows and to
-- report schemaOnly for every table.
--
-- Recovery. Nothing existing is deleted. To undo: drop the nine public functions, the private
-- helpers named below, public.join_request_signals, the three private tables and the five quota
-- rows; drop pre_admin.etl_schema_only and apply pre_admin.refresh from
-- 20261028215647_pre_environment_tools.sql again.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
insert into private.quota_limits (quota, max_count) values
  ('join_failures_per_hour', 10), ('join_failures_per_day', 30),
  ('join_failures_global_per_hour', 2000), ('join_requests_pending_per_campaign', 20),
  ('join_requests_pending_per_user', 5)
  on conflict (quota) do nothing;

create table if not exists private.campaign_join_codes (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  code text not null unique check (code ~ '^[2-9A-HJKMNP-TV-Z]{6}$'),
  generation integer not null default 1 check (generation > 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint campaign_join_codes_expiry check (expires_at > created_at)
);
create index if not exists campaign_join_codes_created_by on private.campaign_join_codes(created_by);
alter table private.campaign_join_codes enable row level security;
revoke all on private.campaign_join_codes from public, anon, authenticated;
comment on table private.campaign_join_codes is
  'RYT-245: the live table code of each campaign. Renewing overwrites the row. RPC access only.';

create table if not exists private.campaign_join_requests (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  code_generation integer not null check (code_generation > 0),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'refused', 'withdrawn', 'lapsed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '48 hours',
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  constraint campaign_join_requests_campaign_id_id unique (campaign_id, id),
  constraint campaign_join_requests_expiry check (expires_at > created_at)
);
create unique index if not exists campaign_join_requests_pending
  on private.campaign_join_requests(campaign_id, user_id) where status = 'pending';
create index if not exists campaign_join_requests_user on private.campaign_join_requests(user_id, status);
create index if not exists campaign_join_requests_campaign
  on private.campaign_join_requests(campaign_id, status, created_at);
create index if not exists campaign_join_requests_decided_by on private.campaign_join_requests(decided_by);
alter table private.campaign_join_requests enable row level security;
revoke all on private.campaign_join_requests from public, anon, authenticated;
comment on table private.campaign_join_requests is
  'RYT-245: requests to join a table with its code. A pending row past expires_at is lapsed. RPC access only.';

create table if not exists private.join_code_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now(),
  matched boolean not null
);
create index if not exists join_code_attempts_user on private.join_code_attempts(user_id, attempted_at);
create index if not exists join_code_attempts_at on private.join_code_attempts(attempted_at);
alter table private.join_code_attempts enable row level security;
revoke all on private.join_code_attempts from public, anon, authenticated;
comment on table private.join_code_attempts is
  'RYT-245: table code lookups for the rate limits; rows older than a day are pruned. No client access.';

create table if not exists public.join_request_signals (
  request_id uuid primary key,
  campaign_id uuid not null,
  user_id uuid not null,
  status text not null check (status in ('pending', 'accepted', 'refused', 'withdrawn', 'lapsed')),
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  updated_at timestamptz not null default now(),
  constraint join_request_signals_request foreign key (campaign_id, request_id)
    references private.campaign_join_requests(campaign_id, id) on delete cascade
);
create index if not exists join_request_signals_campaign
  on public.join_request_signals(campaign_id, request_id);
create index if not exists join_request_signals_user on public.join_request_signals(user_id);
alter table public.join_request_signals enable row level security;
revoke all on public.join_request_signals from public, anon, authenticated;
grant select on public.join_request_signals to authenticated;
drop policy if exists join_request_signals_read on public.join_request_signals;
create policy join_request_signals_read on public.join_request_signals for select to authenticated
  using (user_id = (select auth.uid()) or campaign_id in (select private.my_dm_campaign_ids()));
comment on table public.join_request_signals is
  'RYT-245 realtime signal per join request: ids, status and revision only. RPC writes only.';

/** Active DM membership of the caller; admin access does not count. */
create or replace function private.is_member_dm(target_campaign uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return exists (select 1 from public.campaign_members m
    where m.campaign_id = target_campaign and m.user_id = (select auth.uid()) and m.active
      and m.role = 'dm');
end;
$fn$;

/** Seats as private.quota_invitations counts them: active members plus pending invitations of
    people who are not members yet. */
create or replace function private.campaign_seats_taken(target_campaign uuid) returns integer
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select count(*) from public.campaign_members m
      where m.campaign_id = target_campaign and m.active)
    + (select count(distinct i.email) from public.campaign_invitations i
      where i.campaign_id = target_campaign and i.status = 'pending' and i.expires_at > now()
        and not exists (select 1 from public.campaign_members m join auth.users u on u.id = m.user_id
          where m.campaign_id = i.campaign_id and m.active and lower(u.email) = i.email));
end;
$fn$;

/** Whether an account holds open admin access to the campaign. */
create or replace function private.join_admin_holder(target_campaign uuid, target_user uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $fn$
begin
  return exists (select 1 from private.admin_campaign_access a
      join private.super_admins s on s.user_id = a.user_id
    where a.user_id = target_user and a.campaign_id = target_campaign and a.ended_at is null
      and a.expires_at > now());
end;
$fn$;

/** A name others may see before joining: the Rytta username, as members see each other. Never
    the Auth full name or the email; null without a username. */
create or replace function private.join_public_name(target_user uuid) returns text
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select p.username from public.profiles p where p.user_id = target_user);
end;
$fn$;

/** Upper case without spaces or hyphens; anything else than six code characters raises. */
create or replace function private.join_code_normalize(raw text) returns text
language plpgsql immutable set search_path = '' as $fn$
declare result text;
begin
  if raw is null or char_length(raw) > 32 then
    raise exception 'Invalid code' using errcode = '22023'; end if;
  result := upper(regexp_replace(raw, '[[:space:]-]', '', 'g'));
  if result !~ '^[2-9A-HJKMNP-TV-Z]{6}$' then
    raise exception 'Invalid code' using errcode = '22023'; end if;
  return result;
end;
$fn$;

/** Six characters from strong random bytes; bytes of 240 or more are skipped to avoid bias. */
create or replace function private.join_code_new() returns text
language plpgsql volatile set search_path = '' as $fn$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  result text := '';
  bytes bytea;
  b integer;
begin
  while char_length(result) < 6 loop
    bytes := uuid_send(gen_random_uuid());
    for i in 0..15 loop
      -- Bytes 6 and 8 carry the UUID version and variant bits.
      continue when i in (6, 8);
      b := get_byte(bytes, i);
      if b < 240 and char_length(result) < 6 then
        result := result || substr(alphabet, b % 30 + 1, 1);
      end if;
    end loop;
  end loop;
  return result;
end;
$fn$;

/** Issues a new code for the campaign (caller holds the campaign lock), retrying collisions. */
create or replace function private.join_code_issue(target_campaign uuid, actor uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  for attempt in 1..5 loop
    begin
      insert into private.campaign_join_codes as j
          (campaign_id, code, generation, created_by, created_at, expires_at)
        values (target_campaign, private.join_code_new(), 1, actor, now(), now() + interval '7 days')
        on conflict (campaign_id) do update set code = excluded.code,
          generation = j.generation + 1, created_by = excluded.created_by,
          created_at = excluded.created_at, expires_at = excluded.expires_at;
      return;
    exception when unique_violation then
      if attempt = 5 then raise; end if;
    end;
  end loop;
end;
$fn$;

/** Serializes the caller's lookups and raises once a failure limit is reached. The global
    breaker refuses only accounts that failed in the last hour. */
create or replace function private.join_rate_check(viewer uuid) returns void
language plpgsql volatile security definer set search_path = '' as $fn$
declare hourly bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('join_code_attempts:' || viewer::text, 245));
  select count(*) into hourly from private.join_code_attempts a
    where a.user_id = viewer and not a.matched and a.attempted_at > now() - interval '1 hour';
  if hourly >= private.quota_limit('join_failures_per_hour')
    or (select count(*) from private.join_code_attempts a
        where a.user_id = viewer and not a.matched and a.attempted_at > now() - interval '1 day')
      >= private.quota_limit('join_failures_per_day')
    or (hourly > 0 and (select count(*) from private.join_code_attempts a
        where not a.matched and a.attempted_at > now() - interval '1 hour')
      >= private.quota_limit('join_failures_global_per_hour')) then
    raise exception 'Too many attempts' using errcode = 'P0001';
  end if;
end;
$fn$;

/** Records a lookup as unmatched before the code is read; the caller marks it matched. Prunes
    at most 100 rows older than a day, skipping rows another lookup is pruning, so lookups of
    different accounts never wait on each other here. */
create or replace function private.join_attempt(viewer uuid) returns uuid
language plpgsql volatile security definer set search_path = '' as $fn$
declare attempt uuid;
begin
  delete from private.join_code_attempts a where a.id in (select x.id
    from private.join_code_attempts x where x.attempted_at < now() - interval '1 day'
    order by x.attempted_at limit 100 for update skip locked);
  insert into private.join_code_attempts (user_id, matched) values (viewer, false)
    returning id into attempt;
  return attempt;
end;
$fn$;

/** Refuses a read-only transaction, where the attempt could not be written. Same answer for any
    code, raised before the code is read. */
create or replace function private.join_require_writable() returns void
language plpgsql stable set search_path = '' as $fn$
begin
  if current_setting('transaction_read_only') = 'on' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
end;
$fn$;

/** Writes the request's signal row, or bumps its revision. */
create or replace function private.join_signal(target_request uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  insert into public.join_request_signals as s (request_id, campaign_id, user_id, status)
    select r.id, r.campaign_id, r.user_id, r.status from private.campaign_join_requests r
      where r.id = target_request
    on conflict (request_id) do update set status = excluded.status,
      revision = s.revision + 1, updated_at = now();
end;
$fn$;

/** Where the account stands with this table: member, invited, pending, refused, full (no seat,
    or the table's waiting requests at their cap) or open. */
create or replace function private.join_state(target_campaign uuid, viewer uuid, viewer_email text,
  issued_at timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare found_id uuid;
begin
  if exists (select 1 from public.campaign_members m
      where m.campaign_id = target_campaign and m.user_id = viewer and m.active) then
    return jsonb_build_object('status', 'member'); end if;
  if private.join_admin_holder(target_campaign, viewer) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select i.id into found_id from public.campaign_invitations i
    where i.campaign_id = target_campaign and i.email = viewer_email and i.status = 'pending'
      and i.expires_at > now()
    order by (i.character_id is not null), i.created_at desc, i.id limit 1;
  if found_id is not null then
    return jsonb_build_object('status', 'invited', 'invitation_id', found_id); end if;
  select r.id into found_id from private.campaign_join_requests r
    where r.campaign_id = target_campaign and r.user_id = viewer and r.status = 'pending'
      and r.expires_at > now();
  if found_id is not null then
    return jsonb_build_object('status', 'pending', 'request_id', found_id); end if;
  if exists (select 1 from private.campaign_join_requests r
      where r.campaign_id = target_campaign and r.user_id = viewer and r.status = 'refused'
        and r.decided_at >= issued_at) then
    return jsonb_build_object('status', 'refused'); end if;
  if private.campaign_seats_taken(target_campaign) >= private.quota_limit('members_per_campaign')
    or (select count(*) from private.campaign_join_requests r
        where r.campaign_id = target_campaign and r.status = 'pending' and r.expires_at > now())
      >= private.quota_limit('join_requests_pending_per_campaign') then
    return jsonb_build_object('status', 'full'); end if;
  return jsonb_build_object('status', 'open');
end;
$fn$;

/** The campaign's live code, issued when missing or expired. Active DMs only. */
create or replace function public.ensure_campaign_join_code(target_campaign uuid)
returns table(code text, expires_at timestamptz, generation integer)
language plpgsql security definer set search_path = '' as $fn$
#variable_conflict use_column
begin
  if not private.is_member_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from private.campaign_join_codes j
      where j.campaign_id = target_campaign and j.expires_at > now()) then
    perform 1 from public.campaigns c where c.id = target_campaign for update;
    if not exists (select 1 from private.campaign_join_codes j
        where j.campaign_id = target_campaign and j.expires_at > now()) then
      perform private.join_code_issue(target_campaign, auth.uid());
    end if;
  end if;
  return query select j.code, j.expires_at, j.generation from private.campaign_join_codes j
    where j.campaign_id = target_campaign;
end;
$fn$;

/** Replaces the code; the previous one stops working. A stale generation returns the current
    code, so a double tap renews once. Waiting requests stay. */
create or replace function public.renew_campaign_join_code(target_campaign uuid,
  expected_generation integer)
returns table(code text, expires_at timestamptz, generation integer)
language plpgsql security definer set search_path = '' as $fn$
#variable_conflict use_column
begin
  if expected_generation is null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.is_member_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from private.campaign_join_codes j
      where j.campaign_id = target_campaign and j.expires_at > now()
        and j.generation <> expected_generation) then
    perform private.join_code_issue(target_campaign, auth.uid());
  end if;
  return query select j.code, j.expires_at, j.generation from private.campaign_join_codes j
    where j.campaign_id = target_campaign;
end;
$fn$;

/** What a code leads to, for the confirmation screen. A wrong code answers 'unknown'. */
create or replace function public.preview_campaign_join(join_code text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  my_email text := private.verified_email();
  normalized text;
  target uuid;
  issued timestamptz;
  attempt uuid;
begin
  perform private.join_require_writable();
  if viewer is null or my_email is null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  normalized := private.join_code_normalize(join_code);
  perform private.join_rate_check(viewer);
  attempt := private.join_attempt(viewer);
  select j.campaign_id, j.created_at into target, issued from private.campaign_join_codes j
    where j.code = normalized and j.expires_at > now();
  if target is null then return jsonb_build_object('status', 'unknown'); end if;
  update private.join_code_attempts a set matched = true where a.id = attempt;
  return jsonb_build_object('campaign_id', target, 'request_id', null, 'invitation_id', null,
    'campaign_name', (select c.name from public.campaigns c where c.id = target),
    'dm_names', coalesce((select jsonb_agg(x.name order by x.joined_at, x.user_id) from (
        select n.name, m.joined_at, m.user_id from public.campaign_members m
          cross join lateral (select private.join_public_name(m.user_id) as name) n
          where m.campaign_id = target and m.active and m.role = 'dm' and n.name is not null
          order by m.joined_at, m.user_id limit 2) x), '[]'::jsonb),
    'member_names', coalesce((select jsonb_agg(x.name order by x.joined_at, x.user_id) from (
        select n.name, m.joined_at, m.user_id from public.campaign_members m
          cross join lateral (select private.join_public_name(m.user_id) as name) n
          where m.campaign_id = target and m.active and m.role = 'player' and n.name is not null
          order by m.joined_at, m.user_id limit 5) x), '[]'::jsonb),
    'member_count', (select count(*) from public.campaign_members m
      where m.campaign_id = target and m.active))
    || private.join_state(target, viewer, my_email, issued);
end;
$fn$;

/** Asks to join the table of a code. 'member' when already in (or let in at once through a
    pending email invitation), 'pending' with the request, 'refused', 'full' (no seat, or the
    table's waiting list is at its cap) or 'unknown'. Nothing after the lookup raises for a
    matching code (but a super admin's Forbidden), so a batch of calls in one transaction commits
    the same way whether a code matched or not; the caller's own waiting-request cap is checked
    before the lookup. */
create or replace function public.request_campaign_join(join_code text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  my_email text := private.verified_email();
  normalized text;
  target uuid;
  current_generation integer;
  issued timestamptz;
  state jsonb;
  closed uuid;
  new_id uuid;
  attempt uuid;
begin
  perform private.join_require_writable();
  if viewer is null or my_email is null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  normalized := private.join_code_normalize(join_code);
  perform private.join_rate_check(viewer);
  -- Independent of the code, under the account's advisory lock taken by join_rate_check.
  if (select count(*) from private.campaign_join_requests r
        where r.user_id = viewer and r.status = 'pending' and r.expires_at > now())
      >= private.quota_limit('join_requests_pending_per_user') then
    raise exception 'Too many requests' using errcode = 'P0001';
  end if;
  attempt := private.join_attempt(viewer);
  select j.campaign_id into target from private.campaign_join_codes j
    where j.code = normalized and j.expires_at > now();
  if target is not null then
    perform 1 from public.campaigns c where c.id = target for update;
    -- Read again under the campaign lock: a renewal may have replaced the code meanwhile.
    select j.generation, j.created_at into current_generation, issued
      from private.campaign_join_codes j
      where j.campaign_id = target and j.code = normalized and j.expires_at > now();
    if current_generation is null then target := null; end if;
  end if;
  if target is null then
    return jsonb_build_object('status', 'unknown', 'campaign_id', null, 'request_id', null); end if;
  update private.join_code_attempts a set matched = true where a.id = attempt;

  state := private.join_state(target, viewer, my_email, issued);
  if state ->> 'status' = 'member' then
    return jsonb_build_object('status', 'member', 'campaign_id', target, 'request_id', null);
  elsif state ->> 'status' = 'invited' then
    insert into public.campaign_members (campaign_id, user_id, role, active)
      values (target, viewer, 'player', true)
      on conflict (campaign_id, user_id) do update set role = 'player', active = true,
        joined_at = now()
      where not public.campaign_members.active;
    update public.campaign_invitations i set status = 'accepted', responded_by = viewer
      where i.campaign_id = target and i.email = my_email and i.status = 'pending'
        and i.character_id is null;
    for closed in update private.campaign_join_requests r set status = 'accepted', decided_at = now()
        where r.campaign_id = target and r.user_id = viewer and r.status = 'pending'
        returning r.id loop
      perform private.join_signal(closed);
    end loop;
    return jsonb_build_object('status', 'member', 'campaign_id', target, 'request_id', null);
  elsif state ->> 'status' = 'pending' then
    return jsonb_build_object('status', 'pending', 'campaign_id', target,
      'request_id', state -> 'request_id');
  elsif state ->> 'status' = 'refused' then
    return jsonb_build_object('status', 'refused', 'campaign_id', target, 'request_id', null);
  elsif state ->> 'status' = 'full' then
    return jsonb_build_object('status', 'full', 'campaign_id', target, 'request_id', null);
  end if;

  for closed in update private.campaign_join_requests r set status = 'lapsed'
      where r.campaign_id = target and r.user_id = viewer and r.status = 'pending'
        and r.expires_at <= now()
      returning r.id loop
    perform private.join_signal(closed);
  end loop;
  -- The campaign lock and the account's advisory lock serialize this insert, so the pending
  -- unique index cannot be hit here.
  insert into private.campaign_join_requests (campaign_id, user_id, code_generation)
    values (target, viewer, current_generation) returning id into new_id;
  perform private.join_signal(new_id);
  return jsonb_build_object('status', 'pending', 'campaign_id', target, 'request_id', new_id);
end;
$fn$;

/** The requester cancels a waiting request; a decided one is left as it is. */
create or replace function public.withdraw_campaign_join(join_request_id uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); target uuid; current_status text;
begin
  if viewer is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  select r.campaign_id into target from private.campaign_join_requests r
    where r.id = join_request_id and r.user_id = viewer;
  if target is null then raise exception 'Request unavailable' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target for update;
  select r.status into current_status from private.campaign_join_requests r
    where r.id = join_request_id for update;
  if current_status is distinct from 'pending' then return; end if;
  update private.campaign_join_requests r set status = 'withdrawn', decided_at = now()
    where r.id = join_request_id;
  perform private.join_signal(join_request_id);
end;
$fn$;

/** The caller's requests: waiting ones and those decided or lapsed in the last 24 hours. */
create or replace function public.my_join_requests()
returns table(id uuid, campaign_id uuid, campaign_name text, status text, created_at timestamptz,
  expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $fn$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  return query select r.id, r.campaign_id, c.name,
      case when r.status = 'pending' and r.expires_at <= now() then 'lapsed' else r.status end,
      r.created_at, r.expires_at
    from private.campaign_join_requests r join public.campaigns c on c.id = r.campaign_id
    where r.user_id = (select auth.uid())
      and ((r.status in ('pending', 'lapsed') and r.expires_at > now() - interval '24 hours')
        or (r.status in ('accepted', 'refused') and r.decided_at > now() - interval '24 hours'))
    order by r.created_at desc, r.id limit 20;
end;
$fn$;

/** Waiting requests of a table, and with include_recent those accepted in the last 12 hours. */
create or replace function public.list_campaign_join_requests(target_campaign uuid,
  include_recent boolean)
returns table(id uuid, user_id uuid, display_name text, email text, status text,
  created_at timestamptz, decided_at timestamptz)
language plpgsql stable security definer set search_path = '' as $fn$
#variable_conflict use_column
begin
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return query select r.id, r.user_id, private.member_name(r.user_id), coalesce(u.email, '')::text,
      r.status, r.created_at, r.decided_at
    from private.campaign_join_requests r join auth.users u on u.id = r.user_id
    where r.campaign_id = target_campaign
      and ((r.status = 'pending' and r.expires_at > now())
        or (coalesce(include_recent, false) and r.status = 'accepted'
          and r.decided_at > now() - interval '12 hours'))
    order by (r.status = 'pending') desc, r.created_at, r.id limit 100;
end;
$fn$;

/** The DM lets a requester in as Player or refuses. The same decision again returns its outcome. */
create or replace function public.decide_campaign_join(join_request_id uuid, accept boolean)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  target uuid;
  req private.campaign_join_requests;
  wanted text;
  requester_email text;
begin
  if accept is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select r.campaign_id into target from private.campaign_join_requests r where r.id = join_request_id;
  if target is null then raise exception 'Request unavailable' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target for update;
  if not private.is_member_dm(target) then raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into req from private.campaign_join_requests r where r.id = join_request_id for update;
  wanted := case when accept then 'accepted' else 'refused' end;
  if req.status = wanted then
    return jsonb_build_object('status', wanted, 'campaign_id', target, 'user_id', req.user_id); end if;
  if req.status <> 'pending' or req.expires_at <= now() then
    raise exception 'Request unavailable' using errcode = '42501'; end if;
  if accept then
    if private.join_admin_holder(target, req.user_id) then
      raise exception 'Request unavailable' using errcode = '42501'; end if;
    select lower(u.email) into requester_email from auth.users u where u.id = req.user_id;
    if not exists (select 1 from public.campaign_members m
        where m.campaign_id = target and m.user_id = req.user_id and m.active) then
      perform private.quota_lock('members_per_campaign', target);
      -- A pending invitation of this person already holds their seat.
      if not exists (select 1 from public.campaign_invitations i
            where i.campaign_id = target and i.email = requester_email and i.status = 'pending'
              and i.expires_at > now())
          and private.campaign_seats_taken(target) >= private.quota_limit('members_per_campaign') then
        raise exception 'Member limit' using errcode = 'P0001';
      end if;
      insert into public.campaign_members (campaign_id, user_id, role, active)
        values (target, req.user_id, 'player', true)
        on conflict (campaign_id, user_id) do update set role = 'player', active = true,
          joined_at = now()
        where not public.campaign_members.active;
    end if;
    update public.campaign_invitations i set status = 'revoked'
      where i.campaign_id = target and i.email = requester_email and i.status = 'pending'
        and i.character_id is null;
  end if;
  update private.campaign_join_requests r set status = wanted, decided_at = now(), decided_by = viewer
    where r.id = join_request_id;
  perform private.join_signal(join_request_id);
  return jsonb_build_object('status', wanted, 'campaign_id', target, 'user_id', req.user_id);
end;
$fn$;

/** Accepts every waiting request of the table, oldest first, until the table is full. */
create or replace function public.decide_all_campaign_joins(target_campaign uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  waiting record;
  accepted uuid[] := '{}';
  full_table boolean := false;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.is_member_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  for waiting in select r.id, r.user_id from private.campaign_join_requests r
      where r.campaign_id = target_campaign and r.status = 'pending' and r.expires_at > now()
      order by r.created_at, r.id loop
    begin
      perform public.decide_campaign_join(waiting.id, true);
      accepted := accepted || waiting.user_id;
    exception when sqlstate 'P0001' or sqlstate '42501' then
      if sqlerrm = 'Member limit' then
        full_table := true;
        exit;
      elsif sqlerrm <> 'Request unavailable' then
        raise;
      end if;
    end;
  end loop;
  return jsonb_build_object('status', case when full_table then 'full' else 'accepted' end,
    'campaign_id', target_campaign, 'accepted', to_jsonb(accepted),
    'remaining', (select count(*) from private.campaign_join_requests r
      where r.campaign_id = target_campaign and r.status = 'pending' and r.expires_at > now()));
end;
$fn$;

revoke all on function private.is_member_dm(uuid), private.campaign_seats_taken(uuid),
  private.join_admin_holder(uuid, uuid), private.join_public_name(uuid),
  private.join_code_normalize(text), private.join_code_new(), private.join_code_issue(uuid, uuid),
  private.join_rate_check(uuid), private.join_attempt(uuid), private.join_require_writable(),
  private.join_signal(uuid), private.join_state(uuid, uuid, text, timestamptz)
  from public, anon, authenticated;
revoke all on function public.ensure_campaign_join_code(uuid),
  public.renew_campaign_join_code(uuid, integer), public.preview_campaign_join(text),
  public.request_campaign_join(text), public.withdraw_campaign_join(uuid),
  public.my_join_requests(), public.list_campaign_join_requests(uuid, boolean),
  public.decide_campaign_join(uuid, boolean), public.decide_all_campaign_joins(uuid)
  from public, anon;
grant execute on function public.ensure_campaign_join_code(uuid),
  public.renew_campaign_join_code(uuid, integer), public.preview_campaign_join(text),
  public.request_campaign_join(text), public.withdraw_campaign_join(uuid),
  public.my_join_requests(), public.list_campaign_join_requests(uuid, boolean),
  public.decide_campaign_join(uuid, boolean), public.decide_all_campaign_joins(uuid)
  to authenticated;
$ddl$;
begin
  execute ddl;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.quota_limits') is null
        or to_regprocedure('pre_private.quota_limit(text)') is null
        or to_regprocedure('pre_private.quota_lock(text,uuid)') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or to_regprocedure('pre_private.my_dm_campaign_ids()') is null
        or to_regprocedure('pre_private.verified_email()') is null
        or to_regprocedure('pre_private.member_name(uuid)') is null
        or to_regclass('pre_private.admin_campaign_access') is null
        or to_regclass('pre_private.super_admins') is null
        or to_regclass('pre.campaign_invitations') is null
        or to_regclass('pre.profiles') is null then
      raise exception 'Incomplete PRE prerequisites for table codes';
    end if;
    execute pre_admin.remap(ddl);
  end if;
end;
$migration$;

-- Realtime follows the secret-free signal, and an OAuth token never reads it (both environments).
do $realtime$
declare env text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(format('%I.join_request_signals', env)) is null then continue; end if;
    if not exists (select 1 from pg_policies where schemaname = env
        and tablename = 'join_request_signals' and policyname = 'mcp_first_party') then
      execute format('create policy mcp_first_party on %I.join_request_signals as restrictive '
        'for select to authenticated using ((select mcp.first_party()))', env);
    end if;
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
        and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
          and schemaname = env and tablename = 'join_request_signals') then
      execute format('alter publication supabase_realtime add table %I.join_request_signals', env);
    end if;
  end loop;
end;
$realtime$;

-- The PRE refresh copies the join tables without their rows (owner-only maintenance).
do $etl$
declare
  def text;
  copy_step constant text :=
    'execute format(''insert into %I.%I select * from %I.%I'',dst,t.relname,t.nspname,t.relname);';
  report_step constant text := '''rows'',row_count));';
  schema_only constant text := 'exists(select 1 from pre_admin.etl_schema_only e '
    'where e.source_schema=t.nspname and e.source_table=t.relname)';
begin
  if to_regprocedure('pre_admin.refresh(boolean,boolean)') is null then return; end if;
  create table if not exists pre_admin.etl_schema_only (
    source_schema text not null check (source_schema in ('public', 'private')),
    source_table text not null,
    reason text not null,
    primary key (source_schema, source_table)
  );
  alter table pre_admin.etl_schema_only enable row level security;
  revoke all on pre_admin.etl_schema_only from public, anon, authenticated;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke all on pre_admin.etl_schema_only from service_role';
  end if;
  comment on table pre_admin.etl_schema_only is
    'Source tables the PRE refresh creates without copying their rows. Owner only.';
  insert into pre_admin.etl_schema_only (source_schema, source_table, reason) values
    ('private', 'campaign_join_codes', 'RYT-245: production table codes must not work in PRE'),
    ('private', 'join_code_attempts', 'RYT-245: PRE keeps its own code attempts'),
    ('private', 'campaign_join_requests', 'RYT-245: production join requests stay in production'),
    ('public', 'join_request_signals', 'RYT-245: signals of the requests that are not copied')
    on conflict (source_schema, source_table) do nothing;
  def := pg_get_functiondef('pre_admin.refresh(boolean,boolean)'::regprocedure);
  if strpos(def, 'pre_admin.etl_schema_only') > 0 then return; end if;
  if strpos(def, copy_step) = 0 or strpos(def, report_step) = 0 then
    raise exception 'pre_admin.refresh changed: copy or report step not found'; end if;
  execute replace(replace(def, copy_step, format('if not %s then %s end if;', schema_only, copy_step)),
    report_step, format('''rows'',row_count,''schemaOnly'',%s));', schema_only));
end;
$etl$;
