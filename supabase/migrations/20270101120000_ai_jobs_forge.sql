-- RYT-192 to RYT-195: the Forge in the Library and long jobs at half price (ADR 062, P7 A, P18 A,
-- P20 A, P21 A).
--
-- What.
--   - public.ai_requests gains `mode` ('stream' or 'batch'), the provider's `batch_id` and a short
--     `kind` slug (adventure, import). Still no prompt text: the app keeps a job's title on the
--     device.
--   - public.ai_reserve takes `p_batch` and `p_kind`. A batch request reserves half its maximum
--     (the provider's batch price) and its reservation expires after 26 hours instead of 10
--     minutes. The Forge joins the importer as the only assistants a super admin may use without a
--     campaign (Library packs, ADR 054). The old seven-argument function is dropped and replaced.
--   - public.ai_settle charges half the token price for a batch request and keeps its result for
--     7 days (1 hour for a streamed one). The Oracle's result is still never kept.
--   - public.ai_job_attach and public.ai_job (service_role only) record and read a job's batch id.
--   - public.ai_my_jobs (authenticated) lists a campaign's jobs to its DMs, or a super admin's own
--     Library jobs, for the last 14 days: kind, state, cost and times, never content.
--
-- Actor matrix. anon, authenticated: no execute on ai_reserve, ai_settle, ai_job_attach or ai_job.
-- ai_my_jobs: anon has no execute; an outsider, a Player and a DM of another campaign are refused
-- (Forbidden); the campaign's DM sees its jobs; without a campaign everyone sees only their own
-- Library jobs (none unless they are a super admin).
--
-- Data. Additive columns with defaults; existing rows become `stream`. No row changes otherwise.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE has the ledger.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.ai_requests add column if not exists mode text not null default 'stream';
alter table public.ai_requests add column if not exists batch_id text;
alter table public.ai_requests add column if not exists kind text;
alter table public.ai_requests drop constraint if exists ai_requests_mode_check;
alter table public.ai_requests add constraint ai_requests_mode_check check (mode in ('stream', 'batch'));
alter table public.ai_requests drop constraint if exists ai_requests_batch_check;
alter table public.ai_requests add constraint ai_requests_batch_check check (
  batch_id is null or (mode = 'batch' and batch_id ~ '^[A-Za-z0-9_-]{1,128}$'));
alter table public.ai_requests drop constraint if exists ai_requests_kind_check;
alter table public.ai_requests add constraint ai_requests_kind_check check (
  kind is null or kind ~ '^[a-z][a-z-]{0,23}$');
create index if not exists ai_requests_campaign_batch on public.ai_requests (campaign_id, created_at)
  where mode = 'batch';

drop function if exists public.ai_reserve(uuid, uuid, uuid, text, text, integer, integer);
create or replace function public.ai_reserve(p_request uuid, p_user uuid, p_campaign uuid,
  p_assistant text, p_tier text, p_input_tokens integer, p_max_output_tokens integer,
  p_batch boolean default false, p_kind text default null)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  b private.ai_budget; p private.ai_prices; acc private.ai_access; existing public.ai_requests;
  who text; out_tokens integer; bound numeric; spent numeric;
  batch boolean := coalesce(p_batch, false);
  month_start timestamptz := private.ai_month_start();
begin
  if p_request is null or p_user is null or p_assistant is null or p_tier is null
      or p_input_tokens is null or p_input_tokens not between 1 and 1000000
      or (p_max_output_tokens is not null and p_max_output_tokens < 1)
      or (p_kind is not null and p_kind !~ '^[a-z][a-z-]{0,23}$')
      or (batch and p_assistant not in ('forge', 'importer')) then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  select * into existing from public.ai_requests r where r.id = p_request;
  if found then
    if existing.user_id is distinct from p_user then
      raise exception 'Forbidden' using errcode = '42501'; end if;
    return jsonb_build_object('status', 'replay', 'state', existing.state,
      'cost_usd', existing.cost_usd, 'mode', existing.mode,
      'result', (select x.result from private.ai_results x
                  where x.request_id = p_request and x.expires_at > now()));
  end if;

  if not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if p_assistant = 'health' then
    if p_campaign is not null or batch
        or not exists (select 1 from private.super_admins s where s.user_id = p_user) then
      raise exception 'Forbidden' using errcode = '42501'; end if;
    who := 'admin';
  elsif p_assistant in ('forge', 'importer', 'oracle') then
    if p_campaign is null then
      -- Library imports and Library Forge drafts write to a pack: super admins only (ADR 054).
      if p_assistant = 'oracle'
          or not exists (select 1 from private.super_admins s where s.user_id = p_user) then
        raise exception 'Forbidden' using errcode = '42501'; end if;
      who := 'admin';
    else
      who := private.ai_role(p_campaign, p_user);
      if who is null or (p_assistant <> 'oracle' and who <> 'dm') then
        raise exception 'Forbidden' using errcode = '42501'; end if;
      select * into acc from private.ai_access a where a.campaign_id = p_campaign;
      if not found or acc.granted_in <> private.ai_environment()
          or not (p_assistant = any(acc.assistants)) then
        raise exception 'Forbidden' using errcode = '42501'; end if;
    end if;
  else
    raise exception 'Invalid request' using errcode = '22023';
  end if;

  -- Serializes the cap checks of this environment, after the caller is known to be allowed.
  perform pg_advisory_xact_lock(172017, hashtext(private.ai_environment()));
  update public.ai_requests r set state = 'expired', cost_usd = r.reserved_usd, error = 'expired',
      settled_at = now()
   where r.state = 'reserved' and r.created_at < now()
     - case when r.mode = 'batch' then interval '26 hours' else interval '10 minutes' end;
  delete from private.ai_results x where x.expires_at <= now();

  select * into b from private.ai_budget where id;
  if not found or not b.enabled then raise exception 'ai_disabled'; end if;
  select * into p from private.ai_prices x where x.tier = p_tier;
  if not found then raise exception 'ai_unconfigured'; end if;

  out_tokens := least(coalesce(p_max_output_tokens, p.max_output_tokens), p.max_output_tokens);
  -- A refusal served by the fallback model bills two attempts; a batch bills half.
  bound := round((p_input_tokens * greatest(p.input_usd_per_mtok, p.cache_write_usd_per_mtok)
    + out_tokens * p.output_usd_per_mtok) / 1000000
    * case when p.fallback_model is null then 1 else 2 end
    * case when batch then 0.5 else 1 end, 6);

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

  insert into public.ai_requests (id, user_id, campaign_id, assistant, tier, role, reserved_usd, mode, kind)
    values (p_request, p_user, p_campaign, p_assistant, p_tier, who, bound,
      case when batch then 'batch' else 'stream' end, p_kind);
  return jsonb_build_object('status', 'reserved', 'model', p.model,
    'fallback_model', p.fallback_model, 'max_output_tokens', out_tokens,
    'reserved_usd', bound, 'role', who, 'mode', case when batch then 'batch' else 'stream' end);
end;
$fn$;
revoke all on function public.ai_reserve(uuid, uuid, uuid, text, text, integer, integer, boolean, text)
  from public, anon, authenticated;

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
      + t_read * p.cache_read_usd_per_mtok + t_write * p.cache_write_usd_per_mtok) / 1000000
      * case when r.mode = 'batch' then 0.5 else 1 end, 6);
  else
    cost := r.reserved_usd;
  end if;
  update public.ai_requests x set state = p_state, cost_usd = cost, input_tokens = t_in,
      output_tokens = t_out, cache_read_tokens = t_read, cache_write_tokens = t_write,
      error = left(p_error, 64), settled_at = now()
   where x.id = p_request;
  if p_state = 'settled' and p_result is not null and r.assistant <> 'oracle' then
    insert into private.ai_results (request_id, result, expires_at)
      values (p_request, p_result,
        now() + case when r.mode = 'batch' then interval '7 days' else interval '1 hour' end)
      on conflict (request_id) do nothing;
  end if;
  return jsonb_build_object('state', p_state, 'cost_usd', cost, 'replay', false);
end;
$fn$;
revoke all on function public.ai_settle(uuid, text, integer, integer, integer, integer, text, jsonb)
  from public, anon, authenticated;

/** Records the provider's batch id of a reserved batch request (the server function only). */
create or replace function public.ai_job_attach(p_request uuid, p_batch text) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if p_request is null or p_batch is null or p_batch !~ '^[A-Za-z0-9_-]{1,128}$' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  update public.ai_requests r set batch_id = p_batch
   where r.id = p_request and r.mode = 'batch' and r.state = 'reserved' and r.batch_id is null;
  if not found then raise exception 'Not found' using errcode = 'P0002'; end if;
end;
$fn$;
revoke all on function public.ai_job_attach(uuid, text) from public, anon, authenticated;

/** A batch request as the server function polls it: owner, state, batch id and kept result. */
create or replace function public.ai_job(p_request uuid) returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object('id', r.id, 'user_id', r.user_id, 'campaign_id', r.campaign_id,
      'assistant', r.assistant, 'kind', r.kind, 'state', r.state, 'batch_id', r.batch_id,
      'cost_usd', r.cost_usd, 'error', r.error,
      'result', (select x.result from private.ai_results x
                  where x.request_id = r.id and x.expires_at > now()))
    from public.ai_requests r where r.id = p_request and r.mode = 'batch';
$fn$;
revoke all on function public.ai_job(uuid) from public, anon, authenticated;

/**
 * Jobs in preparation and recently ended (14 days): a campaign's, for its DMs; without a campaign,
 * the caller's own Library jobs. Kind, state, cost and times only.
 */
create or replace function public.ai_my_jobs(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  if p_campaign is not null and private.ai_role(p_campaign, me) is distinct from 'dm' then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'assistant', r.assistant,
        'kind', r.kind, 'state', case when r.state = 'reserved' and r.created_at < now() - interval '26 hours'
          then 'expired' else r.state end,
        'cost_usd', case when r.state = 'reserved' then r.reserved_usd else r.cost_usd end,
        'created_at', r.created_at, 'settled_at', r.settled_at,
        'has_result', exists (select 1 from private.ai_results x
                               where x.request_id = r.id and x.expires_at > now()))
      order by r.created_at desc)
    from public.ai_requests r
   where r.mode = 'batch' and r.created_at > now() - interval '14 days'
     and case when p_campaign is null then r.campaign_id is null and r.user_id = me
              else r.campaign_id = p_campaign end), '[]'::jsonb);
end;
$fn$;
revoke all on function public.ai_my_jobs(uuid) from public, anon;
grant execute on function public.ai_my_jobs(uuid) to authenticated;
$ddl$;
begin
  execute ddl;
  if to_regclass('pre.ai_requests') is not null then
    execute pre_admin.remap(ddl);
  end if;
  -- Only the server function reserves, settles and tracks jobs. Test harnesses without the hosted
  -- roles skip the grants.
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function
      public.ai_reserve(uuid, uuid, uuid, text, text, integer, integer, boolean, text),
      public.ai_settle(uuid, text, integer, integer, integer, integer, text, jsonb),
      public.ai_job_attach(uuid, text), public.ai_job(uuid) to service_role;
    if to_regclass('pre.ai_requests') is not null then
      grant execute on function
        pre.ai_reserve(uuid, uuid, uuid, text, text, integer, integer, boolean, text),
        pre.ai_settle(uuid, text, integer, integer, integer, integer, text, jsonb),
        pre.ai_job_attach(uuid, text), pre.ai_job(uuid) to service_role;
    end if;
  end if;
end;
$migration$;
