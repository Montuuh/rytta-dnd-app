-- RYT-190: AI core ledger, campaign access, caps and kill switch (ADR 062).
--
-- What. The server functions ai (public) and ai-pre (pre) call a model provider for the assistants.
-- This migration holds everything they need to decide whether a request may run and what it cost:
--   - private.ai_budget: one row with the kill switch (enabled), the monthly cap for the whole
--     environment, the default monthly cap per campaign, the monthly Oracle cap per Player and
--     campaign, and the requests per minute per account.
--   - private.ai_prices: per tier (fast, standard, deep) the provider model, an optional refusal
--     fallback model, the USD prices per million tokens and the output token ceiling. Rows are
--     entered per environment by the owner, never from the repository, so the browser and the
--     repository never carry a model id.
--   - private.ai_access: the campaigns a super admin enabled, the assistants enabled there and an
--     optional campaign cap that replaces the default. No row means no AI in that campaign.
--   - public.ai_requests: one row per request id (the idempotency key) with account, campaign,
--     assistant, tier, state, token counts, reserved and real cost. It never stores prompt text.
--   - private.ai_results: the validated result of a settled request for one hour, so a repeated
--     request id returns the first result without a second provider call. Oracle answers are
--     never kept.
-- Spend is the sum of ai_requests in the month (UTC): the real cost of finished rows plus the
-- reserved maximum of open ones, so the panel and the caps read the same number.
--
-- Flow. The function verifies the caller's session, then calls ai_reserve with the account id it
-- verified. ai_reserve serializes on an advisory lock, expires reservations older than ten minutes
-- (charging their reserved maximum, since their real use is unknown), and refuses with:
--   Forbidden (42501): unknown account; health from a non super admin or with a campaign; any
--     other assistant without a campaign, from an account that is neither a member nor holding
--     admin access, a Player asking for forge or importer, a campaign without an access row or
--     without that assistant enabled; a repeated request id from another account.
--   ai_disabled: the kill switch is off. ai_unconfigured: the tier has no price row.
--   ai_rate: the account made requests_per_minute requests in the last minute.
--   ai_budget: the reserved maximum would pass the monthly, campaign or Player Oracle cap.
-- The maximum is computed here from the prices (input at the dearer of plain and cache-write
-- input, plus the output ceiling); the function cannot declare it. ai_settle computes the real
-- cost from token counts and the stored prices, settles once (a repeat returns the first
-- settlement) and may store the result. Only service_role executes ai_reserve and ai_settle: the
-- function holds that key server side; the browser never does.
--
-- Administration (super admins only, through private.admin_require): admin_ai_overview,
-- admin_ai_set_access, admin_ai_set_budget. Access and budget changes are written to
-- private.admin_audit. Members read their own state with ai_my_status; a DM reads the campaign's
-- month total there, never other members' rows. Nothing returned to an authenticated caller
-- contains a model id or the price table (a member's own rows carry their tokens and cost).
--
-- Actor matrix. anon: no grant on any table or function. Outsider, Player of another campaign,
-- DM of another campaign: ai_my_status refuses, ai_requests rows of the campaign are not readable,
-- admin RPCs refuse. Player: own rows only, ai_my_status for their campaign. DM: own rows and the
-- campaign total. Super admin: the admin RPCs. service_role: ai_reserve and ai_settle.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
-- private.ai_environment() returns the text 'public.', which the remap (here and in every PRE
-- refresh, which recreates functions from public) turns into 'pre.'. With it PRE holds itself to
-- 10 USD a month and per campaign whatever its budget row says, and honours only access rows
-- granted in PRE: a refresh copies the production rows (granted_in 'public.'), which PRE ignores.
-- The advisory lock key is derived from it too, so PRE and production never wait on each other.
-- A replayed request id returns its stored result before the current access checks: it is the
-- caller's own result, kept for one hour at most.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** 'public.' in production; the PRE remap rewrites the literal to 'pre.'. Compare only with 'pre.'. */
create or replace function private.ai_environment() returns text
language sql immutable set search_path = '' as $fn$
  select 'public.'::text;
$fn$;
revoke all on function private.ai_environment() from public, anon, authenticated;

create table if not exists private.ai_budget (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  monthly_cap_usd numeric(10,2) not null default 90 check (monthly_cap_usd between 0 and 1000),
  campaign_cap_usd numeric(10,2) not null default 30 check (campaign_cap_usd between 0 and 1000),
  player_oracle_cap_usd numeric(10,2) not null default 2 check (player_oracle_cap_usd between 0 and 100),
  requests_per_minute integer not null default 10 check (requests_per_minute between 1 and 120),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
insert into private.ai_budget (id) values (true) on conflict (id) do nothing;
create index if not exists ai_budget_updated_by on private.ai_budget (updated_by);
alter table private.ai_budget enable row level security;
revoke all on private.ai_budget from public, anon, authenticated;

create table if not exists private.ai_prices (
  tier text primary key check (tier in ('fast', 'standard', 'deep')),
  model text not null check (char_length(model) between 1 and 100),
  fallback_model text check (fallback_model is null or char_length(fallback_model) between 1 and 100),
  input_usd_per_mtok numeric(10,4) not null check (input_usd_per_mtok >= 0),
  output_usd_per_mtok numeric(10,4) not null check (output_usd_per_mtok >= 0),
  cache_write_usd_per_mtok numeric(10,4) not null check (cache_write_usd_per_mtok >= 0),
  cache_read_usd_per_mtok numeric(10,4) not null check (cache_read_usd_per_mtok >= 0),
  max_output_tokens integer not null check (max_output_tokens between 1 and 128000),
  updated_at timestamptz not null default now()
);
alter table private.ai_prices enable row level security;
revoke all on private.ai_prices from public, anon, authenticated;

create table if not exists private.ai_access (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  assistants text[] not null check (cardinality(assistants) between 1 and 3
    and assistants <@ array['forge', 'importer', 'oracle']::text[]),
  monthly_cap_usd numeric(10,2) check (monthly_cap_usd is null or monthly_cap_usd between 0 and 1000),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  granted_in text not null default private.ai_environment()
);
create index if not exists ai_access_granted_by on private.ai_access (granted_by);
alter table private.ai_access enable row level security;
revoke all on private.ai_access from public, anon, authenticated;

create table if not exists public.ai_requests (
  id uuid primary key,
  user_id uuid references auth.users(id) on delete set null,
  campaign_id uuid references public.campaigns(id) on delete set null,
  assistant text not null check (assistant in ('health', 'forge', 'importer', 'oracle')),
  tier text not null check (tier in ('fast', 'standard', 'deep')),
  role text not null check (role in ('admin', 'dm', 'player')),
  state text not null default 'reserved' check (state in ('reserved', 'settled', 'failed', 'expired')),
  reserved_usd numeric(12,6) not null check (reserved_usd >= 0),
  cost_usd numeric(12,6) not null default 0 check (cost_usd >= 0),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  error text check (error is null or char_length(error) <= 64),
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index if not exists ai_requests_created on public.ai_requests (created_at);
create index if not exists ai_requests_user_created on public.ai_requests (user_id, created_at);
create index if not exists ai_requests_campaign_created on public.ai_requests (campaign_id, created_at);
create index if not exists ai_requests_open on public.ai_requests (created_at) where state = 'reserved';
alter table public.ai_requests enable row level security;
revoke all on public.ai_requests from public, anon, authenticated;
grant select on public.ai_requests to authenticated;
drop policy if exists ai_requests_read on public.ai_requests;
create policy ai_requests_read on public.ai_requests for select to authenticated using (
  user_id = (select auth.uid()));

create table if not exists private.ai_results (
  request_id uuid primary key references public.ai_requests(id) on delete cascade,
  result jsonb not null check (pg_column_size(result) <= 262144),
  expires_at timestamptz not null
);
create index if not exists ai_results_expires on private.ai_results (expires_at);
alter table private.ai_results enable row level security;
revoke all on private.ai_results from public, anon, authenticated;

alter table private.admin_audit drop constraint if exists admin_audit_action_check;
alter table private.admin_audit add constraint admin_audit_action_check check (action in
  ('enter', 'exit', 'favourite', 'unfavourite', 'account_lookup', 'ai_access', 'ai_budget'));

create or replace function private.ai_month_start() returns timestamptz
language sql stable set search_path = '' as $fn$
  select (date_trunc('month', now() at time zone 'utc')) at time zone 'utc';
$fn$;

/** What a request counts against the caps: its reserved maximum while open, its real cost after. */
create or replace function private.ai_charged(state text, reserved_usd numeric, cost_usd numeric)
returns numeric language sql immutable set search_path = '' as $fn$
  select case when state = 'reserved' then reserved_usd else cost_usd end;
$fn$;

/** The role of an account in a campaign for the assistants: dm (member or open admin access), player or null. */
create or replace function private.ai_role(target_campaign uuid, account uuid) returns text
language sql stable security definer set search_path = '' as $fn$
  select case
    when exists (select 1 from public.campaign_members m where m.campaign_id = target_campaign
        and m.user_id = account and m.active and m.role = 'dm') then 'dm'
    when exists (select 1 from private.admin_campaign_access a
        join private.super_admins s on s.user_id = a.user_id
        where a.campaign_id = target_campaign and a.user_id = account
          and a.ended_at is null and a.expires_at > now()) then 'dm'
    when exists (select 1 from public.campaign_members m where m.campaign_id = target_campaign
        and m.user_id = account and m.active and m.role = 'player') then 'player'
  end;
$fn$;

/** A cap as the environment applies it: PRE never allows more than 10 USD. */
create or replace function private.ai_cap(cap numeric) returns numeric
language sql immutable set search_path = '' as $fn$
  select case when private.ai_environment() = 'pre.' then least(cap, 10) else cap end;
$fn$;

revoke all on function private.ai_month_start(), private.ai_charged(text, numeric, numeric),
  private.ai_role(uuid, uuid), private.ai_cap(numeric) from public, anon, authenticated;

create or replace function public.ai_reserve(p_request uuid, p_user uuid, p_campaign uuid,
  p_assistant text, p_tier text, p_input_tokens integer, p_max_output_tokens integer)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  b private.ai_budget; p private.ai_prices; acc private.ai_access; existing public.ai_requests;
  who text; out_tokens integer; bound numeric; spent numeric;
  month_start timestamptz := private.ai_month_start();
begin
  if p_request is null or p_user is null or p_assistant is null or p_tier is null
      or p_input_tokens is null or p_input_tokens not between 1 and 1000000
      or (p_max_output_tokens is not null and p_max_output_tokens < 1) then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  select * into existing from public.ai_requests r where r.id = p_request;
  if found then
    if existing.user_id is distinct from p_user then
      raise exception 'Forbidden' using errcode = '42501'; end if;
    return jsonb_build_object('status', 'replay', 'state', existing.state,
      'cost_usd', existing.cost_usd,
      'result', (select x.result from private.ai_results x
                  where x.request_id = p_request and x.expires_at > now()));
  end if;

  if not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if p_assistant = 'health' then
    if p_campaign is not null
        or not exists (select 1 from private.super_admins s where s.user_id = p_user) then
      raise exception 'Forbidden' using errcode = '42501'; end if;
    who := 'admin';
  elsif p_assistant in ('forge', 'importer', 'oracle') then
    if p_campaign is null then raise exception 'Forbidden' using errcode = '42501'; end if;
    who := private.ai_role(p_campaign, p_user);
    if who is null or (p_assistant <> 'oracle' and who <> 'dm') then
      raise exception 'Forbidden' using errcode = '42501'; end if;
    select * into acc from private.ai_access a where a.campaign_id = p_campaign;
    if not found or acc.granted_in <> private.ai_environment()
        or not (p_assistant = any(acc.assistants)) then
      raise exception 'Forbidden' using errcode = '42501'; end if;
  else
    raise exception 'Invalid request' using errcode = '22023';
  end if;

  -- Serializes the cap checks of this environment, after the caller is known to be allowed.
  perform pg_advisory_xact_lock(172017, hashtext(private.ai_environment()));
  update public.ai_requests r set state = 'expired', cost_usd = r.reserved_usd, error = 'expired',
      settled_at = now()
   where r.state = 'reserved' and r.created_at < now() - interval '10 minutes';
  delete from private.ai_results x where x.expires_at <= now();

  select * into b from private.ai_budget where id;
  if not found or not b.enabled then raise exception 'ai_disabled'; end if;
  select * into p from private.ai_prices x where x.tier = p_tier;
  if not found then raise exception 'ai_unconfigured'; end if;

  out_tokens := least(coalesce(p_max_output_tokens, p.max_output_tokens), p.max_output_tokens);
  -- A refusal served by the fallback model bills two attempts.
  bound := round((p_input_tokens * greatest(p.input_usd_per_mtok, p.cache_write_usd_per_mtok)
    + out_tokens * p.output_usd_per_mtok) / 1000000
    * case when p.fallback_model is null then 1 else 2 end, 6);

  if (select count(*) from public.ai_requests r where r.user_id = p_user
        and r.created_at > now() - interval '1 minute') >= b.requests_per_minute then
    raise exception 'ai_rate'; end if;

  select coalesce(sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)), 0) into spent
    from public.ai_requests r where r.created_at >= month_start;
  if spent + bound > private.ai_cap(b.monthly_cap_usd) then raise exception 'ai_budget'; end if;

  if p_campaign is not null then
    select coalesce(sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)), 0) into spent
      from public.ai_requests r where r.campaign_id = p_campaign and r.created_at >= month_start;
    if spent + bound > private.ai_cap(coalesce(acc.monthly_cap_usd, b.campaign_cap_usd)) then
      raise exception 'ai_budget'; end if;
  end if;

  if p_assistant = 'oracle' and who = 'player' then
    select coalesce(sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)), 0) into spent
      from public.ai_requests r where r.campaign_id = p_campaign and r.user_id = p_user
        and r.assistant = 'oracle' and r.created_at >= month_start;
    if spent + bound > private.ai_cap(b.player_oracle_cap_usd) then raise exception 'ai_budget'; end if;
  end if;

  insert into public.ai_requests (id, user_id, campaign_id, assistant, tier, role, reserved_usd)
    values (p_request, p_user, p_campaign, p_assistant, p_tier, who, bound);
  return jsonb_build_object('status', 'reserved', 'model', p.model,
    'fallback_model', p.fallback_model, 'max_output_tokens', out_tokens,
    'reserved_usd', bound, 'role', who);
end;
$fn$;

create or replace function public.ai_settle(p_request uuid, p_state text, p_input_tokens integer,
  p_output_tokens integer, p_cache_read_tokens integer, p_cache_write_tokens integer,
  p_error text default null, p_result jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare r public.ai_requests; p private.ai_prices; cost numeric;
  t_in integer := coalesce(p_input_tokens, 0); t_out integer := coalesce(p_output_tokens, 0);
  t_read integer := coalesce(p_cache_read_tokens, 0); t_write integer := coalesce(p_cache_write_tokens, 0);
begin
  if p_request is null or p_state is null or p_state not in ('settled', 'failed')
      or t_in < 0 or t_out < 0 or t_read < 0 or t_write < 0 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  select * into r from public.ai_requests x where x.id = p_request for update;
  if not found then raise exception 'Not found' using errcode = 'P0002'; end if;
  if r.state in ('settled', 'failed') then
    return jsonb_build_object('state', r.state, 'cost_usd', r.cost_usd, 'replay', true);
  end if;
  select * into p from private.ai_prices x where x.tier = r.tier;
  if found then
    cost := round((t_in * p.input_usd_per_mtok + t_out * p.output_usd_per_mtok
      + t_read * p.cache_read_usd_per_mtok + t_write * p.cache_write_usd_per_mtok) / 1000000, 6);
  else
    cost := r.reserved_usd;
  end if;
  update public.ai_requests x set state = p_state, cost_usd = cost, input_tokens = t_in,
      output_tokens = t_out, cache_read_tokens = t_read, cache_write_tokens = t_write,
      error = left(p_error, 64), settled_at = now()
   where x.id = p_request;
  if p_state = 'settled' and p_result is not null and r.assistant <> 'oracle' then
    insert into private.ai_results (request_id, result, expires_at)
      values (p_request, p_result, now() + interval '1 hour')
      on conflict (request_id) do nothing;
  end if;
  return jsonb_build_object('state', p_state, 'cost_usd', cost, 'replay', false);
end;
$fn$;

revoke all on function public.ai_reserve(uuid, uuid, uuid, text, text, integer, integer),
  public.ai_settle(uuid, text, integer, integer, integer, integer, text, jsonb)
  from public, anon, authenticated;

/**
 * What the caller can use in a campaign: the assistants enabled for their role, the Oracle quota
 * left for a Player, and for a DM the campaign's month spend and cap (a total, not per member).
 */
create or replace function public.ai_my_status(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare me uuid := auth.uid(); who text; b private.ai_budget; acc private.ai_access; spent numeric;
begin
  if me is null or p_campaign is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  who := private.ai_role(p_campaign, me);
  if who is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into b from private.ai_budget where id;
  select * into acc from private.ai_access a
   where a.campaign_id = p_campaign and a.granted_in = private.ai_environment();
  if not found or not coalesce(b.enabled, false) then
    return jsonb_build_object('assistants', '[]'::jsonb, 'oracle_remaining_usd', null,
      'campaign_spent_usd', null, 'campaign_cap_usd', null);
  end if;
  if who = 'player' then
    select coalesce(sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)), 0) into spent
      from public.ai_requests r where r.campaign_id = p_campaign and r.user_id = me
        and r.assistant = 'oracle' and r.created_at >= private.ai_month_start();
  else
    select coalesce(sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)), 0) into spent
      from public.ai_requests r where r.campaign_id = p_campaign
        and r.created_at >= private.ai_month_start();
  end if;
  return jsonb_build_object(
    'assistants', to_jsonb(array(select x from unnest(acc.assistants) x
      where who = 'dm' or x = 'oracle' order by x)),
    'oracle_remaining_usd', case when who = 'player' and 'oracle' = any(acc.assistants)
      then greatest(private.ai_cap(b.player_oracle_cap_usd) - spent, 0) end,
    'campaign_spent_usd', case when who = 'dm' then spent end,
    'campaign_cap_usd', case when who = 'dm'
      then private.ai_cap(coalesce(acc.monthly_cap_usd, b.campaign_cap_usd)) end);
end;
$fn$;

create or replace function public.admin_ai_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare b private.ai_budget; month_start timestamptz := private.ai_month_start();
begin
  perform private.admin_require();
  select * into b from private.ai_budget where id;
  return jsonb_build_object(
    'enabled', coalesce(b.enabled, false),
    'monthly_cap_usd', private.ai_cap(b.monthly_cap_usd),
    'campaign_cap_usd', private.ai_cap(b.campaign_cap_usd),
    'player_oracle_cap_usd', private.ai_cap(b.player_oracle_cap_usd),
    'requests_per_minute', b.requests_per_minute,
    'month_start', month_start,
    'spent_usd', (select coalesce(sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)), 0)
      from public.ai_requests r where r.created_at >= month_start),
    'requests', (select count(*) from public.ai_requests r where r.created_at >= month_start),
    'tiers', (select coalesce(jsonb_agg(t.tier order by t.tier), '[]'::jsonb)
      from private.ai_prices t),
    'by_assistant', (select coalesce(jsonb_agg(jsonb_build_object('assistant', s.assistant,
        'requests', s.requests, 'spent_usd', s.spent) order by s.assistant), '[]'::jsonb)
      from (select r.assistant, count(*) requests,
              sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)) spent
              from public.ai_requests r where r.created_at >= month_start
             group by r.assistant) s),
    'campaigns', (select coalesce(jsonb_agg(jsonb_build_object('campaign_id', c.id, 'name', c.name,
        'assistants', coalesce(to_jsonb(a.assistants), '[]'::jsonb),
        'monthly_cap_usd', a.monthly_cap_usd,
        'spent_usd', coalesce(s.spent, 0), 'requests', coalesce(s.requests, 0))
        order by c.name, c.id), '[]'::jsonb)
      from public.campaigns c
      left join private.ai_access a on a.campaign_id = c.id
        and a.granted_in = private.ai_environment()
      left join (select r.campaign_id, count(*) requests,
              sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)) spent
              from public.ai_requests r where r.created_at >= month_start
               and r.campaign_id is not null group by r.campaign_id) s on s.campaign_id = c.id
      where a.campaign_id is not null or s.campaign_id is not null));
end;
$fn$;

create or replace function public.admin_ai_set_access(p_campaign uuid, p_assistants text[],
  p_monthly_cap_usd numeric default null) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare cleaned text[];
begin
  perform private.admin_require();
  if p_campaign is null or not exists (select 1 from public.campaigns c where c.id = p_campaign) then
    raise exception 'Not found' using errcode = 'P0002'; end if;
  cleaned := array(select distinct x from unnest(coalesce(p_assistants, '{}'::text[])) x order by x);
  if not cleaned <@ array['forge', 'importer', 'oracle']::text[]
      or (p_monthly_cap_usd is not null and p_monthly_cap_usd not between 0 and 1000) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if cardinality(cleaned) = 0 then
    delete from private.ai_access a where a.campaign_id = p_campaign;
  else
    insert into private.ai_access (campaign_id, assistants, monthly_cap_usd, granted_by)
      values (p_campaign, cleaned, p_monthly_cap_usd, auth.uid())
      on conflict (campaign_id) do update set assistants = excluded.assistants,
        monthly_cap_usd = excluded.monthly_cap_usd, granted_by = excluded.granted_by,
        granted_at = now(), granted_in = excluded.granted_in;
  end if;
  insert into private.admin_audit (actor_id, action, campaign_id, detail)
    values (auth.uid(), 'ai_access', p_campaign,
      jsonb_build_object('assistants', to_jsonb(cleaned), 'monthly_cap_usd', p_monthly_cap_usd));
  return jsonb_build_object('campaign_id', p_campaign, 'assistants', to_jsonb(cleaned),
    'monthly_cap_usd', p_monthly_cap_usd);
end;
$fn$;

create or replace function public.admin_ai_set_budget(p_enabled boolean, p_monthly_cap_usd numeric,
  p_campaign_cap_usd numeric, p_player_oracle_cap_usd numeric, p_requests_per_minute integer)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.admin_require();
  if p_enabled is null or p_monthly_cap_usd is null or p_campaign_cap_usd is null
      or p_player_oracle_cap_usd is null or p_requests_per_minute is null
      or p_monthly_cap_usd not between 0 and 1000 or p_campaign_cap_usd not between 0 and 1000
      or p_player_oracle_cap_usd not between 0 and 100 or p_requests_per_minute not between 1 and 120 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  update private.ai_budget set enabled = p_enabled, monthly_cap_usd = p_monthly_cap_usd,
      campaign_cap_usd = p_campaign_cap_usd, player_oracle_cap_usd = p_player_oracle_cap_usd,
      requests_per_minute = p_requests_per_minute, updated_at = now(), updated_by = auth.uid()
   where id;
  insert into private.admin_audit (actor_id, action, detail)
    values (auth.uid(), 'ai_budget', jsonb_build_object('enabled', p_enabled,
      'monthly_cap_usd', p_monthly_cap_usd, 'campaign_cap_usd', p_campaign_cap_usd,
      'player_oracle_cap_usd', p_player_oracle_cap_usd, 'requests_per_minute', p_requests_per_minute));
  return public.admin_ai_overview();
end;
$fn$;

revoke all on function public.ai_my_status(uuid), public.admin_ai_overview(),
  public.admin_ai_set_access(uuid, text[], numeric),
  public.admin_ai_set_budget(boolean, numeric, numeric, numeric, integer) from public, anon;
grant execute on function public.ai_my_status(uuid), public.admin_ai_overview(),
  public.admin_ai_set_access(uuid, text[], numeric),
  public.admin_ai_set_budget(boolean, numeric, numeric, numeric, integer) to authenticated;
$ddl$;
begin
  execute ddl;
  if to_regclass('pre.campaigns') is not null
      and to_regclass('pre_private.super_admins') is not null
      and to_regclass('pre_private.admin_audit') is not null then
    execute pre_admin.remap(ddl);
    update pre_private.ai_budget set monthly_cap_usd = 10, campaign_cap_usd = 10 where id;
  end if;
  -- Only the server function reserves and settles. Test harnesses without the hosted roles skip it.
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ai_reserve(uuid, uuid, uuid, text, text, integer, integer),
      public.ai_settle(uuid, text, integer, integer, integer, integer, text, jsonb) to service_role;
    if to_regprocedure('pre.ai_reserve(uuid,uuid,uuid,text,text,integer,integer)') is not null then
      grant execute on function pre.ai_reserve(uuid, uuid, uuid, text, text, integer, integer),
        pre.ai_settle(uuid, text, integer, integer, integer, integer, text, jsonb) to service_role;
    end if;
  end if;
end;
$migration$;
