-- RYT-276, part 1 of 2: what fails on a person's phone reaches whoever runs Rytta (owner's decisions F1 to F7,
-- 28 December 2026; ADR 084). Account deletion, export and retention are in
-- 20270308130000_failure_reports_account_data.sql.
--
-- What.
--   - private.failures: one row for each different failure, private.failure_reports: one for each time it happened
--     (or for each problem somebody tells in their own words).
--   - For whoever it happens to, signed in or not: public.report_failure(report) -> {accepted}.
--   - For a super admin: admin_list_failures, admin_get_failure, admin_resolve_failure, admin_count_failures.
--   - For the function failure-mail (failure-mail-pre in PRE), with the wake token of the notices:
--     failure_mail_claim, failure_mail_settle. A mail names no person and no campaign.
--
-- What is kept. A closed list of kinds, devices and browsers, the address of the screen without its ids, the name of
-- the operation, the technical error, the build and the hour. The application says what it knows of an error in words
-- of its own; private.failure_clean takes out addresses and ids again. The only free text is what the person writes
-- about the failure, on purpose.
--
-- Actor matrix.
--   anon: report_failure only, without account or campaign; 60 an hour and the newest 1000 for everybody together.
--   Any account: report_failure, 40 a day and its newest 300; the account is auth.uid(), never another that the
--     report says, and the campaign stays only when they belong to it. Nothing can be read back.
--   OAuth token: 'Forbidden' everywhere.
--   Player, DM, outsider: 'Forbidden' from the admin functions. A DM does not see the failures of their table.
--   Super admin: reads all, marks as resolved. service_role: the two mail functions, and no table.
--
-- The same report sent twice counts once: its id is made on the device. A second time it may only bring the words
-- that the first one lacked.
--
-- Resolved. A failure marked as resolved opens again when it happens on a build newer than those it was seen on. One
-- of the server does not depend on the phone's build: it opens again when it happens after being resolved. A build
-- dated in the future proves nothing.
--
-- Junk. Whoever invents reports cannot fill the disk: the newest rows of each kind stay. Of the five mails a day, one
-- is for failures nobody signed in has had and two for those of one account alone, so it takes several accounts to use
-- them up; the panel shows every failure all the same.
--
-- Locks. The quota of the account, then the failure (both advisory, to the end of the transaction).
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists. PRE writes no mail unless
-- failure_settings.mail_on is set there. The three tables join pre_admin.etl_schema_only.
--
-- Nothing that exists changes, and the released web does not know these functions.
-- Recovery, in public and pre, after that of part 2. To stop it: revoke execute on report_failure from anon and
-- authenticated; the web keeps working. To undo: unschedule 'rytta-failure-mail', drop the seven public functions, the
-- private.failure_* functions and the three tables, their rows of etl_schema_only and the four quotas.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table if not exists private.failure_settings (
  id boolean primary key default true check (id),
  -- PRE is for trials: it writes to nobody unless asked.
  mail_on boolean not null default (strpos('private.failures', 'pre_') = 0)
);
alter table private.failure_settings enable row level security;
revoke all on private.failure_settings from public, anon, authenticated;
insert into private.failure_settings (id) values (true) on conflict (id) do nothing;
comment on table private.failure_settings is 'RYT-276: whether a new failure writes a mail (one row). Owner only.';

create table if not exists private.failures (
  id uuid primary key default gen_random_uuid(),
  signature text not null unique check (signature ~ '^[0-9a-f]{32}$'),
  kind text not null check (kind in ('crash', 'script', 'data', 'server', 'file', 'told')),
  place text not null check (place ~ '^/[a-z:/-]{0,100}$'),
  operation text check (operation ~ '^[a-z0-9_./:-]{1,80}$'),
  code text check (code ~ '^[A-Z0-9]{3,10}$'),
  first_at timestamptz not null,
  last_at timestamptz not null,
  resolved_at timestamptz,
  -- When the newest build it had been seen on was made (milliseconds): a later one opens it again.
  resolved_build bigint,
  mail_state text not null default 'pending' check (mail_state in ('pending', 'sent', 'skipped')),
  mail_asked_at timestamptz not null default now(),
  mail_attempts integer not null default 0,
  mail_lease timestamptz,
  mailed_at timestamptz,
  -- Whose share of the day's mails it took: 'open', 'several' or a digest of the account. Forgotten after the day.
  mail_share text
);
create index if not exists failures_open on private.failures (last_at desc) where resolved_at is null;
create index if not exists failures_mail on private.failures (mail_asked_at) where mail_state = 'pending';
alter table private.failures enable row level security;
revoke all on private.failures from public, anon, authenticated;
comment on table private.failures is
  'RYT-276: each different failure of the application, once. Super admins read it through admin_* functions.';

create table if not exists private.failure_reports (
  -- Made on the device.
  id uuid primary key,
  failure_id uuid not null references private.failures(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  happened_at timestamptz not null,
  received_at timestamptz not null default now(),
  build text not null check (build ~ '^[a-z0-9]{1,40}(-[a-z0-9]{1,12})?$'),
  device text not null check (device in ('iPhone', 'iPad', 'Android', 'Windows', 'Mac', 'Linux', 'Other')),
  browser text not null check (browser in ('Safari', 'Chrome', 'Edge', 'Firefox', 'Samsung', 'Other')),
  installed boolean not null default false,
  error text check (char_length(error) <= 300),
  trace text check (char_length(trace) <= 2500),
  note text check (char_length(note) between 1 and 1000)
);
create index if not exists failure_reports_failure on private.failure_reports (failure_id, received_at desc);
create index if not exists failure_reports_user on private.failure_reports (user_id, received_at desc);
create index if not exists failure_reports_campaign on private.failure_reports (campaign_id);
create index if not exists failure_reports_received on private.failure_reports (received_at);
alter table private.failure_reports enable row level security;
revoke all on private.failure_reports from public, anon, authenticated;
comment on table private.failure_reports is
  'RYT-276: each time a failure happened, for 90 days, and the words of whoever told it. No game content.';

insert into private.quota_limits (quota, max_count) values ('failure_reports_per_day', 40),
    ('open_failure_reports_per_hour', 60), ('failure_reports_kept', 300), ('open_failure_reports_kept', 1000)
  on conflict (quota) do nothing;

/** When a build was made: its id ends in the milliseconds in base 36 (vite.config.ts). 0 when it does not say, or
    says a day that has not come. */
create or replace function private.failure_build_time(build text) returns bigint
language plpgsql stable set search_path = '' as $fn$
declare tail text := substring(build from '-([0-9a-z]{8,9})$'); made bigint := 0; letter text;
begin
  if tail is null then return 0; end if;
  foreach letter in array string_to_array(tail, null) loop
    made := made * 36 + strpos('0123456789abcdefghijklmnopqrstuvwxyz', letter) - 1;
  end loop;
  return case when made > extract(epoch from now() + interval '1 hour') * 1000 then 0 else made end;
end;
$fn$;

/** A technical text without addresses or ids, in plain letters and cut to size. Null when nothing is left. */
create or replace function private.failure_clean(value text, longest integer) returns text
language sql immutable set search_path = '' as $fn$
  select nullif(left(btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(value, ''),
    '[^[:space:]@]+@[^[:space:]@]+', '(address)', 'g'),
    '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', ':id', 'gi'),
    '[^\x20-\x7e\x0a]+', ' ', 'g')), longest), '');
$fn$;

/** How many reports an account has sent since then; null: everybody signed out together. */
create or replace function private.failure_count(viewer uuid, since timestamptz) returns bigint
language sql stable security definer set search_path = '' as $fn$
  select count(*) from private.failure_reports r
    where r.user_id is not distinct from viewer and r.received_at > since;
$fn$;

/** Asks the mail function to look. It leaves after the commit and never raises: the timer asks again. */
create or replace function private.failure_mail_wake() returns boolean
language plpgsql security definer set search_path = '' as $fn$
declare s private.push_settings; failed text;
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return false; end if;
  if not exists (select 1 from private.failure_settings x where x.id and x.mail_on) then return false; end if;
  select * into s from private.push_settings x where x.id;
  if s.id is null then return false; end if;
  perform net.http_post(
    url := s.functions_url || case when strpos('private.failures', 'pre_') = 1 then 'failure-mail-pre'
      else 'failure-mail' end,
    body := '{}'::jsonb, params := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-rytta-push', s.wake_token),
    timeout_milliseconds := 10000);
  return true;
exception when others then
  get stacked diagnostics failed = returned_sqlstate;
  raise warning 'failure mail not woken: %', failed;
  return false;
end;
$fn$;

/** For the timer: only while a mail waits. */
create or replace function private.failure_mail_tick() returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if exists (select 1 from private.failures f where f.mail_state = 'pending' and f.mail_attempts < 5
      and f.mail_asked_at > now() - interval '1 day' and (f.mail_lease is null or f.mail_lease < now())) then
    perform private.failure_mail_wake(); end if;
end;
$fn$;

/**
 * One failure, or a problem somebody tells. {accepted}: false when the limit is reached, and then the device
 * forgets it; null when it is of another account, and then it waits. A report that is not one is 'Invalid request'.
 */
create or replace function public.report_failure(report jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  uuid_shape constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  ident uuid; campaign uuid; at timestamptz; words text; known private.failure_reports; f private.failures;
  mark text; made bigint; rate text; since timestamptz;
begin
  if mcp.oauth_client() is not null then raise exception 'Forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(report) is distinct from 'object' or pg_column_size(report) > 24000
      or coalesce(report ->> 'id' !~ uuid_shape, true)
      or coalesce(report ->> 'at' !~ '^[0-9]{13}$', true)
      or coalesce(report ->> 'kind' not in ('crash', 'script', 'data', 'server', 'file', 'told'), true)
      or coalesce(report ->> 'place' !~ '^/[a-z:/-]{0,100}$', true)
      or report ->> 'operation' !~ '^[a-z0-9_./:-]{1,80}$'
      or report ->> 'code' !~ '^[A-Z0-9]{3,10}$'
      or char_length(report ->> 'cause') > 160
      or coalesce(report ->> 'build' !~ '^[a-z0-9]{1,40}(-[a-z0-9]{1,12})?$', true)
      or coalesce(report ->> 'device' not in ('iPhone', 'iPad', 'Android', 'Windows', 'Mac', 'Linux', 'Other'), true)
      or coalesce(report ->> 'browser' not in ('Safari', 'Chrome', 'Edge', 'Firefox', 'Samsung', 'Other'), true)
      then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  -- It is of the account it says, or of nobody. Of another than the one signed in, it waits for its own: null.
  if report ->> 'by' is null then viewer := null;
  elsif report ->> 'by' is distinct from viewer::text then return jsonb_build_object('accepted', null); end if;
  -- What somebody writes keeps its lines, and is theirs: only its length is touched.
  words := nullif(left(btrim(coalesce(report ->> 'note', '')), 1000), '');
  if report ->> 'kind' = 'told' and (viewer is null or words is null) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  ident := (report ->> 'id')::uuid;
  at := least(now(), greatest(to_timestamp((report ->> 'at')::bigint / 1000.0), now() - interval '7 days'));

  rate := case when viewer is null then 'open_failure_reports_per_hour' else 'failure_reports_per_day' end;
  since := now() - case when viewer is null then interval '1 hour' else interval '1 day' end;
  -- What will change nothing does not wait for the others in line: one that is there and gets no words, or one over
  -- the limit already.
  select * into known from private.failure_reports r where r.id = ident;
  if known.id is not null and (words is null or known.note is not null
      or known.user_id is distinct from viewer) then
    return jsonb_build_object('accepted', true); end if;
  if known.id is null and private.failure_count(viewer, since) >= private.quota_limit(rate) then
    return jsonb_build_object('accepted', false); end if;
  perform private.quota_lock(rate, viewer);
  select * into known from private.failure_reports r where r.id = ident;
  if known.id is not null then
    if known.note is null and words is not null and known.user_id is not distinct from viewer
        and known.received_at > now() - interval '7 days' then
      update private.failure_reports r set note = words where r.id = ident; end if;
    return jsonb_build_object('accepted', true);
  end if;
  if private.failure_count(viewer, since) >= private.quota_limit(rate) then
    return jsonb_build_object('accepted', false); end if;
  if viewer is not null and report ->> 'campaign' ~ uuid_shape
      and private.is_campaign_member((report ->> 'campaign')::uuid) then
    campaign := (report ->> 'campaign')::uuid; end if;

  mark := md5(case when report ->> 'kind' = 'told' then 'told|' || ident::text
    else concat_ws('|', report ->> 'kind', report ->> 'place', coalesce(report ->> 'operation', ''),
      coalesce(report ->> 'code', ''), coalesce(report ->> 'cause', '')) end);
  perform pg_advisory_xact_lock(hashtextextended('failure:' || mark, 276));
  made := private.failure_build_time(report ->> 'build');
  select * into f from private.failures x where x.signature = mark for update;
  if f.id is null then
    insert into private.failures (signature, kind, place, operation, code, first_at, last_at)
      values (mark, report ->> 'kind', report ->> 'place', report ->> 'operation', report ->> 'code', at, at)
      returning * into f;
  else
    update private.failures x set first_at = least(x.first_at, at), last_at = greatest(x.last_at, at)
      where x.id = f.id;
    if f.resolved_at is not null and at > f.resolved_at
        and (f.kind = 'server' or made > coalesce(f.resolved_build, 0)) then
      update private.failures x set resolved_at = null, resolved_build = null, mail_state = 'pending',
          mail_asked_at = now(), mail_attempts = 0, mail_lease = null
        where x.id = f.id returning * into f;
    end if;
    -- One that never stops does not hide the rest: the newest 500 stay. By this clock, never by the device's.
    delete from private.failure_reports r where r.id in (select y.id from private.failure_reports y
      where y.failure_id = f.id order by y.received_at desc, y.id offset 499);
  end if;
  -- Nor does whoever invents one after another fill the disk.
  delete from private.failure_reports r where r.id in (select y.id from private.failure_reports y
    where y.user_id is not distinct from viewer order by y.received_at desc, y.id
    offset private.quota_limit(case when viewer is null then 'open_failure_reports_kept'
      else 'failure_reports_kept' end) - 1);
  insert into private.failure_reports (id, failure_id, user_id, campaign_id, happened_at, build, device, browser,
      installed, error, trace, note)
    values (ident, f.id, viewer, campaign, at, report ->> 'build', report ->> 'device', report ->> 'browser',
      coalesce(report ->> 'installed' = 'true', false), private.failure_clean(report ->> 'error', 300),
      private.failure_clean(report ->> 'trace', 2500), words);
  if f.mail_state = 'pending' and f.mail_attempts = 0 then perform private.failure_mail_wake(); end if;
  return jsonb_build_object('accepted', true);
end;
$fn$;

-- For whoever runs Rytta -------------------------------------------------------------------------------

create or replace function private.failure_admin() returns void
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if mcp.oauth_client() is not null then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform private.admin_require();
end;
$fn$;

/** Open ones first, the latest at the top: how many times, to how many people and the last three names. Of more than
    200, those that somebody signed in has had are the ones that show. */
create or replace function public.admin_list_failures() returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  perform private.failure_admin();
  return coalesce((select jsonb_agg(x.j order by x.open desc, x.last_at desc, x.id) from (
    select f.id, f.resolved_at is null as open, f.last_at, jsonb_build_object('id', f.id, 'kind', f.kind,
        'place', f.place, 'operation', f.operation, 'code', f.code, 'last_at', f.last_at,
        'resolved_at', f.resolved_at, 'times', seen.times, 'people', seen.people,
        'names', coalesce((select jsonb_agg(n.username order by n.at desc, n.username) from (
            select p.username, max(r.happened_at) at from private.failure_reports r
              join public.profiles p on p.user_id = r.user_id
             where r.failure_id = f.id and p.username is not null
             group by p.username order by 2 desc, 1 limit 3) n), '[]'::jsonb),
        'note', case when f.kind = 'told' then (select r.note from private.failure_reports r
          where r.failure_id = f.id limit 1) end) j
      from private.failures f cross join lateral (
        select count(*)::int times, count(distinct r.user_id)::int people
          from private.failure_reports r where r.failure_id = f.id) seen
     where seen.times > 0
     order by 2 desc, seen.people > 0 desc, f.last_at desc, f.id limit 200) x), '[]'::jsonb);
end;
$fn$;

create or replace function public.admin_get_failure(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare f private.failures; latest private.failure_reports;
begin
  perform private.failure_admin();
  select * into f from private.failures x where x.id = target;
  select * into latest from private.failure_reports r where r.failure_id = target
    order by r.happened_at desc, r.id limit 1;
  if f.id is null or latest.id is null then raise exception 'Failure not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', f.id, 'kind', f.kind, 'place', f.place, 'operation', f.operation, 'code', f.code,
    'first_at', f.first_at, 'last_at', f.last_at, 'resolved_at', f.resolved_at,
    'build', latest.build, 'error', latest.error, 'trace', latest.trace,
    'times', (select count(*)::int from private.failure_reports r where r.failure_id = f.id),
    'people', coalesce((select jsonb_agg(jsonb_build_object('name', x.username, 'account', x.account,
          'times', x.times) order by x.times desc, x.username) from (
        select r.user_id, p.username, r.user_id is not null as account, count(*)::int times
          from private.failure_reports r left join public.profiles p on p.user_id = r.user_id
         where r.failure_id = f.id group by r.user_id, p.username order by 4 desc, 2 limit 20) x), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(x.name order by x.name) from (
        select distinct c.id, c.name from private.failure_reports r join public.campaigns c on c.id = r.campaign_id
         where r.failure_id = f.id order by c.name limit 20) x), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('device', x.device, 'browser', x.browser,
          'installed', x.installed) order by x.times desc, x.device, x.browser) from (
        select r.device, r.browser, r.installed, count(*) times from private.failure_reports r
         where r.failure_id = f.id group by 1, 2, 3 order by 4 desc, 1, 2 limit 8) x), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('note', x.note, 'name', x.username,
          'account', x.account, 'at', x.happened_at) order by x.happened_at desc) from (
        select r.note, p.username, r.user_id is not null as account, r.happened_at from private.failure_reports r
          left join public.profiles p on p.user_id = r.user_id
         where r.failure_id = f.id and r.note is not null
         order by r.happened_at desc limit 20) x), '[]'::jsonb));
end;
$fn$;

create or replace function public.admin_resolve_failure(target uuid, resolved boolean) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.failure_admin();
  if target is null or admin_resolve_failure.resolved is null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  update private.failures f set
      resolved_at = case when admin_resolve_failure.resolved then coalesce(f.resolved_at, now()) end,
      resolved_build = case when admin_resolve_failure.resolved then (select max(private.failure_build_time(r.build))
        from private.failure_reports r where r.failure_id = f.id) end,
      mail_state = case when f.mail_state = 'pending' then 'skipped' else f.mail_state end
    where f.id = target;
  if not found then raise exception 'Failure not found' using errcode = 'P0002'; end if;
end;
$fn$;

create or replace function public.admin_count_failures() returns integer
language plpgsql stable security definer set search_path = '' as $fn$
begin
  perform private.failure_admin();
  return (select count(*)::int from private.failures f where f.resolved_at is null
    and exists (select 1 from private.failure_reports r where r.failure_id = f.id));
end;
$fn$;

-- For the function that writes the mail ----------------------------------------------------------------

/** Whose a failure is, for the share of the mails: nobody's ('open'), of 'several', or a digest of the one account. */
create or replace function private.failure_mail_share(target uuid) returns text
language sql stable security definer set search_path = '' as $fn$
  select case count(distinct r.user_id) when 0 then 'open' when 1 then md5(max(r.user_id::text)) else 'several' end
    from private.failure_reports r where r.failure_id = target;
$fn$;

/** Leases what has to be written, five a day at most, and to whom. Null: not the wake token. */
create or replace function public.failure_mail_claim(wake_token text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare r record; items jsonb := '[]'::jsonb; share text; today text[];
begin
  if not private.push_token_ok(failure_mail_claim.wake_token) then return null; end if;
  -- Two runs at once would each see room for five.
  perform pg_advisory_xact_lock(hashtextextended('failure_mail', 276));
  update private.failures f set mail_state = 'skipped' where f.mail_state = 'pending'
    and (f.mail_attempts >= 5 or f.mail_asked_at <= now() - interval '1 day');
  if not exists (select 1 from private.failure_settings s where s.id and s.mail_on) then
    return jsonb_build_object('to', '[]'::jsonb, 'items', '[]'::jsonb); end if;
  update private.failures f set mail_share = null where f.mail_share is not null
    and coalesce(f.mailed_at, f.mail_asked_at) <= now() - interval '1 day';
  today := coalesce((select array_agg(coalesce(f.mail_share, 'several')) from private.failures f
    where f.mailed_at > now() - interval '1 day' or (f.mail_state = 'pending' and f.mail_lease > now())), '{}');
  for r in select f.id, f.kind, f.place from private.failures f where f.mail_state = 'pending'
      and (f.mail_lease is null or f.mail_lease <= now()) and exists (select 1 from private.failure_reports x
        where x.failure_id = f.id)
      order by private.failure_mail_share(f.id) = 'open', f.mail_asked_at, f.id limit 500
      for update of f skip locked loop
    exit when cardinality(today) >= 5;
    share := private.failure_mail_share(r.id);
    if share <> 'several' and cardinality(array_positions(today, share))
        >= (case share when 'open' then 1 else 2 end) then continue; end if;
    today := today || share;
    update private.failures f set mail_lease = now() + interval '1 minute', mail_attempts = f.mail_attempts + 1,
        mail_share = share
      where f.id = r.id;
    items := items || (select jsonb_build_array(jsonb_build_object('id', r.id, 'kind', r.kind, 'place', r.place,
        'device', x.device, 'browser', x.browser, 'build', x.build, 'at', x.happened_at))
      from private.failure_reports x where x.failure_id = r.id order by x.happened_at desc, x.id limit 1);
  end loop;
  return jsonb_build_object('items', items, 'to', coalesce((select jsonb_agg(a.email order by a.email) from (
    select u.email from private.super_admins s join auth.users u on u.id = s.user_id
     where u.email is not null and u.email_confirmed_at is not null order by u.email limit 5) a), '[]'::jsonb));
end;
$fn$;

/** What became of each: [{id, sent}]. One that did not leave waits for the timer. */
create or replace function public.failure_mail_settle(wake_token text, results jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if not private.push_token_ok(failure_mail_settle.wake_token) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(results) is distinct from 'array' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  update private.failures f set mail_lease = null,
      mail_state = case when x.sent then 'sent' else f.mail_state end,
      mailed_at = case when x.sent then now() else f.mailed_at end
    from jsonb_to_recordset(results) x(id uuid, sent boolean)
    where f.id = x.id and f.mail_state = 'pending' and f.mail_lease is not null;
end;
$fn$;

revoke all on function private.failure_build_time(text), private.failure_clean(text, integer),
  private.failure_count(uuid, timestamptz), private.failure_mail_share(uuid),
  private.failure_mail_wake(), private.failure_mail_tick(), private.failure_admin()
  from public, anon, authenticated;
revoke all on function public.report_failure(jsonb), public.admin_list_failures(), public.admin_get_failure(uuid),
  public.admin_resolve_failure(uuid, boolean), public.admin_count_failures(), public.failure_mail_claim(text),
  public.failure_mail_settle(text, jsonb) from public, anon, authenticated;
grant execute on function public.report_failure(jsonb) to anon, authenticated;
grant execute on function public.admin_list_failures(), public.admin_get_failure(uuid),
  public.admin_resolve_failure(uuid, boolean), public.admin_count_failures() to authenticated;
$ddl$;
begin
  if to_regprocedure('mcp.oauth_client()') is null or to_regprocedure('private.admin_require()') is null
      or to_regprocedure('private.push_token_ok(text)') is null
      or to_regprocedure('private.quota_lock(text,uuid)') is null then
    raise exception 'Incomplete prerequisites for the failure reports'; end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_admin.etl_schema_only') is null
        or to_regclass('pre.profiles') is null
        or to_regclass('pre_private.push_settings') is null
        or to_regclass('pre_private.super_admins') is null
        or to_regprocedure('pre_private.push_token_ok(text)') is null
        or to_regprocedure('pre_private.admin_require()') is null
        or to_regprocedure('pre_private.is_campaign_member(uuid)') is null
        or to_regprocedure('pre_private.quota_lock(text,uuid)') is null then
      raise exception 'Incomplete PRE prerequisites for the failure reports';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

do $service$
declare env text; helper text; item text;
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then return; end if;
  foreach env in array array['public', 'pre'] loop
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    if to_regclass(helper || '.failures') is null then continue; end if;
    foreach item in array array['failure_settings', 'failures', 'failure_reports'] loop
      execute format('revoke all on %I.%I from service_role', helper, item);
    end loop;
    for item in select p.oid::regprocedure::text from pg_proc p
        where p.pronamespace = to_regnamespace(helper) and p.proname like 'failure!_%' escape '!' loop
      execute format('revoke all on function %s from service_role', item);
    end loop;
    execute format('revoke all on function %1$I.report_failure(jsonb), %1$I.admin_list_failures(), '
      '%1$I.admin_get_failure(uuid), %1$I.admin_resolve_failure(uuid, boolean), %1$I.admin_count_failures() '
      'from service_role', env);
    execute format('grant execute on function %1$I.failure_mail_claim(text), '
      '%1$I.failure_mail_settle(text, jsonb) to service_role', env);
  end loop;
end;
$service$;

do $etl$
begin
  if to_regclass('pre_admin.etl_schema_only') is null then return; end if;
  insert into pre_admin.etl_schema_only (source_schema, source_table, reason) values
    ('private', 'failure_settings', 'RYT-276: PRE writes no mail'),
    ('private', 'failures', 'RYT-276: production''s own failures'),
    ('private', 'failure_reports', 'RYT-276: who a failure happened to is personal')
    on conflict (source_schema, source_table) do nothing;
end;
$etl$;

-- One job for both environments; a fault in one never stops the other. Running it again replaces it.
do $schedule$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  create extension if not exists pg_cron;
  perform cron.schedule('rytta-failure-mail', '*/15 * * * *', $job$do $run$
declare failed text;
begin
  begin
    perform private.failure_mail_tick();
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'failure mail tick failed: %', failed;
  end;
  begin
    if to_regprocedure('pre_private.failure_mail_tick()') is not null then
      execute 'select pre_private.failure_mail_tick()';
    end if;
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'failure mail tick of PRE failed: %', failed;
  end;
end
$run$$job$);
end
$schedule$;

notify pgrst, 'reload schema';
