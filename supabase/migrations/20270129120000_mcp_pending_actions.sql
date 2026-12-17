-- RYT-234: sensitive writes of a member's AI wait for that member's approval in Rytta (ADR 067,
-- decision 5; options page answers of 17 December 2026), and the prose of a Player's own sheet.
--
-- What.
--   - private.mcp_pending: one change an AI asked for and the member has not decided yet: the
--     connection and call that asked, the campaign, a kind, a summary to show (what changes,
--     before and after, whether Players will see it, the note the DM would read), the exact call to
--     run, its status and when it expires (24 hours, P10 A). Decided or expired changes older than
--     90 days are removed as new ones come in.
--   - public.mcp_pending_signals: a secret-free revision per member, bumped when one of their
--     pending changes appears or is decided, so an open Rytta can tell them at once (realtime).
--   - public.mcp_queue (MCP server, inside an open call): records a pending change of the calling
--     member's own connection, for the campaign the call was gated for, only from the tool and the
--     toolset that kind belongs to; at most 50 waiting per connection. It closes the call.
--   - public.mcp_pending_status (MCP server, inside an open call): the status of one of the
--     connection's pending changes in the call's campaign.
--   - public.mcp_my_pending (first party): the caller's waiting changes and those decided in the
--     last day, optionally for one campaign.
--   - public.mcp_decide (first party): the member approves or rejects one of their own waiting
--     changes. Approving re-checks the connection as the gate does (Auth grant, allowed client,
--     campaign granted with the same role, toolset, the DM's switch), then runs the call with the
--     member's own session through the same RPC the app uses, with the pending change's id as the
--     request id (a retry replays, never repeats). A purchase also checks that every price is still
--     the one the member saw. The run is atomic; a refusal marks the change failed with a short
--     known reason and changes nothing else.
--   - private.mcp_execute: the calls a pending change can run. This delivery: use_item, checkout
--     and invite_trade (Player); RYT-236 adds the DM's kinds.
--   - public.save_sheet_prose: the member writes the prose of their own character's sheet
--     (appearance, notes, alignment, languages, proficiencies) through save_character_sheet, with
--     level, hit points and armor class unchanged. A sheet never started is refused, so a partial
--     build can never replace an empty one.
--
-- Actor matrix.
--   anon: nothing.
--   member, first-party session: only their own pending changes (list, approve, reject); the prose
--     of their own characters only.
--   another member, the campaign's DM, an outsider, a DM of another campaign: nothing of someone
--     else's.
--   OAuth token without the server key, or with it outside an open call: refused by the guard.
--   MCP server inside an open call: queue for its own connection and read its own statuses in that
--     campaign; never decide or list.
--   The call runs as the approving member, so every rule of the RPC applies as in the app.
--
-- No deletion of existing data (only the 90-day retention of the new pending changes).
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table private.mcp_pending (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references private.mcp_connections(id) on delete cascade,
  action_id uuid references private.mcp_actions(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]{2,40}$'),
  summary jsonb not null check (jsonb_typeof(summary) = 'object' and pg_column_size(summary) <= 8000),
  call jsonb not null check (jsonb_typeof(call) = 'object' and pg_column_size(call) <= 32000),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'failed', 'expired')),
  result jsonb check (pg_column_size(result) <= 32000),
  error text check (char_length(error) <= 200),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  decided_at timestamptz
);
create index mcp_pending_connection_idx on private.mcp_pending(connection_id);
create index mcp_pending_action_idx on private.mcp_pending(action_id);
create index mcp_pending_user_idx on private.mcp_pending(user_id, status, created_at desc);
create index mcp_pending_campaign_idx on private.mcp_pending(campaign_id);
alter table private.mcp_pending enable row level security;
revoke all on table private.mcp_pending from public, anon, authenticated;

create table public.mcp_pending_signals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  updated_at timestamptz not null default now()
);
alter table public.mcp_pending_signals enable row level security;
revoke all on table public.mcp_pending_signals from public, anon, authenticated;
grant select on table public.mcp_pending_signals to authenticated;
create policy mcp_pending_signals_own on public.mcp_pending_signals for select to authenticated
  using (user_id = (select auth.uid()));
create policy mcp_first_party on public.mcp_pending_signals as restrictive for select
  to authenticated using ((select mcp.first_party()));

/** Bumps the member's signal so an open Rytta refreshes their pending changes. */
create or replace function private.mcp_pending_signal(member uuid)
returns void language sql security definer set search_path = '' as $fn$
  insert into public.mcp_pending_signals(user_id) values (member)
  on conflict (user_id) do update
    set revision = public.mcp_pending_signals.revision + 1, updated_at = now();
$fn$;

/** The tool that may queue each kind (RYT-236 adds the DM's). */
create or replace function private.mcp_kind_tool(kind text)
returns text language sql immutable set search_path = '' as $fn$
  select case kind when 'use_item' then 'use_item' when 'checkout' then 'buy_from_shop'
                   when 'invite_trade' then 'invite_trade' end;
$fn$;

/** The toolset each kind belongs to. */
create or replace function private.mcp_kind_toolset(kind text)
returns text language sql immutable set search_path = '' as $fn$
  select case when kind in ('use_item', 'checkout', 'invite_trade') then 'player' end;
$fn$;

/** The shape each kind's call must have; anything missing never passes. */
create or replace function private.mcp_call_valid(kind text, call jsonb)
returns boolean language plpgsql immutable set search_path = '' as $fn$
begin
  return coalesce(case kind
    when 'use_item' then
      jsonb_typeof(call -> 'item') = 'string' and jsonb_typeof(call -> 'expected_revision') = 'number'
      and jsonb_typeof(call -> 'amount') = 'number'
    when 'checkout' then
      jsonb_typeof(call -> 'shop') = 'string' and jsonb_typeof(call -> 'character') = 'string'
      and jsonb_typeof(call -> 'lines') = 'array' and jsonb_array_length(call -> 'lines') between 1 and 50
      and not exists (select 1 from jsonb_array_elements(call -> 'lines') l
                       where jsonb_typeof(l -> 'listing_id') is distinct from 'string'
                          or jsonb_typeof(l -> 'quantity') is distinct from 'number'
                          or jsonb_typeof(l -> 'unit_price') is distinct from 'number')
      and (call -> 'note' is null or jsonb_typeof(call -> 'note') in ('string', 'null'))
    when 'invite_trade' then
      jsonb_typeof(call -> 'from') = 'string' and jsonb_typeof(call -> 'to') = 'string'
    else false end, false);
end;
$fn$;

/** A short reason for a failed change: a known message of Rytta, never an internal one. */
create or replace function private.mcp_safe_error(message text)
returns text language sql immutable set search_path = '' as $fn$
  select coalesce((select k.reason from unnest(array['Price changed', 'Stale revision',
      'Insufficient gold', 'Insufficient quantity', 'Insufficient', 'Unavailable listing',
      'Unavailable shop', 'Shop closed', 'Out of stock', 'Item unavailable',
      'Character unavailable', 'Partner busy', 'Trade busy', 'Character absent', 'Forbidden',
      'Invalid request', 'Request mismatch', 'Not enough']) with ordinality k(reason, n)
     where position(k.reason in coalesce(message, '')) > 0 order by k.n limit 1),
    'Rytta refused the change');
$fn$;

/**
 * Whether the connection still allows a change in the campaign, as the gate would: the Auth grant,
 * an allowed client, not revoked, the campaign granted with the same role the kind needs, the
 * toolset, and the DM's switch.
 */
create or replace function private.mcp_still_allowed(p private.mcp_pending)
returns boolean language plpgsql stable security definer set search_path = '' as $fn$
declare granted text; client uuid; needs text := private.mcp_kind_toolset(p.kind);
begin
  select kc.role, k.client_id into granted, client from private.mcp_connection_campaigns kc
    join private.mcp_connections k on k.id = kc.connection_id and k.revoked_at is null
   where kc.connection_id = p.connection_id and kc.campaign_id = p.campaign_id
     and needs = any (k.toolsets);
  return granted is not null
    and granted = case when needs = 'player' then 'player' else 'dm' end
    and private.mcp_role(p.campaign_id) = granted
    and private.mcp_role_enabled(p.campaign_id, granted)
    and private.mcp_client_label(client) is not null
    and exists (select 1 from auth.oauth_consents oc where oc.user_id = p.user_id
                  and oc.client_id = client and oc.revoked_at is null);
end;
$fn$;

/** Runs one approved change with the member's own session (RYT-236 adds the DM's kinds). */
create or replace function private.mcp_execute(kind text, target_campaign uuid, call jsonb,
  request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare line jsonb; listing public.shop_listings; modifier integer;
begin
  case kind
    when 'use_item' then
      return public.use_item(target_campaign, (call ->> 'item')::uuid,
        (call ->> 'expected_revision')::bigint, (call ->> 'amount')::integer, request_id);
    when 'checkout' then
      -- The member approved these prices: a price changed since then refuses the whole purchase.
      -- The campaign lock checkout takes is taken first, so no price can change in between.
      perform private.shop_lock(target_campaign, false, (call ->> 'character')::uuid);
      modifier := private.shop_modifier((call ->> 'shop')::uuid, (call ->> 'character')::uuid);
      for line in select * from jsonb_array_elements(call -> 'lines') loop
        select l.* into listing from public.shop_listings l
          join public.shops s on s.id = l.shop_id and s.campaign_id = target_campaign
         where l.id = (line ->> 'listing_id')::uuid and l.shop_id = (call ->> 'shop')::uuid;
        if listing.id is null then
          raise exception 'Unavailable listing' using errcode = 'P0001'; end if;
        if private.modified_price(listing.price, modifier) <> (line ->> 'unit_price')::numeric then
          raise exception 'Price changed' using errcode = 'P0001'; end if;
      end loop;
      return public.checkout(target_campaign, (call ->> 'shop')::uuid,
        (call ->> 'character')::uuid,
        (select jsonb_agg(jsonb_build_object('listing_id', l ->> 'listing_id',
            'quantity', (l ->> 'quantity')::integer))
           from jsonb_array_elements(call -> 'lines') l),
        call ->> 'note', request_id);
    when 'invite_trade' then
      return public.invite_trade(target_campaign, (call ->> 'from')::uuid, (call ->> 'to')::uuid,
        request_id);
    else
      raise exception 'Invalid request' using errcode = '22023';
  end case;
end;
$fn$;

/** The open call of the MCP server for the caller, or an error. */
create or replace function private.mcp_server_call(target_action uuid)
returns private.mcp_actions language plpgsql stable security definer set search_path = '' as $fn$
declare call private.mcp_actions;
begin
  if auth.uid() is null or mcp.oauth_client() is null or not mcp.from_server() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select * into call from private.mcp_actions a
   where a.id = target_action and a.user_id = auth.uid() and a.outcome = 'started'
     and a.created_at > now() - interval '5 minutes';
  if not found then raise exception 'Forbidden' using errcode = '42501'; end if;
  return call;
end;
$fn$;

/** The MCP server records a change that waits for the member's approval, and closes the call. */
create or replace function public.mcp_queue(target_action uuid, kind text, summary jsonb,
  call jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare gated private.mcp_actions := private.mcp_server_call(target_action); saved private.mcp_pending;
begin
  if gated.campaign_id is null or not gated.is_write or kind is null or summary is null
      or call is null or jsonb_typeof(summary) <> 'object' or jsonb_typeof(call) <> 'object'
      or pg_column_size(summary) > 8000 or pg_column_size(call) > 32000
      or not coalesce(private.mcp_call_valid(kind, call), false)
      or gated.tool is distinct from private.mcp_kind_tool(kind)
      or gated.toolset is distinct from private.mcp_kind_toolset(kind) then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  perform 1 from private.mcp_connections k where k.id = gated.connection_id for update;
  -- Housekeeping: close what expired, and keep 90 days of decided changes.
  update private.mcp_actions a set outcome = 'refused'
   where a.outcome = 'pending' and a.id in (select p.action_id from private.mcp_pending p
     where p.connection_id = gated.connection_id and p.status = 'pending' and p.expires_at <= now());
  update private.mcp_pending p set status = 'expired', decided_at = p.expires_at
   where p.connection_id = gated.connection_id and p.status = 'pending' and p.expires_at <= now();
  delete from private.mcp_pending p
   where p.id in (select o.id from private.mcp_pending o where o.connection_id = gated.connection_id
                     and o.status <> 'pending' and o.decided_at < now() - interval '90 days'
                   limit 100);
  if (select count(*) from private.mcp_pending p where p.connection_id = gated.connection_id
        and p.status = 'pending') >= 50 then
    raise exception 'Too many pending changes' using errcode = 'P0001';
  end if;
  insert into private.mcp_pending(connection_id, action_id, user_id, campaign_id, kind, summary,
      call)
    values (gated.connection_id, gated.id, gated.user_id, gated.campaign_id, kind, summary, call)
  returning * into saved;
  update private.mcp_actions set outcome = 'pending', target = 'pending:' || saved.id
   where id = gated.id;
  perform private.mcp_pending_signal(saved.user_id);
  return jsonb_build_object('id', saved.id, 'status', saved.status, 'expires_at', saved.expires_at);
end;
$fn$;

/** One pending change as its member (or their AI) reads it. */
create or replace function private.mcp_pending_json(p private.mcp_pending)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  return jsonb_build_object(
    'id', p.id, 'campaign_id', p.campaign_id,
    'campaign_name', (select c.name from public.campaigns c where c.id = p.campaign_id),
    'client_name', (select k.client_name from private.mcp_connections k where k.id = p.connection_id),
    'kind', p.kind, 'summary', p.summary,
    'status', case when p.status = 'pending' and p.expires_at <= now() then 'expired' else p.status end,
    'error', p.error, 'result', p.result, 'created_at', p.created_at,
    'expires_at', p.expires_at, 'decided_at', p.decided_at);
end;
$fn$;

/** The MCP server reads one of its connection's pending changes in the call's campaign. */
create or replace function public.mcp_pending_status(target_action uuid, target_pending uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare gated private.mcp_actions := private.mcp_server_call(target_action); p private.mcp_pending;
begin
  select * into p from private.mcp_pending x
   where x.id = target_pending and x.connection_id = gated.connection_id
     and x.campaign_id = gated.campaign_id;
  if not found then raise exception 'Pending change unavailable' using errcode = 'P0002'; end if;
  return private.mcp_pending_json(p);
end;
$fn$;

/** The caller's waiting changes and those decided in the last day. */
create or replace function public.mcp_my_pending(target_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare uid uuid := private.mcp_require_first_party();
begin
  return coalesce((select jsonb_agg(private.mcp_pending_json(p) order by p.created_at desc)
    from private.mcp_pending p
   where p.user_id = uid
     and (target_campaign is null or p.campaign_id = target_campaign)
     and ((p.status = 'pending' and p.expires_at > now())
          or coalesce(p.decided_at, p.expires_at) > now() - interval '1 day')), '[]'::jsonb);
end;
$fn$;

/** The member approves (runs) or rejects one of their own waiting changes. */
create or replace function public.mcp_decide(target_pending uuid, approve boolean)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare uid uuid := private.mcp_require_first_party(); p private.mcp_pending; outcome jsonb;
  message text;
begin
  if approve is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select * into p from private.mcp_pending x where x.id = target_pending and x.user_id = uid
    for update;
  if not found then raise exception 'Pending change unavailable' using errcode = 'P0002'; end if;
  if p.status <> 'pending' then return private.mcp_pending_json(p); end if;
  if p.expires_at <= now() then
    update private.mcp_pending set status = 'expired', decided_at = now() where id = p.id
    returning * into p;
  elsif not approve then
    update private.mcp_pending set status = 'rejected', decided_at = now() where id = p.id
    returning * into p;
  elsif not private.mcp_still_allowed(p) then
    update private.mcp_pending set status = 'failed', decided_at = now(),
        error = 'The connection no longer allows this change'
     where id = p.id returning * into p;
  else
    begin
      outcome := private.mcp_execute(p.kind, p.campaign_id, p.call, p.id);
      update private.mcp_pending set status = 'approved', result = outcome, decided_at = now()
       where id = p.id returning * into p;
    exception when others then
      get stacked diagnostics message = message_text;
      update private.mcp_pending set status = 'failed', error = private.mcp_safe_error(message),
          decided_at = now()
       where id = p.id returning * into p;
    end;
  end if;
  update private.mcp_actions a set outcome = case p.status when 'approved' then 'ok'
                                                           when 'failed' then 'error'
                                                           else 'refused' end
   where a.id = p.action_id and a.outcome = 'pending';
  perform private.mcp_pending_signal(uid);
  return private.mcp_pending_json(p);
end;
$fn$;

/**
 * The prose of the caller's own character sheet, written through save_character_sheet with the
 * level, hit points and armor class unchanged. Only these keys, as text within the sheet's limits.
 */
create or replace function public.save_sheet_prose(target_campaign uuid, target_character uuid,
  expected_revision bigint, fields jsonb, request_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $fn$
declare sheet public.character_sheets; field text; limits jsonb := jsonb_build_object(
  'appearance', 2000, 'notes', 4000, 'alignment', 40, 'languages', 500, 'proficiencies', 1000);
begin
  if auth.uid() is null or fields is null or jsonb_typeof(fields) <> 'object'
      or (select count(*) from jsonb_object_keys(fields)) = 0 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  for field in select jsonb_object_keys(fields) loop
    -- Lengths count as the app counts them (UTF-16 units): a character outside the basic plane
    -- counts twice, so a saved text always opens in the sheet editor.
    if not limits ? field or jsonb_typeof(fields -> field) <> 'string'
        or char_length(fields ->> field) + (select count(*) from regexp_split_to_table(
             fields ->> field, '') c where octet_length(c) = 4) > (limits ->> field)::integer then
      raise exception 'Invalid request' using errcode = '22023';
    end if;
  end loop;
  if not exists (select 1 from public.characters c where c.campaign_id = target_campaign
                  and c.id = target_character and c.user_id = auth.uid()) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select * into sheet from public.character_sheets s
   where s.campaign_id = target_campaign and s.character_id = target_character;
  if sheet.character_id is null or jsonb_typeof(sheet.build -> 'classKey') is distinct from 'string'
      or btrim(sheet.build ->> 'classKey') = '' then
    raise exception 'Sheet not started' using errcode = 'P0001';
  end if;
  return public.save_character_sheet(target_campaign, target_character, expected_revision,
    sheet.level, sheet.max_hp, sheet.armor_class, sheet.build || fields, false, request_id);
end;
$fn$;

revoke all on function private.mcp_pending_signal(uuid), private.mcp_kind_tool(text),
  private.mcp_kind_toolset(text), private.mcp_call_valid(text, jsonb),
  private.mcp_safe_error(text), private.mcp_still_allowed(private.mcp_pending),
  private.mcp_execute(text, uuid, jsonb, uuid), private.mcp_server_call(uuid),
  private.mcp_pending_json(private.mcp_pending) from public, anon, authenticated;
revoke all on function public.mcp_queue(uuid, text, jsonb, jsonb),
  public.mcp_pending_status(uuid, uuid), public.mcp_my_pending(uuid),
  public.mcp_decide(uuid, boolean),
  public.save_sheet_prose(uuid, uuid, bigint, jsonb, uuid) from public, anon;
grant execute on function public.mcp_queue(uuid, text, jsonb, jsonb),
  public.mcp_pending_status(uuid, uuid), public.mcp_my_pending(uuid),
  public.mcp_decide(uuid, boolean),
  public.save_sheet_prose(uuid, uuid, bigint, jsonb, uuid) to authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.mcp_actions') is null
        or to_regclass('pre_private.mcp_connections') is null
        or to_regprocedure('pre.use_item(uuid,uuid,bigint,integer,uuid)') is null
        or to_regprocedure('pre.checkout(uuid,uuid,uuid,jsonb,text,uuid)') is null
        or to_regprocedure('pre.invite_trade(uuid,uuid,uuid,uuid)') is null
        or to_regprocedure('pre.save_character_sheet(uuid,uuid,bigint,integer,integer,integer,jsonb,boolean,uuid)') is null
        or to_regprocedure('pre_private.shop_modifier(uuid,uuid)') is null
        or to_regprocedure('pre_private.modified_price(numeric,integer)') is null
        or to_regprocedure('pre_private.shop_lock(uuid,boolean,uuid)') is null then
      raise exception 'Incomplete PRE prerequisites for MCP pending changes';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Realtime follows the secret-free signal in both environments.
do $$
declare env text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach env in array array['public', 'pre'] loop
    if to_regclass(format('%I.mcp_pending_signals', env)) is not null and not exists (
        select 1 from pg_publication_tables where pubname = 'supabase_realtime'
          and schemaname = env and tablename = 'mcp_pending_signals') then
      execute format('alter publication supabase_realtime add table %I.mcp_pending_signals', env);
    end if;
  end loop;
end;
$$;
