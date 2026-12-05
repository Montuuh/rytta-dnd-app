-- RYT-221: Players draft item proposals with the Forge (owner answers of 3 December 2026: P3 B,
-- P4 B "always on when the campaign has AI, campaign budget only").
--
-- What.
--   - public.ai_reserve: an active Player of a campaign whose AI access includes the Forge may
--     reserve a streamed Forge request of kind 'proposal' (the server function names it so only
--     for an item drafted to propose to the DM). Everything else about the Forge stays DM only:
--     other kinds, batch jobs and Library drafts. The request counts against the campaign's
--     monthly cap like the DM's; Players have no Forge cap of their own.
--   - public.ai_my_status: a Player also sees 'forge' among the campaign's assistants when it is
--     granted, so the proposal form offers it. Spend and caps stay hidden from Players.
--
-- Actor matrix.
--   anon, authenticated: no execute on ai_reserve (service_role only, unchanged).
--   ai_my_status: unchanged access (members of the campaign); Players see 'oracle' and 'forge'.
--   ai_reserve, forge: DM as before; Player only streamed with p_kind 'proposal'; outsider,
--     inactive member and DM of another campaign Forbidden.
--
-- Bounds. The existing per-minute rate, the environment cap and the campaign cap apply.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE has the ledger.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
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
      -- RYT-221: a Player may also stream a Forge draft of an item proposal (kind 'proposal').
      if who is null or (p_assistant <> 'oracle' and who <> 'dm'
          and not (p_assistant = 'forge' and who = 'player' and not batch and p_kind is not distinct from 'proposal')) then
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
      where who = 'dm' or x in ('oracle', 'forge') order by x)),
    'oracle_remaining_usd', case when who = 'player' and 'oracle' = any(acc.assistants)
      then greatest(private.ai_cap(b.player_oracle_cap_usd) - spent, 0) end,
    'campaign_spent_usd', case when who = 'dm' then spent end,
    'campaign_cap_usd', case when who = 'dm'
      then private.ai_cap(coalesce(acc.monthly_cap_usd, b.campaign_cap_usd)) end);
end;
$fn$;

revoke all on function public.ai_reserve(uuid, uuid, uuid, text, text, integer, integer, boolean, text)
  from public, anon, authenticated;
$ddl$;
begin
  execute ddl;
  if to_regclass('pre.ai_requests') is not null then
    execute pre_admin.remap(ddl);
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function
      public.ai_reserve(uuid, uuid, uuid, text, text, integer, integer, boolean, text) to service_role;
    if to_regclass('pre.ai_requests') is not null then
      grant execute on function
        pre.ai_reserve(uuid, uuid, uuid, text, text, integer, integer, boolean, text) to service_role;
    end if;
  end if;
end;
$migration$;
