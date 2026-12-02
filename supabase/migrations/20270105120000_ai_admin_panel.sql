-- RYT-196: what the IA tab of Administration reads and changes (ADR 062, options page decisions
-- P3 B, P5 A, P8 A, P9 A, P11 A, P12 A).
--
-- What.
--   - private.ai_budget gains `provider_credit_usd`, the monthly credit the owner declares for the
--     provider account (the provider offers no balance to read), and `enabled_changed_at` /
--     `enabled_changed_by`, so the panel says since when the kill switch is off.
--   - private.ai_refusals counts requests the ledger refused before the provider was called
--     (kill switch, rate, caps, unconfigured tier, not allowed), one row per account, campaign,
--     assistant, reason and minute. No prompt text, no cost. Rows leave with their account or
--     campaign (cascade).
--   - public.ai_refused (service_role only): the server function records one refusal. Unknown
--     accounts and campaigns are kept as null; anything outside the known assistants and reasons
--     is ignored.
--   - public.admin_ai_set_budget keeps its signature and also stamps when the switch changed.
--   - public.admin_ai_set_credit sets or clears the declared credit, audited as `ai_credit`.
--   - public.admin_ai_month(p_month) returns a month (the current one when null): limits, switch,
--     credit, spend in total, held by open reservations, by assistant (with its held part) and by
--     campaign (enabled ones and any with spend), refusals, failures, the configured tiers
--     (names only) and the last connection check.
--   - public.admin_ai_log(p_month) returns that month's requests (at most 2000) and refusal
--     buckets (at most 500), newest first: time, assistant, role, state, charged cost, tokens,
--     error code, campaign, and the account's name and email. Never prompt text, model ids or
--     prices.
--
-- Actor matrix. anon: no execute on anything here. Outsider, Player, DM (own or other campaign):
-- admin_ai_month, admin_ai_log and admin_ai_set_credit refuse through private.admin_require; no
-- grant on ai_refused or private.ai_refusals. Super admin: the admin RPCs. service_role:
-- ai_refused. Every change is written to private.admin_audit.
--
-- Data. Additive columns (null by default) and a new table. No existing row changes.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE has the ledger.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table private.ai_budget add column if not exists provider_credit_usd numeric(10,2);
alter table private.ai_budget drop constraint if exists ai_budget_provider_credit_check;
alter table private.ai_budget add constraint ai_budget_provider_credit_check check (
  provider_credit_usd is null or provider_credit_usd between 0 and 10000);
alter table private.ai_budget add column if not exists enabled_changed_at timestamptz;
alter table private.ai_budget add column if not exists enabled_changed_by uuid
  references auth.users(id) on delete set null;
create index if not exists ai_budget_enabled_changed_by on private.ai_budget (enabled_changed_by);

alter table private.admin_audit drop constraint if exists admin_audit_action_check;
alter table private.admin_audit add constraint admin_audit_action_check check (action in
  ('enter', 'exit', 'favourite', 'unfavourite', 'account_lookup', 'ai_access', 'ai_budget',
   'ai_credit'));

create table if not exists private.ai_refusals (
  id uuid primary key default gen_random_uuid(),
  -- Cascade, not set null: two buckets of one minute would collide on null and block deleting an
  -- account or a campaign. A refusal has no cost; it leaves with its account or campaign.
  user_id uuid references auth.users(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete cascade,
  assistant text not null check (assistant in ('health', 'forge', 'importer', 'oracle')),
  reason text not null check (reason in
    ('forbidden', 'ai_disabled', 'ai_rate', 'ai_budget', 'ai_unconfigured')),
  minute timestamptz not null,
  count integer not null default 1 check (count > 0)
);
create unique index if not exists ai_refusals_bucket on private.ai_refusals (
  (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid)),
  (coalesce(campaign_id, '00000000-0000-0000-0000-000000000000'::uuid)),
  assistant, reason, minute);
create index if not exists ai_refusals_minute on private.ai_refusals (minute);
create index if not exists ai_refusals_user on private.ai_refusals (user_id);
create index if not exists ai_refusals_campaign on private.ai_refusals (campaign_id);
alter table private.ai_refusals enable row level security;
revoke all on private.ai_refusals from public, anon, authenticated;

create or replace function public.ai_refused(p_user uuid, p_campaign uuid, p_assistant text,
  p_reason text) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if p_assistant is null or p_assistant not in ('health', 'forge', 'importer', 'oracle')
      or p_reason is null or p_reason not in
        ('forbidden', 'ai_disabled', 'ai_rate', 'ai_budget', 'ai_unconfigured') then
    return;
  end if;
  insert into private.ai_refusals as x (user_id, campaign_id, assistant, reason, minute)
    values (
      (select u.id from auth.users u where u.id = p_user),
      (select c.id from public.campaigns c where c.id = p_campaign),
      p_assistant, p_reason, date_trunc('minute', now()))
    on conflict ((coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid)),
      (coalesce(campaign_id, '00000000-0000-0000-0000-000000000000'::uuid)),
      assistant, reason, minute)
    do update set count = x.count + 1;
end;
$fn$;
revoke all on function public.ai_refused(uuid, uuid, text, text) from public, anon, authenticated;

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
  update private.ai_budget set
      enabled_changed_at = case when enabled is distinct from p_enabled then now()
        else enabled_changed_at end,
      enabled_changed_by = case when enabled is distinct from p_enabled then auth.uid()
        else enabled_changed_by end,
      enabled = p_enabled, monthly_cap_usd = p_monthly_cap_usd,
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

create or replace function public.admin_ai_set_credit(p_credit_usd numeric) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.admin_require();
  if p_credit_usd is not null and p_credit_usd not between 0 and 10000 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  update private.ai_budget set provider_credit_usd = p_credit_usd, updated_at = now(),
      updated_by = auth.uid() where id;
  insert into private.admin_audit (actor_id, action, detail)
    values (auth.uid(), 'ai_credit', jsonb_build_object('provider_credit_usd', p_credit_usd));
  return jsonb_build_object('provider_credit_usd', p_credit_usd);
end;
$fn$;

/**
 * The first instant of the month that holds p_month (UTC), the current month when null. PL/pgSQL,
 * so a PRE refresh that recreates private functions in name order can create it before
 * ai_month_start.
 */
create or replace function private.ai_month_of(p_month date) returns timestamptz
language plpgsql stable set search_path = '' as $fn$
begin
  return case when p_month is null then private.ai_month_start()
    else (date_trunc('month', p_month::timestamp)) at time zone 'utc' end;
end;
$fn$;
revoke all on function private.ai_month_of(date) from public, anon, authenticated;

create or replace function public.admin_ai_month(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare b private.ai_budget; first timestamptz; next timestamptz;
begin
  perform private.admin_require();
  first := private.ai_month_of(p_month);
  if first > private.ai_month_start() then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  next := first + interval '1 month';
  select * into b from private.ai_budget where id;
  return jsonb_build_object(
    'month_start', first,
    'month_end', next,
    'current', first = private.ai_month_start(),
    'enabled', coalesce(b.enabled, false),
    'enabled_changed_at', b.enabled_changed_at,
    'enabled_changed_by', case when b.enabled_changed_by is null then null
      else private.member_name(b.enabled_changed_by) end,
    'monthly_cap_usd', private.ai_cap(b.monthly_cap_usd),
    'campaign_cap_usd', private.ai_cap(b.campaign_cap_usd),
    'player_oracle_cap_usd', private.ai_cap(b.player_oracle_cap_usd),
    'requests_per_minute', b.requests_per_minute,
    'provider_credit_usd', b.provider_credit_usd,
    'tiers', (select coalesce(jsonb_agg(t.tier order by t.tier), '[]'::jsonb)
      from private.ai_prices t),
    'spent_usd', (select coalesce(sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)), 0)
      from public.ai_requests r where r.created_at >= first and r.created_at < next),
    'held_usd', (select coalesce(sum(r.reserved_usd), 0) from public.ai_requests r
      where r.created_at >= first and r.created_at < next and r.state = 'reserved'),
    'requests', (select count(*) from public.ai_requests r
      where r.created_at >= first and r.created_at < next),
    'failures', (select count(*) from public.ai_requests r
      where r.created_at >= first and r.created_at < next and r.state in ('failed', 'expired')),
    'refusals', (select coalesce(sum(x.count), 0) from private.ai_refusals x
      where x.minute >= first and x.minute < next),
    'by_assistant', (select coalesce(jsonb_agg(jsonb_build_object('assistant', s.assistant,
        'requests', s.requests, 'spent_usd', s.spent, 'held_usd', s.held)
        order by s.assistant), '[]'::jsonb)
      from (select r.assistant, count(*) requests,
              sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)) spent,
              sum(case when r.state = 'reserved' then r.reserved_usd else 0 end) held
              from public.ai_requests r where r.created_at >= first and r.created_at < next
             group by r.assistant) s),
    'campaigns', (select coalesce(jsonb_agg(jsonb_build_object('campaign_id', c.id, 'name', c.name,
        'assistants', coalesce(to_jsonb(a.assistants), '[]'::jsonb),
        'own_cap_usd', a.monthly_cap_usd,
        'cap_usd', private.ai_cap(coalesce(a.monthly_cap_usd, b.campaign_cap_usd)),
        'granted_at', a.granted_at,
        'spent_usd', coalesce(s.spent, 0), 'requests', coalesce(s.requests, 0))
        order by c.name, c.id), '[]'::jsonb)
      from public.campaigns c
      left join private.ai_access a on a.campaign_id = c.id
        and a.granted_in = private.ai_environment()
      left join (select r.campaign_id, count(*) requests,
              sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)) spent
              from public.ai_requests r where r.created_at >= first and r.created_at < next
               and r.campaign_id is not null group by r.campaign_id) s on s.campaign_id = c.id
      where a.campaign_id is not null or s.campaign_id is not null),
    'library', (select jsonb_build_object('requests', count(*),
        'spent_usd', coalesce(sum(private.ai_charged(r.state, r.reserved_usd, r.cost_usd)), 0))
      from public.ai_requests r where r.created_at >= first and r.created_at < next
        and r.campaign_id is null and r.assistant <> 'health'),
    'last_check', (select jsonb_build_object('at', r.created_at, 'state', r.state,
        'error', r.error, 'cost_usd', r.cost_usd,
        'seconds', extract(epoch from (r.settled_at - r.created_at)))
      from public.ai_requests r where r.assistant = 'health'
      order by r.created_at desc limit 1));
end;
$fn$;

create or replace function public.admin_ai_log(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare first timestamptz; next timestamptz;
begin
  perform private.admin_require();
  first := private.ai_month_of(p_month);
  if first > private.ai_month_start() then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  next := first + interval '1 month';
  return coalesce((select jsonb_agg(t.entry order by (t.entry->>'at') desc) from (
    (select jsonb_build_object('id', r.id, 'type', 'request', 'at', r.created_at,
        'settled_at', r.settled_at, 'assistant', r.assistant, 'role', r.role,
        'state', case when r.state = 'reserved' and r.created_at < now() - case when r.mode = 'batch'
          then interval '26 hours' else interval '10 minutes' end then 'expired' else r.state end,
        'mode', r.mode, 'kind', r.kind,
        'cost_usd', private.ai_charged(r.state, r.reserved_usd, r.cost_usd),
        'input_tokens', r.input_tokens, 'output_tokens', r.output_tokens,
        'cache_read_tokens', r.cache_read_tokens, 'cache_write_tokens', r.cache_write_tokens,
        'error', r.error, 'reason', null, 'count', 1,
        'campaign_id', r.campaign_id, 'campaign', (select c.name from public.campaigns c
          where c.id = r.campaign_id),
        'user_id', r.user_id,
        'user', case when r.user_id is null then null else private.member_name(r.user_id) end,
        'email', (select u.email from auth.users u where u.id = r.user_id)) as entry
      from public.ai_requests r where r.created_at >= first and r.created_at < next
      order by r.created_at desc limit 2000)
    union all
    (select jsonb_build_object('id', x.id, 'type', 'refusal', 'at', x.minute,
        'settled_at', null, 'assistant', x.assistant, 'role', null, 'state', 'refused',
        'mode', null, 'kind', null, 'cost_usd', 0, 'input_tokens', 0, 'output_tokens', 0,
        'cache_read_tokens', 0, 'cache_write_tokens', 0, 'error', null, 'reason', x.reason,
        'count', x.count, 'campaign_id', x.campaign_id,
        'campaign', (select c.name from public.campaigns c where c.id = x.campaign_id),
        'user_id', x.user_id,
        'user', case when x.user_id is null then null else private.member_name(x.user_id) end,
        'email', (select u.email from auth.users u where u.id = x.user_id))
      from private.ai_refusals x where x.minute >= first and x.minute < next
      order by x.minute desc limit 500)) t), '[]'::jsonb);
end;
$fn$;

revoke all on function public.admin_ai_set_credit(numeric), public.admin_ai_month(date),
  public.admin_ai_log(date) from public, anon;
grant execute on function public.admin_ai_set_credit(numeric), public.admin_ai_month(date),
  public.admin_ai_log(date) to authenticated;
$ddl$;
begin
  execute ddl;
  if to_regclass('pre.ai_requests') is not null
      and to_regclass('pre_private.ai_budget') is not null then
    execute pre_admin.remap(ddl);
  end if;
  -- Only the server function records refusals. Test harnesses without the hosted roles skip it.
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ai_refused(uuid, uuid, text, text) to service_role;
    if to_regprocedure('pre.ai_refused(uuid,uuid,text,text)') is not null then
      grant execute on function pre.ai_refused(uuid, uuid, text, text) to service_role;
    end if;
  end if;
end;
$migration$;
