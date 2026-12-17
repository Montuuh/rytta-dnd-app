-- RYT-233: the foundation of the MCP server (ADR 067): a member's own AI reaches their campaign
-- through Rytta's MCP server, never through the API directly.
--
-- Why a guard. An OAuth access token that Supabase Auth issues to an AI app has the same powers as
-- the member's session (Supabase: "all OAuth access tokens have full access to user data"), with
-- one extra claim, `client_id`. Without a guard the AI app could call every RPC directly and skip
-- the MCP server's campaign scope, the DM's switches, the approvals and the action log.
--
-- What.
--   GLOBAL (outside the PRE copy, like `media`): schema `mcp`.
--   - mcp.server_keys: SHA-256 of the MCP server's key, with the time it was last registered. The
--     server sends the key in the header `x-rytta-mcp` with every PostgREST request it makes for a
--     member. A key not registered again for 7 days stops counting, so a key derived from a rotated
--     service key expires on its own.
--   - public.mcp_register_server_key(hash): service role only; the MCP functions register the hash
--     of a key they derive from their own service key, so no secret is copied anywhere.
--   - mcp.oauth_client(): the token's `client_id` claim, or null for a first-party session.
--   - mcp.from_server(): the request carries a current server key.
--   - mcp.first_party(): no OAuth token, or an OAuth token sent by the MCP server.
--   - mcp.check_request(): PostgREST's pre-request function (`pgrst.db_pre_request` on the
--     authenticator role), for REST, RPC and GraphQL in every schema. An OAuth token passes only
--     with the server key, and then only to call mcp_begin, or with the header
--     `x-rytta-mcp-action` naming a call mcp_begin opened for the same member less than five
--     minutes ago: every read and write the server makes belongs to a gated call.
--   - Restrictive policies `mcp_first_party`: SELECT on each table of the realtime publication
--     (trades, tabletop_live, rest_requests, encounter_signals, campaign_roll_signals,
--     quest_signals, chronicle_signals; realtime has no request headers, so it never passes as
--     the server), and ALL on storage.objects (the Storage API does not go through PostgREST).
--   PER ENVIRONMENT (public/private, and pre/pre_private through pre_admin.remap):
--   - private.mcp_campaign_access: the DM's two switches per campaign (DMs, Players), off by
--     default (D4 A), with a revision.
--   - private.mcp_allowed_redirects: the exact redirect URIs an AI app may use (anchored
--     patterns): Claude's callback, ChatGPT's connector callbacks and loopback http for apps on the
--     member's own device. A client is allowed only when every redirect URI it registered is
--     allowed, so a client cannot pair an allowed URI with its own (Auth approves a client the
--     member already consented to without asking again).
--   - private.mcp_connections and private.mcp_connection_campaigns: one connection per member and
--     OAuth client: its campaigns with the member's role when granted (D6 A), its toolsets (D2 A),
--     last use and revocation.
--   - private.mcp_actions: one row per tool call: connection, tool, toolset, campaign, a short
--     target, outcome and time. No content. Rows older than 90 days are removed as calls come in.
--   - Consent RPCs, first-party sessions only (an OAuth token can never widen its own scope):
--     mcp_authorization reads a pending authorization bound to the caller from Supabase Auth's
--     own tables (client, every redirect URI, resource, expiry), so nothing the browser sends
--     about the client is trusted; mcp_save_connection records the campaigns and toolsets chosen;
--     mcp_my_connections, mcp_update_connection and mcp_revoke_connection manage them.
--   - DM RPCs, for an active DM membership (never admin access): mcp_campaign_settings,
--     mcp_set_campaign_access (revision-checked) and mcp_cut_campaign_connection.
--   - Server RPCs, OAuth token plus server key only: mcp_begin checks the Auth grant, the client
--     (not deleted, every redirect URI still allowed), the connection, the campaign scope, the
--     member's role (the same as when granted) and the DM's switch, the toolset against the role,
--     and the rate (60 calls and 20 writes a minute, 3,000 calls run a day per connection); it
--     logs the call. mcp_finish records the outcome.
--
-- Actor matrix.
--   anon: nothing (no execute).
--   member, first-party session: own connections only; the consent RPCs only for an
--     authorization bound to them; campaigns only where they are an active member and the DM
--     switched the AI on for their role.
--   active DM member of the campaign: the campaign's switches and connections; cut a member's
--     connection from the campaign. Player, outsider, DM of another campaign, super admin through
--     admin access: Forbidden (42501).
--   OAuth token without the server key: refused by the pre-request, the policies and every
--     mcp_* RPC.
--   OAuth token with the server key: mcp_begin, then the existing RPCs under their own rules
--     within an open call, and mcp_finish; never the consent or DM RPCs.
--
-- No economic write and no deletion of existing data (only the 90-day retention of the new log).
-- Revoking a connection keeps its rows.
-- Recovery: `alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';`
-- and drop the policies named mcp_first_party; the tables can stay.
set local lock_timeout = '5s';

create schema if not exists mcp;
revoke all on schema mcp from public;
grant usage on schema mcp to anon, authenticated;

create table if not exists mcp.server_keys (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  registered_at timestamptz not null default now()
);
alter table mcp.server_keys enable row level security;
revoke all on table mcp.server_keys from public, anon, authenticated;

/** The token's OAuth client, or null for a session of Rytta itself. */
create or replace function mcp.oauth_client()
returns text language plpgsql stable set search_path = '' as $$
declare claims text;
begin
  claims := nullif(current_setting('request.jwt.claims', true), '');
  if claims is null then return null; end if;
  return nullif(claims::jsonb ->> 'client_id', '');
exception when others then
  -- Unreadable claims never pass as first party.
  return 'invalid';
end;
$$;

/** True when the request carries a current key of the MCP server. */
create or replace function mcp.from_server()
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare presented text;
begin
  begin
    presented := current_setting('request.headers', true)::json ->> 'x-rytta-mcp';
  exception when others then return false;
  end;
  return presented is not null and char_length(presented) between 32 and 200 and exists (
    select 1 from mcp.server_keys k
     where k.hash = encode(sha256(convert_to(presented, 'UTF8')), 'hex')
       and k.registered_at > now() - interval '7 days');
end;
$$;

/** A session of Rytta itself, or an OAuth token that comes through the MCP server. */
create or replace function mcp.first_party()
returns boolean language sql stable security definer set search_path = '' as $$
  select mcp.oauth_client() is null or mcp.from_server();
$$;

/**
 * Whether `action` is a call mcp_begin opened for `member` in the environment of the request
 * (`pre` profile: PRE; anything else: production), started less than five minutes ago and not
 * finished or turned into a pending change.
 */
create or replace function mcp.open_call(action uuid, member uuid, environment text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare hit boolean := false;
  tbl text := case environment when 'pre' then 'pre_private.mcp_actions' else 'private.mcp_actions' end;
begin
  if action is null or member is null or to_regclass(tbl) is null then return false; end if;
  execute format('select exists (select 1 from %s a where a.id = $1 and a.user_id = $2
      and a.outcome = ''started'' and a.created_at > now() - interval ''5 minutes'')', tbl)
    into hit using action, member;
  return hit;
end;
$$;

/**
 * PostgREST pre-request: OAuth tokens reach the database only through the MCP server, and only
 * inside a call its gate opened.
 */
create or replace function mcp.check_request()
returns void language plpgsql stable security definer set search_path = '' as $$
declare headers json; action text; path text; environment text;
begin
  if mcp.oauth_client() is null then return; end if;
  if not mcp.from_server() then
    raise exception 'OAuth tokens are accepted only through the MCP server' using errcode = '42501';
  end if;
  path := coalesce(current_setting('request.path', true), '');
  if path = '/rpc/mcp_begin' then return; end if;
  begin
    headers := current_setting('request.headers', true)::json;
  exception when others then headers := '{}';
  end;
  action := headers ->> 'x-rytta-mcp-action';
  environment := coalesce(headers ->> 'content-profile', headers ->> 'accept-profile', 'public');
  if action is null
      or action !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not mcp.open_call(action::uuid, auth.uid(), environment) then
    raise exception 'No open MCP call' using errcode = '42501';
  end if;
end;
$$;

revoke all on function mcp.oauth_client(), mcp.from_server(), mcp.first_party(),
  mcp.open_call(uuid, uuid, text), mcp.check_request() from public;
grant execute on function mcp.oauth_client(), mcp.first_party(), mcp.check_request()
  to anon, authenticated;

/**
 * The MCP functions register the SHA-256 of their key, derived from their own service key, so no
 * secret is copied anywhere. Registering again keeps the key current. Service role only; both
 * environments share the keys.
 */
create or replace function public.mcp_register_server_key(key_hash text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if key_hash is null or key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  insert into mcp.server_keys(hash) values (key_hash)
  on conflict (hash) do update set registered_at = now();
end;
$$;
revoke all on function public.mcp_register_server_key(text) from public, anon, authenticated;

do $roles$
begin
  -- Hosted projects have service_role; the local test databases may not.
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema mcp to service_role;
    revoke all on table mcp.server_keys from service_role;
    grant execute on function mcp.oauth_client(), mcp.first_party(), mcp.check_request()
      to service_role;
    grant execute on function public.mcp_register_server_key(text) to service_role;
  end if;
end;
$roles$;

do $guard$
begin
  -- Storage does not go through PostgREST: OAuth tokens get nothing from it.
  if to_regclass('storage.objects') is not null then
    execute 'create policy mcp_first_party on storage.objects as restrictive for all
      to authenticated using ((select mcp.oauth_client()) is null)
      with check ((select mcp.oauth_client()) is null)';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_pre_request = ''mcp.check_request''';
    perform pg_notify('pgrst', 'reload config');
  end if;
end;
$guard$;

do $migration$
declare ddl text := $ddl$
create policy mcp_first_party on public.trades as restrictive for select to authenticated
  using ((select mcp.first_party()));
create policy mcp_first_party on public.tabletop_live as restrictive for select to authenticated
  using ((select mcp.first_party()));
create policy mcp_first_party on public.rest_requests as restrictive for select to authenticated
  using ((select mcp.first_party()));
create policy mcp_first_party on public.encounter_signals as restrictive for select to authenticated
  using ((select mcp.first_party()));
create policy mcp_first_party on public.campaign_roll_signals as restrictive for select
  to authenticated using ((select mcp.first_party()));
create policy mcp_first_party on public.quest_signals as restrictive for select to authenticated
  using ((select mcp.first_party()));
create policy mcp_first_party on public.chronicle_signals as restrictive for select to authenticated
  using ((select mcp.first_party()));

create table private.mcp_campaign_access (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  dm_enabled boolean not null default false,
  players_enabled boolean not null default false,
  revision integer not null default 1 check (revision > 0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index mcp_campaign_access_updated_by_idx on private.mcp_campaign_access(updated_by);
alter table private.mcp_campaign_access enable row level security;
revoke all on table private.mcp_campaign_access from public, anon, authenticated;

create table private.mcp_allowed_redirects (
  pattern text primary key check (pattern ~ '^\^https?://' and pattern ~ '\$$'
    and char_length(pattern) <= 300),
  label text not null check (char_length(label) between 1 and 60)
);
alter table private.mcp_allowed_redirects enable row level security;
revoke all on table private.mcp_allowed_redirects from public, anon, authenticated;
insert into private.mcp_allowed_redirects(pattern, label) values
  ('^https://claude\.ai/api/mcp/auth_callback$', 'Claude'),
  ('^https://claude\.com/api/mcp/auth_callback$', 'Claude'),
  ('^https://chatgpt\.com/connector_platform_oauth_redirect$', 'ChatGPT'),
  ('^https://chatgpt\.com/connector/oauth/[A-Za-z0-9_-]{1,100}$', 'ChatGPT'),
  ('^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?(/[A-Za-z0-9._~/-]*)?$',
   'An app on this device');

create table private.mcp_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null,
  client_name text not null default '' check (char_length(client_name) <= 120),
  redirect_origin text not null check (char_length(redirect_origin) <= 120),
  resource text check (char_length(resource) <= 300),
  toolsets text[] not null default '{}' check (cardinality(toolsets) <= 12),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  unique (user_id, client_id)
);
create index mcp_connections_user_idx on private.mcp_connections(user_id);
alter table private.mcp_connections enable row level security;
revoke all on table private.mcp_connections from public, anon, authenticated;

create table private.mcp_connection_campaigns (
  connection_id uuid not null references private.mcp_connections(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  role text not null check (role in ('dm', 'player')),
  primary key (connection_id, campaign_id)
);
create index mcp_connection_campaigns_campaign_idx on private.mcp_connection_campaigns(campaign_id);
alter table private.mcp_connection_campaigns enable row level security;
revoke all on table private.mcp_connection_campaigns from public, anon, authenticated;

create table private.mcp_actions (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references private.mcp_connections(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  tool text not null check (tool ~ '^[a-z_]{2,40}$'),
  toolset text not null check (char_length(toolset) <= 20),
  is_write boolean not null default false,
  target text check (char_length(target) <= 200),
  outcome text not null check (outcome in ('started', 'ok', 'error', 'refused', 'rate_limited',
    'pending')),
  created_at timestamptz not null default now()
);
create index mcp_actions_connection_idx on private.mcp_actions(connection_id);
create index mcp_actions_connection_time_idx on private.mcp_actions(connection_id, created_at desc);
create index mcp_actions_user_idx on private.mcp_actions(user_id);
create index mcp_actions_campaign_idx on private.mcp_actions(campaign_id);
create index mcp_actions_created_idx on private.mcp_actions(created_at);
alter table private.mcp_actions enable row level security;
revoke all on table private.mcp_actions from public, anon, authenticated;

/** Every toolset a connection may hold (ADR 067, decision 2); `player` is for Player roles. */
create or replace function private.mcp_toolsets()
returns text[] language sql immutable set search_path = '' as $fn$
  select array['player', 'bestiary', 'encounters', 'combat', 'characters', 'items', 'economy',
    'story', 'reveal', 'homebrew']::text[];
$fn$;

/** The label of an allowed redirect URI, or null. */
create or replace function private.mcp_redirect_label(uri text)
returns text language plpgsql stable security definer set search_path = '' as $fn$
begin
  if uri is null or char_length(uri) > 2000 or uri ~ '[[:space:]\\]' then return null; end if;
  return (select r.label from private.mcp_allowed_redirects r where uri ~ r.pattern
           order by r.pattern limit 1);
end;
$fn$;

/** The scheme and host of a redirect URI, to show the member. */
create or replace function private.mcp_redirect_origin(uri text)
returns text language sql immutable set search_path = '' as $fn$
  select (regexp_match(uri, '^(https?://(\[[0-9a-fA-F:.]+\]|[^/?#:]+))'))[1];
$fn$;

/**
 * The label of an allowed OAuth client: it exists, is not deleted, and every redirect URI it
 * registered is allowed. Null otherwise.
 */
create or replace function private.mcp_client_label(client uuid)
returns text language plpgsql stable security definer set search_path = '' as $fn$
declare cl record; uris text[]; uri text; label text; first_label text;
begin
  select c.redirect_uris, c.deleted_at into cl from auth.oauth_clients c where c.id = client;
  if not found or cl.deleted_at is not null or cl.redirect_uris is null then return null; end if;
  uris := array(select btrim(x) from regexp_split_to_table(cl.redirect_uris, ',') x
                 where btrim(x) <> '');
  if cardinality(uris) = 0 or cardinality(uris) > 10 then return null; end if;
  foreach uri in array uris loop
    label := private.mcp_redirect_label(uri);
    if label is null then return null; end if;
    first_label := coalesce(first_label, label);
  end loop;
  return first_label;
end;
$fn$;

/** The caller's own role in a campaign: an active membership only, never admin access. */
create or replace function private.mcp_role(target_campaign uuid)
returns text language sql stable security definer set search_path = '' as $fn$
  select m.role from public.campaign_members m
   where m.campaign_id = target_campaign and m.user_id = (select auth.uid()) and m.active;
$fn$;

/** Whether the DM switched the AI on for this role in this campaign. */
create or replace function private.mcp_role_enabled(target_campaign uuid, member_role text)
returns boolean language sql stable security definer set search_path = '' as $fn$
  select coalesce((select case member_role when 'dm' then a.dm_enabled
                                           when 'player' then a.players_enabled else false end
                     from private.mcp_campaign_access a where a.campaign_id = target_campaign),
                  false);
$fn$;

/** Refuses OAuth tokens: consent and management are for Rytta's own sessions only. */
create or replace function private.mcp_require_first_party()
returns uuid language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or mcp.oauth_client() is not null then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return auth.uid();
end;
$fn$;

/** The caller must be an active DM member of the campaign (admin access does not count). */
create or replace function private.mcp_require_dm(target_campaign uuid)
returns void language plpgsql stable security definer set search_path = '' as $fn$
begin
  perform private.mcp_require_first_party();
  if private.mcp_role(target_campaign) is distinct from 'dm' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
end;
$fn$;

/** The caller's campaigns as the consent page and the connections list show them. */
create or replace function private.mcp_my_campaigns()
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  -- plpgsql: the PRE copy creates functions in any order.
  return (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'role', m.role,
        'enabled', private.mcp_role_enabled(c.id, m.role),
        'character', (select ch.name from public.characters ch
                       where ch.campaign_id = c.id and ch.user_id = m.user_id and ch.is_active
                         and ch.archived_at is null
                       order by ch.created_at limit 1))
      order by lower(c.name), c.id), '[]'::jsonb)
      from public.campaign_members m join public.campaigns c on c.id = m.campaign_id
     where m.user_id = (select auth.uid()) and m.active);
end;
$fn$;

/** Validates the chosen campaigns and toolsets and stores the campaigns of a connection. */
create or replace function private.mcp_store_scope(target_connection uuid, campaign_ids uuid[],
  chosen_toolsets text[])
returns void language plpgsql security definer set search_path = '' as $fn$
declare wanted uuid[]; campaign uuid; member_role text; roles text[] := '{}';
begin
  if campaign_ids is null or cardinality(campaign_ids) > 50
      or exists (select 1 from unnest(campaign_ids) x where x is null)
      or chosen_toolsets is null or cardinality(chosen_toolsets) > 12
      or exists (select 1 from unnest(chosen_toolsets) t
                  where t is null or not (t = any (private.mcp_toolsets())))
      or cardinality(chosen_toolsets) <> (select count(distinct t) from unnest(chosen_toolsets) t) then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  wanted := array(select distinct x from unnest(campaign_ids) x);
  foreach campaign in array wanted loop
    member_role := private.mcp_role(campaign);
    if member_role is null or not private.mcp_role_enabled(campaign, member_role) then
      raise exception 'Campaign unavailable' using errcode = '42501';
    end if;
    roles := roles || member_role;
  end loop;
  -- A toolset needs a chosen campaign where the member holds its role.
  if ('player' = any (chosen_toolsets) and not ('player' = any (roles)))
      or (exists (select 1 from unnest(chosen_toolsets) t where t <> 'player')
          and not ('dm' = any (roles))) then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  update private.mcp_connections set toolsets = chosen_toolsets, updated_at = now()
   where id = target_connection;
  delete from private.mcp_connection_campaigns where connection_id = target_connection;
  insert into private.mcp_connection_campaigns(connection_id, campaign_id, role)
    select target_connection, x, private.mcp_role(x) from unnest(wanted) x;
end;
$fn$;

/** One connection as its owner reads it. */
create or replace function private.mcp_connection_json(target_connection uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object(
      'id', k.id, 'client_id', k.client_id, 'client_name', k.client_name,
      'redirect_origin', k.redirect_origin, 'toolsets', to_jsonb(k.toolsets),
      'created_at', k.created_at, 'last_used_at', k.last_used_at,
      'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
          'role', private.mcp_role(c.id),
          'enabled', coalesce(private.mcp_role(c.id) = kc.role
            and private.mcp_role_enabled(c.id, kc.role), false))
          order by lower(c.name), c.id)
        from private.mcp_connection_campaigns kc join public.campaigns c on c.id = kc.campaign_id
       where kc.connection_id = k.id), '[]'::jsonb))
    from private.mcp_connections k where k.id = target_connection);
end;
$fn$;

/** A pending authorization bound to the caller, read from Auth's own table. */
create or replace function private.mcp_pending_authorization(target_authorization text,
  out client uuid, out redirect text, out resource_url text, out state text, out expires timestamptz)
language plpgsql stable security definer set search_path = '' as $fn$
declare owner uuid;
begin
  if target_authorization is null or char_length(target_authorization) not between 8 and 200 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  select o.client_id, o.redirect_uri, o.resource, o.status::text, o.expires_at, o.user_id
    into client, redirect, resource_url, state, expires, owner
    from auth.oauth_authorizations o where o.authorization_id = target_authorization;
  if not found or owner is distinct from auth.uid() then
    raise exception 'Authorization unavailable' using errcode = 'P0002';
  end if;
end;
$fn$;

/** The consent page's question: what is this pending authorization, and what may it get? */
create or replace function public.mcp_authorization(target_authorization text)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare uid uuid := private.mcp_require_first_party(); a record; client_name text;
  client_label text; prior private.mcp_connections%rowtype;
begin
  select * into a from private.mcp_pending_authorization(target_authorization);
  select c.client_name into client_name from auth.oauth_clients c where c.id = a.client;
  client_label := private.mcp_client_label(a.client);
  select * into prior from private.mcp_connections k where k.user_id = uid and k.client_id = a.client;
  return jsonb_build_object(
    'client_id', a.client,
    'client_name', coalesce(client_name, ''),
    'redirect_origin', private.mcp_redirect_origin(a.redirect),
    'origin_label', client_label,
    'allowed', client_label is not null and private.mcp_redirect_label(a.redirect) is not null,
    'expired', a.state <> 'pending' or a.expires <= now(),
    'resource', a.resource_url,
    'first_time', prior.id is null,
    'current', case when prior.id is not null and prior.revoked_at is null
      then private.mcp_connection_json(prior.id) end,
    'campaigns', private.mcp_my_campaigns());
end;
$fn$;

/** Records the campaigns and toolsets the member chose for a pending authorization. */
create or replace function public.mcp_save_connection(target_authorization text,
  campaign_ids uuid[], chosen_toolsets text[])
returns uuid language plpgsql security definer set search_path = '' as $fn$
declare uid uuid := private.mcp_require_first_party(); a record; client_name text;
  connection uuid;
begin
  select * into a from private.mcp_pending_authorization(target_authorization);
  if a.state <> 'pending' or a.expires <= now() then
    raise exception 'Authorization expired' using errcode = 'P0001';
  end if;
  if private.mcp_client_label(a.client) is null
      or private.mcp_redirect_label(a.redirect) is null then
    raise exception 'Client not allowed' using errcode = '42501';
  end if;
  select c.client_name into client_name from auth.oauth_clients c where c.id = a.client;
  insert into private.mcp_connections(user_id, client_id, client_name, redirect_origin, resource)
    values (uid, a.client, left(coalesce(client_name, ''), 120),
      coalesce(private.mcp_redirect_origin(a.redirect), ''), left(a.resource_url, 300))
  on conflict (user_id, client_id) do update
    set client_name = excluded.client_name, redirect_origin = excluded.redirect_origin,
        resource = excluded.resource, revoked_at = null, updated_at = now()
  returning id into connection;
  perform private.mcp_store_scope(connection, campaign_ids, chosen_toolsets);
  return connection;
end;
$fn$;

/** The caller's active connections. */
create or replace function public.mcp_my_connections()
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare uid uuid := private.mcp_require_first_party();
begin
  return coalesce((select jsonb_agg(private.mcp_connection_json(k.id)
                     order by k.last_used_at desc nulls last, k.created_at desc)
                     from private.mcp_connections k
                    where k.user_id = uid and k.revoked_at is null), '[]'::jsonb);
end;
$fn$;

/** Changes the campaigns and toolsets of one of the caller's connections. */
create or replace function public.mcp_update_connection(target_connection uuid,
  campaign_ids uuid[], chosen_toolsets text[])
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare uid uuid := private.mcp_require_first_party();
begin
  perform 1 from private.mcp_connections k
   where k.id = target_connection and k.user_id = uid and k.revoked_at is null for update;
  if not found then raise exception 'Connection unavailable' using errcode = 'P0002'; end if;
  perform private.mcp_store_scope(target_connection, campaign_ids, chosen_toolsets);
  return private.mcp_connection_json(target_connection);
end;
$fn$;

/** Revokes one of the caller's connections at once; returns its client for Auth's revocation. */
create or replace function public.mcp_revoke_connection(target_connection uuid)
returns uuid language plpgsql security definer set search_path = '' as $fn$
declare uid uuid := private.mcp_require_first_party(); client uuid;
begin
  update private.mcp_connections k set revoked_at = coalesce(k.revoked_at, now()), updated_at = now()
   where k.id = target_connection and k.user_id = uid
  returning k.client_id into client;
  if client is null then raise exception 'Connection unavailable' using errcode = 'P0002'; end if;
  return client;
end;
$fn$;

/** The DM's view of the AI in a campaign: the switches and the members' active connections. */
create or replace function public.mcp_campaign_settings(target_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  perform private.mcp_require_dm(target_campaign);
  return jsonb_build_object(
    'dm_enabled', coalesce((select a.dm_enabled from private.mcp_campaign_access a
                             where a.campaign_id = target_campaign), false),
    'players_enabled', coalesce((select a.players_enabled from private.mcp_campaign_access a
                                  where a.campaign_id = target_campaign), false),
    'revision', coalesce((select a.revision from private.mcp_campaign_access a
                           where a.campaign_id = target_campaign), 0),
    'connections', coalesce((select jsonb_agg(jsonb_build_object(
        'id', k.id, 'user_id', k.user_id, 'username', p.username, 'role', m.role,
        'client_name', k.client_name, 'last_used_at', k.last_used_at)
        order by k.last_used_at desc nulls last, k.created_at desc)
      from private.mcp_connection_campaigns kc
      join private.mcp_connections k on k.id = kc.connection_id and k.revoked_at is null
      join public.campaign_members m on m.campaign_id = kc.campaign_id and m.user_id = k.user_id
        and m.active
      left join public.profiles p on p.user_id = k.user_id
     where kc.campaign_id = target_campaign), '[]'::jsonb));
end;
$fn$;

/** The DM switches the AI on or off for DMs and Players of the campaign (revision-checked). */
create or replace function public.mcp_set_campaign_access(target_campaign uuid,
  dms boolean, players boolean, expected_revision integer)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare current_revision integer; next_revision integer;
begin
  perform private.mcp_require_dm(target_campaign);
  if dms is null or players is null or expected_revision is null or expected_revision < 0 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  select a.revision into current_revision from private.mcp_campaign_access a
   where a.campaign_id = target_campaign;
  if coalesce(current_revision, 0) <> expected_revision then
    raise exception 'Revision conflict' using errcode = '40001';
  end if;
  insert into private.mcp_campaign_access(campaign_id, dm_enabled, players_enabled, updated_by)
    values (target_campaign, dms, players, auth.uid())
  on conflict (campaign_id) do update
    set dm_enabled = excluded.dm_enabled, players_enabled = excluded.players_enabled,
        revision = private.mcp_campaign_access.revision + 1, updated_by = excluded.updated_by,
        updated_at = now()
  returning revision into next_revision;
  return next_revision;
end;
$fn$;

/** The DM takes the campaign out of one member's connection. */
create or replace function public.mcp_cut_campaign_connection(target_campaign uuid,
  target_connection uuid)
returns boolean language plpgsql security definer set search_path = '' as $fn$
begin
  perform private.mcp_require_dm(target_campaign);
  delete from private.mcp_connection_campaigns kc
   where kc.campaign_id = target_campaign and kc.connection_id = target_connection;
  return found;
end;
$fn$;

/**
 * The MCP server's gate before every tool call: the Auth grant, the client, the connection, the
 * campaign scope, the member's role and the DM's switch, the toolset and the rate. Logs the call.
 */
create or replace function public.mcp_begin(tool text, toolset text, target_campaign uuid,
  is_write boolean, target text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare uid uuid := auth.uid(); client text := mcp.oauth_client(); k private.mcp_connections%rowtype;
  minute_calls integer; minute_writes integer; day_runs integer; member_role text;
  granted_role text; reason text; action uuid; campaigns jsonb; outcome text;
begin
  if uid is null or client is null or not mcp.from_server()
      or client !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if tool is null or tool !~ '^[a-z_]{2,40}$' or toolset is null or is_write is null
      or not (toolset = 'core' or toolset = any (private.mcp_toolsets()))
      or char_length(target) > 200 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.oauth_consents oc
                  where oc.user_id = uid and oc.client_id = client::uuid and oc.revoked_at is null)
      or private.mcp_client_label(client::uuid) is null then
    raise exception 'Connection revoked' using errcode = '42501';
  end if;
  select * into k from private.mcp_connections c
   where c.user_id = uid and c.client_id = client::uuid and c.revoked_at is null for update;
  if not found then raise exception 'Connection not set up' using errcode = 'P0001'; end if;

  select count(*) filter (where a.created_at > now() - interval '1 minute'
                            and a.outcome <> 'rate_limited'),
         count(*) filter (where a.created_at > now() - interval '1 minute' and a.is_write
                            and a.outcome <> 'rate_limited'),
         count(*) filter (where a.outcome not in ('refused', 'rate_limited')
                            and a.tool <> 'list_tools')
    into minute_calls, minute_writes, day_runs
    from private.mcp_actions a
   where a.connection_id = k.id and a.created_at > now() - interval '1 day';
  if minute_calls >= 60 or (is_write and minute_writes >= 20) or day_runs >= 3000 then
    reason := 'rate_limited';
  elsif target_campaign is not null then
    member_role := private.mcp_role(target_campaign);
    select kc.role into granted_role from private.mcp_connection_campaigns kc
     where kc.connection_id = k.id and kc.campaign_id = target_campaign;
    if granted_role is null or member_role is distinct from granted_role then
      reason := 'campaign_not_granted';
    elsif not private.mcp_role_enabled(target_campaign, member_role) then
      reason := 'switched_off';
    elsif toolset <> 'core' and not (toolset = any (k.toolsets)) then
      reason := 'toolset_not_granted';
    elsif (toolset = 'player' and member_role <> 'player')
        or (toolset not in ('core', 'player') and member_role <> 'dm') then
      reason := 'role';
    end if;
  elsif toolset <> 'core' then
    reason := 'campaign_required';
  end if;

  outcome := case when reason = 'rate_limited' then 'rate_limited'
                  when reason is not null then 'refused'
                  -- Listing the tools opens no call: nothing runs after it.
                  when tool = 'list_tools' then 'ok' else 'started' end;
  -- A client that keeps calling while limited leaves one row a minute, not one per call.
  if outcome <> 'rate_limited' or not exists (
      select 1 from private.mcp_actions a where a.connection_id = k.id
         and a.outcome = 'rate_limited' and a.created_at > now() - interval '1 minute') then
    insert into private.mcp_actions(connection_id, user_id, campaign_id, tool, toolset, is_write,
        target, outcome)
      values (k.id, uid, target_campaign, tool, toolset, is_write, left(target, 200), outcome)
    returning id into action;
  end if;
  -- Retention: the log keeps 90 days.
  delete from private.mcp_actions a
   where a.id in (select o.id from private.mcp_actions o where o.connection_id = k.id
                     and o.created_at < now() - interval '90 days' limit 100);
  if k.last_used_at is null or k.last_used_at < now() - interval '1 minute' then
    update private.mcp_connections set last_used_at = now() where id = k.id;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'role', kc.role,
      'enabled', coalesce(private.mcp_role(c.id) = kc.role
        and private.mcp_role_enabled(c.id, kc.role), false))
      order by lower(c.name), c.id), '[]'::jsonb)
    into campaigns
    from private.mcp_connection_campaigns kc join public.campaigns c on c.id = kc.campaign_id
   where kc.connection_id = k.id and private.mcp_role(c.id) = kc.role;
  return jsonb_build_object('status', coalesce(reason, 'ok'), 'action', action,
    'role', member_role, 'toolsets', to_jsonb(k.toolsets), 'campaigns', campaigns,
    'connection', k.id);
end;
$fn$;

/** The MCP server records how a call it began ended. */
create or replace function public.mcp_finish(target_action uuid, final_outcome text,
  target text)
returns boolean language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or mcp.oauth_client() is null or not mcp.from_server() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if final_outcome is null or final_outcome not in ('ok', 'error', 'pending', 'refused')
      or char_length(target) > 200 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  update private.mcp_actions a
     set outcome = final_outcome, target = coalesce(left(mcp_finish.target, 200), a.target)
   where a.id = target_action and a.user_id = auth.uid() and a.outcome = 'started'
     and a.created_at > now() - interval '15 minutes';
  return found;
end;
$fn$;

revoke all on function private.mcp_toolsets(), private.mcp_redirect_label(text),
  private.mcp_redirect_origin(text), private.mcp_client_label(uuid), private.mcp_role(uuid),
  private.mcp_role_enabled(uuid, text), private.mcp_require_first_party(),
  private.mcp_require_dm(uuid), private.mcp_my_campaigns(),
  private.mcp_store_scope(uuid, uuid[], text[]), private.mcp_connection_json(uuid),
  private.mcp_pending_authorization(text) from public, anon, authenticated;
revoke all on function public.mcp_authorization(text), public.mcp_save_connection(text, uuid[], text[]),
  public.mcp_my_connections(), public.mcp_update_connection(uuid, uuid[], text[]),
  public.mcp_revoke_connection(uuid), public.mcp_campaign_settings(uuid),
  public.mcp_set_campaign_access(uuid, boolean, boolean, integer),
  public.mcp_cut_campaign_connection(uuid, uuid),
  public.mcp_begin(text, text, uuid, boolean, text), public.mcp_finish(uuid, text, text)
  from public, anon;
grant execute on function public.mcp_authorization(text), public.mcp_save_connection(text, uuid[], text[]),
  public.mcp_my_connections(), public.mcp_update_connection(uuid, uuid[], text[]),
  public.mcp_revoke_connection(uuid), public.mcp_campaign_settings(uuid),
  public.mcp_set_campaign_access(uuid, boolean, boolean, integer),
  public.mcp_cut_campaign_connection(uuid, uuid),
  public.mcp_begin(text, text, uuid, boolean, text), public.mcp_finish(uuid, text, text)
  to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.campaigns') is null
        or to_regclass('pre.campaign_members') is null
        or to_regclass('pre.characters') is null
        or to_regclass('pre.profiles') is null
        or to_regclass('pre.trades') is null
        or to_regclass('pre.tabletop_live') is null
        or to_regclass('pre.rest_requests') is null
        or to_regclass('pre.encounter_signals') is null
        or to_regclass('pre.campaign_roll_signals') is null
        or to_regclass('pre.quest_signals') is null
        or to_regclass('pre.chronicle_signals') is null then
      raise exception 'Incomplete PRE prerequisites for the MCP foundation';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
