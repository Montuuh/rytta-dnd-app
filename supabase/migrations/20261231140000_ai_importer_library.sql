-- RYT-191: the importer runs without a campaign for a Library import (ADR 062, P5 and P9).
--
-- What. public.ai_reserve accepted every assistant but health only with a campaign. A super admin
-- importing into a Library pack has no campaign, so the importer without a campaign is now allowed
-- to super admins (the only Library writers, ADR 054) with the role 'admin'. It counts against the
-- monthly cap like health; campaign and Player caps do not apply. Everything else in the function is
-- unchanged.
--
-- public.ai_model(tier) gives the server function the tier's model before it reserves, so it can
-- count the request's input tokens with the provider (a PDF or a photo has no byte-based bound)
-- and reserve on that count. Executable by service_role only; it never reaches a browser.
--
-- Actor matrix. anon, authenticated: no execute on ai_reserve or ai_model (service_role only). Through the
-- function: outsider, Player and DM without a campaign are refused (Forbidden); forge and oracle
-- without a campaign are refused to everyone, super admins included; campaign requests keep their
-- checks.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE has the function.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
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
    if p_campaign is null then
      -- A Library import writes to a pack, not a campaign: super admins only (ADR 054).
      if p_assistant <> 'importer'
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
revoke all on function public.ai_reserve(uuid, uuid, uuid, text, text, integer, integer)
  from public, anon, authenticated;

create or replace function public.ai_model(p_tier text) returns text
language sql stable security definer set search_path = '' as $fn$
  select x.model from private.ai_prices x where x.tier = p_tier;
$fn$;
revoke all on function public.ai_model(text) from public, anon, authenticated;
$ddl$;
begin
  execute ddl;
  if to_regprocedure('pre.ai_reserve(uuid,uuid,uuid,text,text,integer,integer)') is not null then
    execute pre_admin.remap(ddl);
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ai_model(text) to service_role;
    if to_regprocedure('pre.ai_model(text)') is not null then
      grant execute on function pre.ai_model(text) to service_role;
    end if;
  end if;
end;
$migration$;
