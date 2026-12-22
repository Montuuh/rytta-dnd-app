-- RYT-264: notices on the phone by Web Push: devices, queue, sending and the signing pair (ADR 079).
-- What writes the queue, the reminders and the minute tick are in 20270227130000_notices_observers.sql;
-- account deletion, export and retention in 20270227140000_notices_account_data.sql.
--
-- Release step. Production applies closed. The owner's trial: `update private.push_settings set
-- pilots = array['<account>']::uuid[];`. Everybody: `update private.push_settings set open_from = now(),
-- pilots = '{}';`. Back: open_from = 'infinity' stops new devices and all sending. PRE opens on apply.
--
-- What.
--   - private.push_settings (one row): the release gate, the wake token, the public half of the signing
--     pair and the address of the functions. private.push_devices: one row per browser that asked:
--     account, sign-in, address, keys, switches, silence and presence. private.push_outbox: one row per
--     device and event, with ids and dates only; no name, text, place or amount is ever stored.
--   - For the person, about the browser in their hand only: public.get_push_config,
--     register_push_device, set_push_device, mute_push_device, remove_push_device, push_presence.
--   - For the function push (push-pre in PRE), with the wake token: public.push_claim, push_settle,
--     push_sender_keys, push_store_sender_keys. Anything but the token answers null and changes nothing.
--   - private.push_queue is the only writer of new rows; private.push_check judges one row again just
--     before it leaves, against what is true then: sign-in, gate, switch, membership, silence, the event
--     itself (private.push_facts), the screen and the limits: 60 an hour for each device and 40 for each
--     device and campaign, so one table cannot silence another. What is being sent now counts too.
--   - The signing pair is made by the function and kept in Vault under the name private.push_vapid, which
--     pre_admin.remap turns into pre_private.push_vapid: each environment has its own pair, token, tables
--     and function, so an address given to one is worthless to the other.
--
-- Actor matrix.
--   anon: no execution. No role, service_role included, has any privilege on the three tables.
--   signed in, whatever the role or none: their own devices. Another person's is 'Unknown device', the
--     same answer as for one that does not exist. While closed: 'Closed'; removing always works.
--   OAuth token (MCP): 'Forbidden'. Registering also needs a live sign-in of the caller's own account.
--   service_role: the four functions of the sender, and nothing without the wake token.
--
-- Addresses. A row can only point at the four push services, by a pattern the table checks and the
-- sender checks again. Values are checked before any constraint could print the row in the log. No
-- function answers an address or a key to a person, and an address that exists needs both its keys to
-- change account.
--
-- Locks. push_queue runs inside other people's operations: it skips a device somebody holds, and its
-- callers give up after a quarter of a second. Claim and tick skip rows already held.
--
-- Where pg_net, pg_cron or Vault are missing (a local database, PGlite) the file applies and nothing is
-- sent. With pg_net and without Vault it stops: the pair would have no home.
--
-- PRE. Same DDL with pre_admin.remap. The three tables join pre_admin.etl_schema_only, and the refresh
-- gives PRE a settings row of its own, open; its public key is written again from Vault.
--
-- Recovery. Nothing existing is written. `delete from private.push_devices` ends all sending at once. To
-- undo: the recoveries of the two later files, then drop the ten public functions, the private.push_*
-- functions and the three tables, the two quota rows and the three rows of pre_admin.etl_schema_only.
set local lock_timeout = '5s';

do $net$
declare role_name text;
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_net') then return; end if;
  if to_regprocedure('vault.create_secret(text,text,text,uuid)') is null then
    raise exception 'Vault is missing: the signing pair of the notices would have no home'; end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    if to_regnamespace('extensions') is not null then
      execute 'create extension pg_net with schema extensions';
    else
      execute 'create extension pg_net';
    end if;
  end if;
  -- Schema net is not exposed; browser roles have no business in it either.
  foreach role_name in array array['anon', 'authenticated'] loop
    if not exists (select 1 from pg_roles where rolname = role_name) then continue; end if;
    begin
      execute format('revoke usage on schema net from public, %I', role_name);
    exception when insufficient_privilege then null;
    end;
    if has_schema_privilege(role_name, 'net', 'usage') then
      raise warning 'role % keeps usage on schema net: only its owner can revoke it', role_name; end if;
  end loop;
end;
$net$;

do $migration$
declare ddl text := $ddl$
insert into private.quota_limits (quota, max_count) values ('push_per_device_per_hour', 60),
    ('push_per_device_and_campaign_per_hour', 40)
  on conflict (quota) do nothing;

create table if not exists private.push_settings (
  id boolean primary key default true check (id),
  open_from timestamptz not null default 'infinity',
  pilots uuid[] not null default '{}'::uuid[],
  wake_token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
    check (wake_token ~ '^[0-9a-f]{64}$'),
  vapid_public text check (vapid_public ~ '^[A-Za-z0-9_-]{87}$'),
  key_asked_at timestamptz,
  functions_url text not null default 'https://ekscdsmniukuxqjixapu.supabase.co/functions/v1/'
    check (functions_url ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/$')
);
alter table private.push_settings enable row level security;
revoke all on private.push_settings from public, anon, authenticated;
insert into private.push_settings (id) values (true) on conflict (id) do nothing;
comment on table private.push_settings is
  'RYT-264: release gate, wake token and public signing key of the notices (one row). Owner only. Another project sets its own functions_url.';

create table if not exists private.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- auth.sessions.id of the sign-in that asked. No foreign key: Auth owns that table.
  session_id uuid not null,
  endpoint text not null unique,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  vapid_public text not null check (vapid_public ~ '^[A-Za-z0-9_-]{87}$'),
  language text not null check (language in ('es', 'en')),
  time_zone text not null check (char_length(time_zone) between 1 and 64),
  turn_on boolean not null default false,
  gift_on boolean not null default false,
  next_on boolean not null default false,
  join_on boolean not null default false,
  muted_until timestamptz,
  on_screen_at timestamptz,
  on_screen_until timestamptz,
  failures integer not null default 0 check (failures >= 0),
  last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  constraint push_devices_endpoint check (char_length(endpoint) <= 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)/[A-Za-z0-9._~:/?=&%+-]+$')
);
create index if not exists push_devices_user on private.push_devices (user_id);
alter table private.push_devices enable row level security;
revoke all on private.push_devices from public, anon, authenticated;
comment on table private.push_devices is
  'RYT-264: browsers that asked for notices. The address identifies an installation: no grants, never answered, exported or copied to PRE.';

create table if not exists private.push_outbox (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references private.push_devices(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  kind text not null check (kind in ('turn', 'gift', 'join', 'next', 'remind_going', 'remind_unanswered',
    'all_answered', 'dropped_out')),
  event_key text not null check (char_length(event_key) <= 200),
  subject_id uuid,
  facts jsonb not null default '{}'::jsonb check (octet_length(facts::text) <= 2000),
  state text not null default 'pending' check (state in ('pending', 'sent', 'dropped')),
  reason text check (reason in ('stale', 'seen', 'muted', 'expired', 'not_member', 'off', 'bad', 'refused', 'cap')),
  not_before timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts >= 0),
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  constraint push_outbox_once unique (device_id, event_key)
);
create index if not exists push_outbox_due on private.push_outbox (not_before) where state = 'pending';
create index if not exists push_outbox_subject on private.push_outbox (device_id, subject_id) where state = 'pending';
create index if not exists push_outbox_campaign on private.push_outbox (campaign_id);
create index if not exists push_outbox_created on private.push_outbox (created_at);
alter table private.push_outbox enable row level security;
revoke all on private.push_outbox from public, anon, authenticated;
comment on table private.push_outbox is
  'RYT-264: one row per device and event; the unique key is what makes a notice ring once. Ids and dates only, never the text.';

-- Helpers ------------------------------------------------------------------------------------------

/** Whether the notices are open for an account: for everybody, or for this one while on trial. */
create or replace function private.push_open(target_user uuid) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from private.push_settings s
    where s.id and (s.open_from <= now() or target_user = any(s.pilots)));
$fn$;

/** The switch of a kind. Dates, reminders and answers share one. */
create or replace function private.push_wants(d private.push_devices, push_kind text) returns boolean
language sql immutable set search_path = '' as $fn$
  select case push_kind when 'turn' then d.turn_on when 'gift' then d.gift_on when 'join' then d.join_on
    else d.next_on end;
$fn$;

/** The caller, who must be a person in Rytta itself: an OAuth token has no phone. */
create or replace function private.push_caller() returns uuid
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or mcp.oauth_client() is not null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return auth.uid();
end;
$fn$;

/** The caller's sign-in, which must exist and be theirs: the notices end with it. */
create or replace function private.push_session(viewer uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $fn$
declare claimed text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
begin
  if claimed is null or claimed !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists (select 1 from auth.sessions s where s.id = claimed::uuid and s.user_id = viewer) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return claimed::uuid;
end;
$fn$;

/** The caller's device, held until the end of the call. */
create or replace function private.push_own_device(target_device uuid) returns private.push_devices
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := private.push_caller(); d private.push_devices;
begin
  select * into d from private.push_devices x where x.id = target_device and x.user_id = viewer
    for no key update;
  if d.id is null then raise exception 'Unknown device' using errcode = '42501'; end if;
  return d;
end;
$fn$;

/** What a person sees of their device. */
create or replace function private.push_device_view(d private.push_devices) returns jsonb
language sql stable set search_path = '' as $fn$
  select jsonb_build_object('id', d.id,
    'switches', jsonb_build_object('turn', d.turn_on, 'gift', d.gift_on, 'next', d.next_on, 'join', d.join_on),
    'muted_until', case when d.muted_until > now() then d.muted_until end);
$fn$;

/** Refuses anything but the four switches, and what else is allowed, with values of the right type. */
create or replace function private.push_check_changes(changes jsonb, others text[]) returns void
language plpgsql immutable set search_path = '' as $fn$
declare k text; v jsonb;
begin
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(changes) loop
    if not ((k in ('turn', 'gift', 'next', 'join') and jsonb_typeof(v) = 'boolean')
        or (k = any(others) and jsonb_typeof(v) = 'string'
          and (k <> 'language' or v #>> '{}' in ('es', 'en')))) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
  end loop;
end;
$fn$;

/** A browser may name a zone this server does not know yet; its silence then ends at 9:00 UTC. */
create or replace function private.push_zone(zone text) returns text
language plpgsql stable set search_path = '' as $fn$
begin
  if zone is null or zone !~ '^[A-Za-z][A-Za-z0-9_+/-]{0,63}$' then return 'Etc/UTC'; end if;
  perform now() at time zone zone;
  return zone;
exception when invalid_parameter_value then
  return 'Etc/UTC';
end;
$fn$;

/** "Until tomorrow": the next 9:00 of the device, which before 5:00 is that same morning's. */
create or replace function private.push_mute_end(at timestamptz, zone text) returns timestamptz
language sql stable set search_path = '' as $fn$
  select ((at at time zone zone)::date
    + case when (at at time zone zone)::time < time '05:00' then 0 else 1 end + time '09:00') at time zone zone;
$fn$;

/**
 * Two changes of one date told together: the strongest stays, new > day > hour > place. An hour keeps
 * what it was at first, to stay quiet if it goes back. Null: a date removed before anybody knew of it.
 */
create or replace function private.push_merge(older jsonb, newer jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
declare ranks constant text[] := array['place', 'hour', 'day', 'new'];
  touched jsonb := case when 'place' in (older ->> 'change', newer ->> 'change')
    or older ? 'place' or newer ? 'place' then '{"place": true}'::jsonb else '{}'::jsonb end;
begin
  if newer ->> 'change' = 'removed' then
    return case when older ->> 'change' = 'new' then null else newer end; end if;
  if array_position(ranks, newer ->> 'change') > array_position(ranks, older ->> 'change') then
    return newer || touched; end if;
  return older || touched;
end;
$fn$;

/**
 * Wakes the function, once per transaction. The request leaves after the commit, so an operation rolled
 * back wakes nobody. Never raises: the next minute tries again.
 */
create or replace function private.push_wake() returns boolean
language plpgsql security definer set search_path = '' as $fn$
declare s private.push_settings; woken text := coalesce(current_setting('rytta.push_woken', true), '');
  failed text;
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return false; end if;
  if strpos(woken, ';private.push;') > 0 then return true; end if;
  begin
    select * into s from private.push_settings x where x.id;
    if s.id is null then return false; end if;
    perform net.http_post(
      url := s.functions_url || case when strpos('private.push_vapid', 'pre_') = 1 then 'push-pre' else 'push' end,
      body := '{}'::jsonb, params := '{}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-rytta-push', s.wake_token),
      timeout_milliseconds := 10000);
    perform set_config('rytta.push_woken', woken || ';private.push;', true);
    return true;
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice function not woken: %', failed;
    return false;
  end;
end;
$fn$;

/** Whether a device has had its hour's worth, in all or from one campaign. A row leased now counts as sent. */
create or replace function private.push_over_limit(target_device uuid, target_campaign uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare everywhere integer; here integer;
begin
  select count(*), count(*) filter (where o.campaign_id = target_campaign) into everywhere, here
    from private.push_outbox o where o.device_id = target_device
      and ((o.state = 'sent' and o.settled_at > now() - interval '1 hour')
        or (o.state = 'pending' and o.lease_until > now()));
  return everywhere >= private.quota_limit('push_per_device_per_hour')
    or here >= private.quota_limit('push_per_device_and_campaign_per_hour');
end;
$fn$;

/**
 * The only writer of new rows: one per device of an active member that has the switch on. Answers how
 * many may leave now, and wakes the function only if some may. An event already told rings no more; one dropped as no longer true may come true
 * again. A device held by another call is skipped: nothing here waits for a person.
 */
create or replace function private.push_queue(target_user uuid, target_campaign uuid, push_kind text,
  push_key text, subject uuid, push_facts jsonb, due_at timestamptz, ends_at timestamptz) returns integer
language plpgsql security definer set search_path = '' as $fn$
declare due integer; handled uuid[] := '{}'::uuid[]; fleeting boolean := push_kind in ('turn', 'gift');
begin
  -- Somebody without a device costs this probe and nothing more.
  if target_user is null
      or not exists (select 1 from private.push_devices d where d.user_id = target_user) then return 0; end if;
  if ends_at <= now() or not private.push_open(target_user)
      or not exists (select 1 from public.campaign_members m where m.campaign_id = target_campaign
        and m.user_id = target_user and m.active)
      -- A campaign being deleted cascades into the observers.
      or not exists (select 1 from public.campaigns c where c.id = target_campaign) then return 0; end if;

  if push_kind = 'next' then
    -- A phone that was off for weeks must not ring for a date set long ago.
    ends_at := least(ends_at, now() + interval '3 days');
    with waiting as (
      select o.id, private.push_merge(o.facts, push_facts) told
        from private.push_outbox o join private.push_devices d on d.id = o.device_id
       where d.user_id = target_user and o.subject_id = subject and o.kind = 'next' and o.state = 'pending'
         and (o.lease_until is null or o.lease_until < now())),
    merged as (
      update private.push_outbox o set facts = coalesce(w.told, o.facts), expires_at = ends_at,
          state = case when w.told is null then 'dropped' else 'pending' end,
          reason = case when w.told is null then 'stale' end,
          settled_at = case when w.told is null then now() end
        from waiting w where o.id = w.id returning o.device_id)
    select coalesce(array_agg(device_id), '{}'::uuid[]) into handled from merged;
  elsif push_kind = 'join' then
    -- One that waits already says that somebody asks.
    with waiting as (
      update private.push_outbox o set expires_at = greatest(o.expires_at, ends_at)
        from private.push_devices d
       where d.id = o.device_id and d.user_id = target_user and o.subject_id = subject and o.kind = 'join'
         and o.state = 'pending' and (o.lease_until is null or o.lease_until < now())
       returning o.device_id)
    select coalesce(array_agg(device_id), '{}'::uuid[]) into handled from waiting;
  end if;

  with chosen as (
    select d.id, d.muted_until, d.on_screen_until,
        case when push_kind = 'join' then (select max(coalesce(p.settled_at, p.lease_until)) + interval '10 minutes'
          from private.push_outbox p where p.device_id = d.id and p.kind = 'join' and p.subject_id = subject
            and p.state <> 'dropped') end again_at
      from private.push_devices d
     where d.user_id = target_user and private.push_wants(d, push_kind) and not d.id = any(handled)
       and not (fleeting and coalesce(d.muted_until > now(), false))
       -- The count of answers that still waits will already tell who dropped out.
       and not (push_kind = 'dropped_out' and exists (select 1 from private.push_outbox p
         where p.device_id = d.id and p.subject_id = subject and p.kind = 'all_answered' and p.state = 'pending'))
       for key share of d skip locked),
  written as (
    insert into private.push_outbox as o (device_id, campaign_id, kind, event_key, subject_id, facts,
        not_before, expires_at)
      select c.id, target_campaign, push_kind, push_key, subject, push_facts,
          greatest(due_at, c.again_at, c.muted_until), ends_at from chosen c
      -- By columns: the copy that makes PRE gives the constraint another name.
      on conflict (device_id, event_key) do update set state = 'pending', reason = null,
          settled_at = null, lease_until = null, facts = excluded.facts, created_at = excluded.created_at,
          expires_at = excluded.expires_at,
          not_before = case when o.state = 'pending' and o.attempts > 0 then o.not_before else excluded.not_before end,
          attempts = case when o.state = 'pending' then o.attempts else 0 end
        where (o.state = 'dropped' and o.reason = 'stale')
          -- The turn came back before anybody looked: it starts again.
          or (o.state = 'pending' and o.kind = 'turn' and (o.lease_until is null or o.lease_until < now()))
      returning o.device_id, o.not_before)
  select count(*) into due from written w join chosen c on c.id = w.device_id
    where w.not_before <= now() and (c.on_screen_until is null or c.on_screen_until <= now())
      and not private.push_over_limit(c.id, target_campaign);
  if due > 0 then perform private.push_wake(); end if;
  return due;
end;
$fn$;

/**
 * Judges a waiting row the caller holds. The facts to print, or null: then it was dropped with its
 * reason, or waits for a silence or a screen. A row that cannot be read is dropped, not the others.
 */
create or replace function private.push_check(target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare o private.push_outbox; d private.push_devices; told jsonb; why text; wait timestamptz; failed text;
begin
  select * into o from private.push_outbox x where x.id = target and x.state = 'pending';
  if o.id is null then return null; end if;
  select * into d from private.push_devices x where x.id = o.device_id;
  -- No look at whether the table exists: without auth.sessions nothing may be sent.
  if not exists (select 1 from auth.sessions s where s.id = d.session_id and s.user_id = d.user_id) then
    delete from private.push_devices x where x.id = d.id;
    return null;
  end if;
  if o.expires_at <= now() or o.attempts >= 6 then why := 'expired';
  elsif not private.push_wants(d, o.kind) or not private.push_open(d.user_id) then why := 'off';
  elsif not exists (select 1 from public.campaign_members m where m.campaign_id = o.campaign_id
      and m.user_id = d.user_id and m.active) then why := 'not_member';
  elsif d.muted_until > now() then
    if o.kind in ('turn', 'gift') then why := 'muted'; else wait := d.muted_until; end if;
  else
    begin
      told := private.push_facts(o, d.user_id);
    exception when others then
      get stacked diagnostics failed = returned_sqlstate;
      raise warning 'notice of kind % could not be read: %', o.kind, failed;
      told := null;
    end;
    if told is null then why := 'stale';
    elsif told ? 'seen' or (o.kind in ('turn', 'gift', 'join') and d.on_screen_at > o.created_at) then why := 'seen';
    elsif d.on_screen_until > now() then wait := d.on_screen_until;
    elsif private.push_over_limit(d.id, o.campaign_id) then why := 'cap';
    else
      return told;
    end if;
  end if;
  update private.push_outbox x set not_before = coalesce(wait, x.not_before), lease_until = null,
      state = case when why is null then 'pending' else 'dropped' end, reason = why,
      settled_at = case when why is not null then now() end
    where x.id = o.id;
  return null;
end;
$fn$;

/** Drops what is no longer true and answers how many may leave now. */
create or replace function private.push_sweep() returns integer
language plpgsql security definer set search_path = '' as $fn$
declare r record; live integer := 0;
begin
  for r in select x.id from private.push_outbox x where x.state = 'pending' and x.not_before <= now()
      and (x.lease_until is null or x.lease_until < now())
      order by x.not_before, x.id limit 500 for update skip locked loop
    if private.push_check(r.id) is not null then live := live + 1; end if;
  end loop;
  return live;
end;
$fn$;

create or replace function private.push_token_ok(presented text) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from private.push_settings s where s.id and s.wake_token = presented);
$fn$;

create or replace function private.push_bytes(url_safe text) returns bytea
language sql immutable set search_path = '' as $fn$
  select decode(rpad(translate(url_safe, '-_', '+/'), (char_length(url_safe) + 3) / 4 * 4, '='), 'base64');
$fn$;

/** The signing pair, or null. Only the sender's two functions call it. */
create or replace function private.push_pair() returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select v.decrypted_secret::jsonb from vault.decrypted_secrets v where v.name = 'private.push_vapid');
end;
$fn$;

/** Owner only, after a loss or a suspicion: the next tick makes another pair, and each device changes
    its subscription when Rytta next opens on it. */
create or replace function private.push_renew_keys() returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  delete from vault.secrets v where v.name = 'private.push_vapid';
  update private.push_settings s set vapid_public = null, key_asked_at = null where s.id;
end;
$fn$;

-- For the person ------------------------------------------------------------------------------------

/** {open, public_key}: open is false while closed for this account or while there is no key yet. */
create or replace function public.get_push_config() returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := private.push_caller(); known text;
begin
  if private.push_open(viewer) then
    select s.vapid_public into known from private.push_settings s where s.id; end if;
  return jsonb_build_object('open', known is not null, 'public_key', known);
end;
$fn$;

/** Creates or refreshes this browser's row. The switches count only for a new row or a new account. */
create or replace function public.register_push_device(subscription jsonb, language text, time_zone text,
  switches jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := private.push_caller(); signed_in uuid := private.push_session(viewer);
  address text; key_p256dh text; key_auth text; key_server text; zone text; wanted jsonb; d private.push_devices;
begin
  if not private.push_open(viewer) then raise exception 'Closed' using errcode = 'P0001'; end if;
  if jsonb_typeof(subscription) is distinct from 'object' then
    raise exception 'Invalid subscription' using errcode = '22023'; end if;
  address := subscription ->> 'endpoint';
  key_p256dh := subscription ->> 'p256dh';
  key_auth := subscription ->> 'auth';
  key_server := subscription ->> 'vapid_public';
  if address is null or char_length(address) not between 1 and 1000
      or coalesce(key_p256dh !~ '^[A-Za-z0-9_-]{87}$', true) or coalesce(key_auth !~ '^[A-Za-z0-9_-]{22}$', true)
      or not exists (select 1 from private.push_settings s where s.id and s.vapid_public = key_server) then
    raise exception 'Invalid subscription' using errcode = '22023'; end if;
  if address !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)/[A-Za-z0-9._~:/?=&%+-]+$' then
    -- The host alone: it is how a new service of a browser would be learnt of.
    raise warning 'push service not supported: %',
      coalesce(substring(address from '^https://([A-Za-z0-9.-]{1,100})(?:/|$)'), 'unreadable');
    raise exception 'Unsupported push service' using errcode = '22023';
  end if;
  if register_push_device.language is null or register_push_device.language not in ('es', 'en') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  zone := private.push_zone(register_push_device.time_zone);
  wanted := coalesce(switches, '{}'::jsonb);
  perform private.push_check_changes(wanted, '{}'::text[]);

  perform pg_advisory_xact_lock(hashtextextended('push_endpoint:' || address, 264));
  perform pg_advisory_xact_lock(hashtextextended('push_account:' || viewer::text, 264));
  select * into d from private.push_devices x where x.endpoint = address for update;
  if d.id is null then
    insert into private.push_devices (user_id, session_id, endpoint, p256dh, auth, vapid_public, language,
        time_zone, turn_on, gift_on, next_on, join_on)
      values (viewer, signed_in, address, key_p256dh, key_auth, key_server, register_push_device.language, zone,
        coalesce((wanted ->> 'turn')::boolean, false), coalesce((wanted ->> 'gift')::boolean, false),
        coalesce((wanted ->> 'next')::boolean, false), coalesce((wanted ->> 'join')::boolean, false))
      returning * into d;
  elsif (d.p256dh, d.auth) is distinct from (key_p256dh, key_auth) then
    -- Knowing an address is not having the browser.
    raise exception 'Invalid subscription' using errcode = '22023';
  elsif d.user_id = viewer then
    update private.push_devices x set session_id = signed_in, vapid_public = key_server,
        language = register_push_device.language, time_zone = zone, failures = 0, seen_at = now()
      where x.id = d.id returning * into d;
  else
    -- Another account in the same browser: nothing of the former one stays.
    delete from private.push_outbox o where o.device_id = d.id;
    update private.push_devices x set user_id = viewer, session_id = signed_in, vapid_public = key_server,
        language = register_push_device.language, time_zone = zone, failures = 0, muted_until = null,
        on_screen_at = null, on_screen_until = null, last_sent_at = null, created_at = now(), seen_at = now(),
        turn_on = coalesce((wanted ->> 'turn')::boolean, false),
        gift_on = coalesce((wanted ->> 'gift')::boolean, false),
        next_on = coalesce((wanted ->> 'next')::boolean, false),
        join_on = coalesce((wanted ->> 'join')::boolean, false)
      where x.id = d.id returning * into d;
  end if;
  delete from private.push_devices x where x.id in (select y.id from private.push_devices y
    where y.user_id = viewer order by (y.id = d.id) desc, y.seen_at desc, y.id offset 10);
  return private.push_device_view(d);
end;
$fn$;

/** Only the keys present change: turn, gift, next, join, language, time_zone. */
create or replace function public.set_push_device(device uuid, changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := private.push_caller(); d private.push_devices;
begin
  if not private.push_open(viewer) then raise exception 'Closed' using errcode = 'P0001'; end if;
  d := private.push_own_device(device);
  perform private.push_check_changes(changes, array['language', 'time_zone']);
  update private.push_devices x set
      turn_on = coalesce((changes ->> 'turn')::boolean, x.turn_on),
      gift_on = coalesce((changes ->> 'gift')::boolean, x.gift_on),
      next_on = coalesce((changes ->> 'next')::boolean, x.next_on),
      join_on = coalesce((changes ->> 'join')::boolean, x.join_on),
      language = coalesce(changes ->> 'language', x.language),
      time_zone = case when changes ? 'time_zone' then private.push_zone(changes ->> 'time_zone') else x.time_zone end
    where x.id = d.id returning * into d;
  return private.push_device_view(d);
end;
$fn$;

/** Silence until 9:00 of the device, or its end, which lets go what was waiting for it. */
create or replace function public.mute_push_device(device uuid, muted boolean) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := private.push_caller(); d private.push_devices;
begin
  if not private.push_open(viewer) then raise exception 'Closed' using errcode = 'P0001'; end if;
  d := private.push_own_device(device);
  if muted is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  if not muted then
    update private.push_outbox o set not_before = now()
      where o.device_id = d.id and o.state = 'pending' and o.not_before = d.muted_until and o.not_before > now();
  end if;
  update private.push_devices x
      set muted_until = case when muted then private.push_mute_end(now(), x.time_zone) end
    where x.id = d.id returning * into d;
  return private.push_device_view(d);
end;
$fn$;

/** Also while closed: stopping is always possible. */
create or replace function public.remove_push_device(device uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
declare d private.push_devices := private.push_own_device(device);
begin
  delete from private.push_devices x where x.id = d.id;
end;
$fn$;

/** Rytta is in front, said on opening and every 30 seconds, or was until now. */
create or replace function public.push_presence(device uuid, on_screen boolean) returns void
language plpgsql security definer set search_path = '' as $fn$
declare d private.push_devices := private.push_own_device(device);
begin
  if on_screen is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  if on_screen then
    update private.push_devices x set on_screen_at = now(), on_screen_until = now() + interval '45 seconds'
      where x.id = d.id;
  elsif d.on_screen_until > now() then
    -- What came while it was in front has been seen; the rest may leave now.
    update private.push_outbox o set not_before = now()
      where o.device_id = d.id and o.state = 'pending' and o.not_before = d.on_screen_until;
    update private.push_devices x set on_screen_at = now(), on_screen_until = now() where x.id = d.id;
  end if;
end;
$fn$;

-- For the function that sends -------------------------------------------------------------------------

/** Leases what may leave now, turns first, for 30 seconds. Null: not the wake token. */
create or replace function public.push_claim(wake_token text, max_rows integer) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare r record; told jsonb; claimed jsonb := '[]'::jsonb;
  wanted integer := least(greatest(coalesce(max_rows, 20), 1), 50);
begin
  if not private.push_token_ok(push_claim.wake_token) then return null; end if;
  for r in select x.id from private.push_outbox x where x.state = 'pending' and x.not_before <= now()
      and (x.lease_until is null or x.lease_until < now())
      order by (x.kind <> 'turn'), x.not_before, x.id limit 500 for update skip locked loop
    told := private.push_check(r.id);
    if told is null then continue; end if;
    update private.push_outbox x set lease_until = now() + interval '30 seconds', attempts = x.attempts + 1
      where x.id = r.id;
    claimed := claimed || (select jsonb_build_object('id', o.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh,
        'auth', d.auth, 'language', d.language, 'kind', o.kind, 'facts', told,
        'campaign', jsonb_build_object('id', c.id, 'name', c.name, 'several', (select count(*) > 1
          from public.campaign_members m where m.user_id = d.user_id and m.active)),
        'ttl', greatest(1, floor(extract(epoch from o.expires_at - now()))::integer))
      from private.push_outbox o join private.push_devices d on d.id = o.device_id
        join public.campaigns c on c.id = o.campaign_id where o.id = r.id);
    exit when jsonb_array_length(claimed) >= wanted;
  end loop;
  return claimed;
end;
$fn$;

/** What became of the leased rows. An entry that names no leased row, or no outcome, changes nothing. */
create or replace function public.push_settle(wake_token text, results jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare r jsonb; o private.push_outbox; d private.push_devices; outcome text; again timestamptz;
  current_key text; refused integer := 0;
begin
  if not private.push_token_ok(push_settle.wake_token) or jsonb_typeof(results) is distinct from 'array' then
    return; end if;
  select s.vapid_public into current_key from private.push_settings s where s.id;
  for r in select value from jsonb_array_elements(results) order by value ->> 'id' limit 200 loop
    outcome := r ->> 'outcome';
    if coalesce(r ->> 'id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', true)
        or coalesce(outcome not in ('sent', 'gone', 'retry', 'refused', 'bad'), true) then continue; end if;
    select * into o from private.push_outbox x
      where x.id = (r ->> 'id')::uuid and x.state = 'pending' and x.lease_until is not null for update;
    if o.id is null then continue; end if;
    select * into d from private.push_devices x where x.id = o.device_id;
    if outcome = 'sent' then
      update private.push_outbox x set state = 'sent', settled_at = now(), lease_until = null where x.id = o.id;
      update private.push_devices x set failures = 0, last_sent_at = now() where x.id = d.id;
    elsif outcome = 'gone' or (outcome = 'refused' and d.vapid_public is distinct from current_key)
        or (outcome = 'bad' and d.failures >= 4) then
      delete from private.push_devices x where x.id = d.id;
    elsif outcome = 'retry' then
      again := now() + make_interval(secs => greatest(5 * 3 ^ (greatest(o.attempts, 1) - 1),
        case when jsonb_typeof(r -> 'retryAfter') = 'number'
          then least((r ->> 'retryAfter')::numeric, 86400) end)::double precision);
      if again >= o.expires_at or o.attempts >= 6 then
        update private.push_outbox x set state = 'dropped', reason = 'expired', settled_at = now(),
          lease_until = null where x.id = o.id;
      else
        update private.push_outbox x set not_before = again, lease_until = null where x.id = o.id;
      end if;
    else
      -- A signature refused, or a text that could not be composed, is our fault: it never counts
      -- against a device.
      update private.push_outbox x set state = 'dropped', reason = outcome, settled_at = now(),
        lease_until = null where x.id = o.id;
      if outcome = 'bad' then
        update private.push_devices x set failures = x.failures + 1 where x.id = d.id;
      else
        refused := refused + 1;
      end if;
    end if;
  end loop;
  if refused > 0 then
    raise warning 'notices dropped by a fault of ours, signature refused or text not composed: %', refused; end if;
end;
$fn$;

/** The signing pair, or null when there is none (or the token is wrong). Finding it writes its public
    half again, which a PRE refresh leaves empty. */
create or replace function public.push_sender_keys(wake_token text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare pair jsonb;
begin
  if not private.push_token_ok(push_sender_keys.wake_token) then return null; end if;
  pair := private.push_pair();
  if pair is not null then
    update private.push_settings s set vapid_public = pair ->> 'publicKey'
      where s.id and s.vapid_public is distinct from pair ->> 'publicKey';
  end if;
  return pair;
end;
$fn$;

/** Keeps the pair the function made, unless there is one; answers the one that is kept. */
-- The pair comes as a parameter: a call that waited 10 s would reach the slow query log with it.
create or replace function public.push_store_sender_keys(wake_token text, keys jsonb) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $fn$
declare pair jsonb; jwk jsonb := keys -> 'privateJwk'; half text;
begin
  if not private.push_token_ok(push_store_sender_keys.wake_token) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('private.push_vapid', 264));
  pair := private.push_pair();
  if pair is null then
    if coalesce(keys ->> 'publicKey' !~ '^[A-Za-z0-9_-]{87}$', true) then
      raise exception 'Invalid keys' using errcode = '22023'; end if;
    foreach half in array array['x', 'y', 'd'] loop
      if coalesce(jwk ->> half !~ '^[A-Za-z0-9_-]{43}$', true) then
        raise exception 'Invalid keys' using errcode = '22023'; end if;
    end loop;
    -- A public half of another private key would make every subscription useless.
    if jwk ->> 'crv' is distinct from 'P-256' or private.push_bytes(keys ->> 'publicKey') is distinct from
        decode('04', 'hex') || private.push_bytes(jwk ->> 'x') || private.push_bytes(jwk ->> 'y') then
      raise exception 'Invalid keys' using errcode = '22023'; end if;
    pair := jsonb_build_object('publicKey', keys ->> 'publicKey', 'privateJwk', jsonb_build_object('kty', 'EC',
      'crv', 'P-256', 'x', jwk ->> 'x', 'y', jwk ->> 'y', 'd', jwk ->> 'd'));
    perform vault.create_secret(pair::text, 'private.push_vapid', 'RYT-264: signs the notices of this environment');
  end if;
  update private.push_settings s set vapid_public = pair ->> 'publicKey'
    where s.id and s.vapid_public is distinct from pair ->> 'publicKey';
  return pair;
end;
$fn$;

revoke all on function private.push_open(uuid), private.push_wants(private.push_devices, text),
  private.push_caller(), private.push_session(uuid), private.push_own_device(uuid),
  private.push_device_view(private.push_devices), private.push_check_changes(jsonb, text[]),
  private.push_zone(text), private.push_mute_end(timestamptz, text), private.push_merge(jsonb, jsonb),
  private.push_wake(), private.push_over_limit(uuid, uuid), private.push_queue(uuid, uuid, text, text, uuid, jsonb, timestamptz, timestamptz),
  private.push_check(uuid), private.push_sweep(), private.push_token_ok(text), private.push_bytes(text),
  private.push_pair(), private.push_renew_keys()
  from public, anon, authenticated;
revoke all on function public.get_push_config(), public.register_push_device(jsonb, text, text, jsonb),
  public.set_push_device(uuid, jsonb), public.mute_push_device(uuid, boolean), public.remove_push_device(uuid),
  public.push_presence(uuid, boolean) from public, anon;
grant execute on function public.get_push_config(), public.register_push_device(jsonb, text, text, jsonb),
  public.set_push_device(uuid, jsonb), public.mute_push_device(uuid, boolean), public.remove_push_device(uuid),
  public.push_presence(uuid, boolean) to authenticated;
revoke all on function public.push_claim(text, integer), public.push_settle(text, jsonb),
  public.push_sender_keys(text), public.push_store_sender_keys(text, jsonb) from public, anon, authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_admin.etl_schema_only') is null
        or to_regclass('pre.campaign_members') is null
        or to_regclass('pre_private.quota_limits') is null
        or to_regprocedure('pre_private.quota_limit(text)') is null
        or to_regprocedure('mcp.oauth_client()') is null then
      raise exception 'Incomplete PRE prerequisites for the notices';
    end if;
    execute pre_admin.remap(ddl);
    -- PRE opens on apply; running the file again keeps the moment it opened.
    update pre_private.push_settings set open_from = now() where open_from = 'infinity';
  end if;
  execute ddl;
end;
$migration$;

-- Hosted projects have service_role; a local test database may not. It reaches the four functions of the
-- sender and nothing else of this file.
do $service$
declare env text; priv text; item text;
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then return; end if;
  foreach env in array array['public', 'pre'] loop
    priv := case env when 'public' then 'private' else 'pre_private' end;
    if to_regclass(priv || '.push_settings') is null then continue; end if;
    foreach item in array array['push_settings', 'push_devices', 'push_outbox'] loop
      execute format('revoke all on %I.%I from service_role', priv, item);
    end loop;
    for item in select p.oid::regprocedure::text from pg_proc p
        where p.pronamespace = to_regnamespace(priv) and p.proname like 'push!_%' escape '!' loop
      execute format('revoke all on function %s from service_role', item);
    end loop;
    foreach item in array array['get_push_config()', 'register_push_device(jsonb,text,text,jsonb)',
        'set_push_device(uuid,jsonb)', 'mute_push_device(uuid,boolean)', 'remove_push_device(uuid)',
        'push_presence(uuid,boolean)'] loop
      execute format('revoke all on function %I.%s from service_role', env, item);
    end loop;
    foreach item in array array['push_claim(text,integer)', 'push_settle(text,jsonb)', 'push_sender_keys(text)',
        'push_store_sender_keys(text,jsonb)'] loop
      execute format('grant execute on function %I.%s to service_role', env, item);
    end loop;
  end loop;
end;
$service$;

do $etl$
begin
  if to_regclass('pre_admin.etl_schema_only') is null then return; end if;
  insert into pre_admin.etl_schema_only (source_schema, source_table, reason) values
    ('private', 'push_devices', 'RYT-264: PRE must never be able to reach the phones of production'),
    ('private', 'push_outbox', 'RYT-264: notices for the devices that are not copied'),
    ('private', 'push_settings', 'RYT-264: PRE keeps its own gate, wake token and signing key')
    on conflict (source_schema, source_table) do nothing;
end;
$etl$;

-- A PRE refresh leaves PRE with a settings row of its own, open and with a new token. pre_admin.refresh is
-- patched in place before its final report, as 20270216120000_player_news.sql did.
do $refresh$
declare
  def text;
  anchor constant text := 'return jsonb_build_object(''dryRun'',false';
  step constant text := 'insert into pre_private.push_settings (id, open_from) values (true, now()) '
    'on conflict (id) do update set open_from = excluded.open_from;';
begin
  if to_regprocedure('pre_admin.refresh(boolean,boolean)') is null then return; end if;
  def := pg_get_functiondef('pre_admin.refresh(boolean,boolean)'::regprocedure);
  if strpos(def, 'pre_private.push_settings') > 0 then return; end if;
  if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'pre_admin.refresh changed: one final report expected'; end if;
  execute replace(def, anchor, step || chr(10) || '  ' || anchor);
end;
$refresh$;
