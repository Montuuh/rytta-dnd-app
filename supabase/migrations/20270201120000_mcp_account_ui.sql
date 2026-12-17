-- RYT-237 (ADR 067): what the account screens of "Your AI" read that RYT-233 did not expose.
--
-- What.
--   - public.mcp_campaign_choices (first party): the caller's campaigns with their role, character
--     and whether the DM switched the AI on for that role, so a connection's campaigns can be
--     changed after consent as they were chosen at consent (the same private.mcp_my_campaigns).
--   - public.mcp_usage (first party, super admins only): calls of every member's AI per tool and
--     campaign over the last 1 to 90 days, by outcome, with the number of members and live
--     connections. Counts only: no target, member, connection or content.
--
-- Actor matrix. anon: refused (no grant). Any member: their own campaigns only. A super admin:
-- usage counts across campaigns, as the admin console already lists campaigns. An AI app token:
-- refused by mcp_require_first_party (and by the PostgREST guard before it).
--
-- No table, no write, no deletion.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** The caller's campaigns as the consent page offers them. */
create or replace function public.mcp_campaign_choices()
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  perform private.mcp_require_first_party();
  return private.mcp_my_campaigns();
end;
$fn$;

/** Super admins: calls per tool and campaign over the last days, by outcome. Counts only. */
create or replace function public.mcp_usage(days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare since timestamptz;
begin
  perform private.mcp_require_first_party();
  perform private.admin_require();
  if days is null or days not between 1 and 90 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  since := now() - make_interval(days => days);
  return jsonb_build_object(
    'since', since,
    'members', (select count(distinct a.user_id) from private.mcp_actions a where a.created_at >= since),
    'connections', (select count(*) from private.mcp_connections k where k.revoked_at is null),
    'rows', coalesce((select jsonb_agg(r order by r.calls desc, r.tool, r.campaign_name) from (
        select a.tool, a.toolset, a.campaign_id, coalesce(c.name, '') campaign_name,
               count(*)::integer calls,
               count(*) filter (where a.outcome = 'ok')::integer ok,
               count(*) filter (where a.outcome = 'pending')::integer pending,
               count(*) filter (where a.outcome = 'refused')::integer refused,
               count(*) filter (where a.outcome = 'rate_limited')::integer rate_limited,
               -- A call still marked started minutes later never finished: count it as an error.
               count(*) filter (where a.outcome = 'error' or (a.outcome = 'started'
                 and a.created_at < now() - interval '5 minutes'))::integer errors,
               max(a.created_at) last_at
          from private.mcp_actions a
          left join public.campaigns c on c.id = a.campaign_id
         where a.created_at >= since
         group by a.tool, a.toolset, a.campaign_id, c.name
         order by count(*) desc
         limit 300) r), '[]'::jsonb));
end;
$fn$;

revoke all on function public.mcp_campaign_choices(), public.mcp_usage(integer)
  from public, anon;
grant execute on function public.mcp_campaign_choices(), public.mcp_usage(integer)
  to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.mcp_my_campaigns()') is null
        or to_regprocedure('pre_private.mcp_require_first_party()') is null
        or to_regprocedure('pre_private.admin_require()') is null
        or to_regclass('pre_private.mcp_actions') is null
        or to_regclass('pre_private.mcp_connections') is null
        or to_regclass('pre_private.super_admins') is null then
      raise exception 'Incomplete PRE prerequisites for MCP account screens';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
