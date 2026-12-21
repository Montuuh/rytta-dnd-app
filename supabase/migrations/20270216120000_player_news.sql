-- Release step: when the web that tells the DM the Player reads the gold reason is live, the owner
-- runs `update private.news_settings set visible_from = now();` in production (until then
-- Players see no news, and nothing written before that moment is ever shown).
--
-- RYT-254: what arrived for a Player ("Novedades"): one record per recipient, read and marked only
-- through RPCs, and a secret-free realtime signal. The observers that write it are in
-- 20270217120000_player_news_observers.sql; account deletion, export and retention in
-- 20270218120000_player_news_account_data.sql.
--
-- What.
--   - private.player_news: one row per event and recipient Player: campaign, recipient, the
--     recipient's character (null for party-wide kinds), kind, module, subject id (no foreign key),
--     actor (set null when the account goes), a payload whitelisted per kind
--     (private.news_payload_ok, enforced by a BEFORE trigger rather than a CHECK so the PRE copy,
--     which clones CHECK constraints without remapping them, never points at production helpers),
--     the transaction that wrote it (fold key), the chronicle session open at the time, and the
--     Player's own marks: seen_at (tray opened), card_shown_at (loot card) and undone_at (the grant
--     or gold behind it was undone; the row stays, struck through). RLS on, no client grants.
--   - private.player_news_reads: when the Player last entered each module (the bar dot).
--   - private.news_settings: one row, visible_from (default infinity: closed). Every read (list,
--     summary counts, dots, cards, export) ignores rows created before it, also after it opens, so
--     the tray starts empty at release (Q1) and no gold reason typed before the DM's form said the
--     Player reads it is ever shown. Observers write from the start. Owner only: RLS on, no policy,
--     no grant; opened by the owner's SQL at release, never by an RPC. Production stays closed on
--     apply; PRE opens at apply. The PRE refresh creates it without production's row
--     (pre_admin.etl_schema_only) and, patched in place, leaves PRE's row open from the refresh on;
--     a missing row reads as closed.
--   - public.news_signals: realtime only, append-only: (user, campaign, time). No kind, no count.
--     Select of own rows; restrictive mcp_first_party; pruned after a day. Append-only because one
--     event may signal several Players in any order: an upsert per user would take row locks in
--     arbitrary order inside money transactions.
--   - Kinds (module, precedence when rows of one transaction fold): kit_undone (inventory, 90),
--     order_decided (shops, 80), proposal_decided (inventory, 70), trade_ended (inventory, 60),
--     trade_invited (inventory, 55), item_received (inventory, 50), item_removed (inventory, 45),
--     gold_changed (inventory, 40); and, folded by subject while unseen instead: quest_revealed and
--     quest_changed (quests), shop_opened (shops), chronicle_revealed (chronicles),
--     level_available and rest_resolved (party), all 30.
--   - private.news_put(campaign, recipient, character, kind, subject, payload): the only writer.
--     Nothing without an actor (auth.uid() null: cron, the PRE refresh, migrations), nothing for
--     the actor themselves, nothing for anyone but an active Player member, nothing for an invalid
--     payload (it returns instead of raising, so an observer never fails the operation it
--     observes). Personal kinds fold per recipient, character and transaction
--     (pg_current_xact_id): the higher precedence keeps its kind; gold joins an item row as
--     payload.gold, one gold group per row (a second group of the same transaction gets its own
--     row). undo_keys lists every item event and gold group of a row, listed in the payload or
--     not (more); undone_keys what was undone. A row is struck (undone_at) once all its keys are
--     undone; until then the payload marks undone items (undone), undone gold (gold.undone) and
--     undone unlisted items (more_undone). Subject kinds fold into an unseen row of the same family, subject and
--     character under a per-recipient advisory lock. One signal per recipient and campaign per
--     transaction (a transaction-local setting remembers who was signalled).
--   - Read-time visibility (private.news_view): the module must be switched on for Players; a row
--     of a character the viewer no longer plays is hidden; quests through private.quest_visible,
--     shops through private.shop_visible for that character, people unless DM-only again, chapters
--     while they exist. Names of party-wide subjects are never stored; the actor's name is the
--     Rytta username only (never the Auth full name or email), and only for a member of the
--     campaign: a super admin's change reads as the DM's, unnamed. Archived people stay readable,
--     as Players still see them, flagged, in the cast. Rows older than 30 days are not read.
--   - RPCs (about auth.uid() only, no user argument): list_my_news, news_summary, mark_news_seen,
--     mark_news_module_seen, mark_news_card_shown. Marks skip rows locked by a running operation
--     (they stay unseen) so a mark never waits on, or deadlocks with, a money transaction.
--
-- Actor matrix.
--   anon: no execution; no signal rows.
--   OAuth token (MCP), with or without the server key: Forbidden on the five RPCs; the signal
--     table's restrictive policy hides its rows.
--   outsider, removed member, DM of another campaign, super admin through admin access: Forbidden.
--   active DM of the campaign: list returns no rows, summary zeros, marks change nothing. No RPC
--     returns a Player's rows or seen state (N12).
--   active Player: own rows only; another Player's rows and signals are never readable.
--
-- PRE. The same DDL runs remapped with pre_admin.remap when PRE exists. Publication and policy
-- outside the remapped string, for both schemas. The PRE refresh copies the rows of the three
-- tables like any journal; it inserts before triggers exist and without a JWT, so it writes no news.
--
-- Recovery. Additive only. To undo: drop the five public functions, the private helpers below,
-- public.news_signals and the two private tables (after 20270217120000's observers).
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table if not exists private.player_news (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  character_id uuid,
  kind text not null check (kind in ('kit_undone', 'order_decided', 'proposal_decided', 'trade_ended',
    'trade_invited', 'item_received', 'item_removed', 'gold_changed', 'quest_revealed', 'quest_changed',
    'shop_opened', 'chronicle_revealed', 'level_available', 'rest_resolved')),
  module text not null check (module in ('inventory', 'shops', 'quests', 'chronicles', 'party')),
  subject_id uuid,
  actor_id uuid references auth.users(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  tx_id xid8 not null default pg_current_xact_id(),
  session_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  seen_at timestamptz,
  card_shown_at timestamptz,
  undone_at timestamptz,
  -- What an undo can strike in this row (item events, the gold group) and what it already struck.
  undo_keys uuid[] not null default '{}'::uuid[],
  undone_keys uuid[] not null default '{}'::uuid[],
  foreign key (campaign_id, character_id) references public.characters(campaign_id, id) on delete cascade,
  foreign key (campaign_id, session_id) references public.chronicle_sessions(campaign_id, id)
    on delete set null (session_id)
);
create index if not exists player_news_tx on private.player_news (user_id, campaign_id, tx_id, character_id)
  where kind in ('kit_undone', 'order_decided', 'proposal_decided', 'trade_ended', 'trade_invited',
    'item_received', 'item_removed', 'gold_changed');
create index if not exists player_news_list on private.player_news (user_id, campaign_id, updated_at desc);
create index if not exists player_news_unseen on private.player_news (user_id, campaign_id) where seen_at is null;
create index if not exists player_news_subject on private.player_news (campaign_id, subject_id);
create index if not exists player_news_character on private.player_news (campaign_id, character_id);
create index if not exists player_news_session on private.player_news (campaign_id, session_id);
create index if not exists player_news_actor on private.player_news (actor_id);
create index if not exists player_news_created on private.player_news (created_at);
alter table private.player_news enable row level security;
revoke all on private.player_news from public, anon, authenticated;
comment on table private.player_news is
  'RYT-254: what arrived for a Player, one row per event and recipient. Written by private.news_put only; read and marked through RPCs.';

create table if not exists private.player_news_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  module text not null check (module in ('inventory', 'shops', 'quests', 'chronicles', 'party')),
  seen_at timestamptz not null default now(),
  primary key (user_id, campaign_id, module)
);
create index if not exists player_news_reads_campaign on private.player_news_reads (campaign_id);
alter table private.player_news_reads enable row level security;
revoke all on private.player_news_reads from public, anon, authenticated;
comment on table private.player_news_reads is
  'RYT-254: when a Player last entered each module of a campaign (bar dots). RPC access only.';

create table if not exists private.news_settings (
  id boolean primary key default true check (id),
  visible_from timestamptz not null default 'infinity'
);
alter table private.news_settings enable row level security;
revoke all on private.news_settings from public, anon, authenticated;
insert into private.news_settings (id) values (true) on conflict (id) do nothing;
comment on table private.news_settings is
  'RYT-254: the release gate of player news (one row). Owner only; opened by SQL at release.';

create table if not exists public.news_signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists news_signals_user on public.news_signals (user_id, created_at);
create index if not exists news_signals_campaign on public.news_signals (campaign_id);
create index if not exists news_signals_created on public.news_signals (created_at);
alter table public.news_signals enable row level security;
revoke all on public.news_signals from public, anon, authenticated;
grant select on public.news_signals to authenticated;
drop policy if exists news_signals_read on public.news_signals;
create policy news_signals_read on public.news_signals for select to authenticated
  using (user_id = (select auth.uid()));
comment on table public.news_signals is
  'RYT-254 realtime signal: something changed in this campaign for this user. No kind or count. Written by definer functions only.';

/** Rows created before this instant are never read; closed (infinity) without a row. */
create or replace function private.news_visible_from() returns timestamptz
language sql stable security definer set search_path = '' as $fn$
  select coalesce((select s.visible_from from private.news_settings s where s.id), 'infinity'::timestamptz);
$fn$;

/** The module a kind belongs to; null for an unknown kind. */
create or replace function private.news_module(news_kind text) returns text
language sql immutable set search_path = '' as $fn$
  select case
    when news_kind in ('kit_undone', 'proposal_decided', 'trade_ended', 'trade_invited', 'item_received',
      'item_removed', 'gold_changed') then 'inventory'
    when news_kind in ('order_decided', 'shop_opened') then 'shops'
    when news_kind in ('quest_revealed', 'quest_changed') then 'quests'
    when news_kind = 'chronicle_revealed' then 'chronicles'
    when news_kind in ('level_available', 'rest_resolved') then 'party'
  end;
$fn$;

/** Which kind wins when rows of one transaction fold. */
create or replace function private.news_precedence(news_kind text) returns integer
language sql immutable set search_path = '' as $fn$
  select case news_kind
    when 'kit_undone' then 90 when 'order_decided' then 80 when 'proposal_decided' then 70
    when 'trade_ended' then 60 when 'trade_invited' then 55 when 'item_received' then 50
    when 'item_removed' then 45 when 'gold_changed' then 40 else 30 end;
$fn$;

/** Kinds folded per recipient, character and transaction. */
create or replace function private.news_personal(news_kind text) returns boolean
language sql immutable set search_path = '' as $fn$
  select news_kind in ('kit_undone', 'order_decided', 'proposal_decided', 'trade_ended', 'trade_invited',
    'item_received', 'item_removed', 'gold_changed');
$fn$;

/** The payload keys each kind may carry, their types and caps (16 KB in all). */
create or replace function private.news_payload_ok(news_kind text, payload jsonb) returns boolean
language plpgsql immutable set search_path = '' as $fn$
declare
  allowed text[];
  uuid_shape constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  k text;
  entry jsonb;
begin
  if payload is null or jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text) > 16384 then
    return false; end if;
  allowed := case news_kind
    when 'kit_undone' then array['items_back', 'gold_back']
    when 'order_decided' then array['status', 'order_kind', 'shop_name', 'total', 'refunded', 'dm_note']
    when 'proposal_decided' then array['status', 'proposal_kind', 'item_name', 'definition_id', 'dm_note']
    when 'trade_ended' then array['status', 'trade_id', 'partner_name', 'got', 'gold_in', 'gold_out']
    when 'trade_invited' then array['trade_id', 'partner_name']
    when 'item_received' then array['items', 'more', 'more_undone', 'gold']
    when 'item_removed' then array['items', 'more', 'more_undone', 'gold']
    when 'gold_changed' then array['delta', 'balance_after', 'reason', 'movement', 'group_id']
    when 'quest_revealed' then array[]::text[]
    when 'quest_changed' then array[]::text[]
    when 'shop_opened' then array[]::text[]
    when 'chronicle_revealed' then array['subjects']
    when 'level_available' then array['level']
    when 'rest_resolved' then array['rest_kind', 'status']
  end;
  if allowed is null then return false; end if;
  for k in select jsonb_object_keys(payload) loop
    if not k = any(allowed) then return false; end if;
  end loop;
  foreach k in array array['definition_id', 'group_id', 'trade_id'] loop
    if payload ? k and (jsonb_typeof(payload -> k) is distinct from 'string' or payload ->> k !~ uuid_shape) then
      return false; end if;
  end loop;
  foreach k in array array['delta', 'balance_after', 'total', 'refunded', 'items_back', 'gold_back', 'gold_in',
      'gold_out', 'more', 'more_undone', 'level'] loop
    if payload ? k and jsonb_typeof(payload -> k) is distinct from 'number' then return false; end if;
  end loop;
  foreach k in array array['status', 'order_kind', 'proposal_kind', 'movement', 'rest_kind', 'reason', 'dm_note',
      'shop_name', 'item_name', 'partner_name'] loop
    if payload ? k and (jsonb_typeof(payload -> k) is distinct from 'string' or char_length(payload ->> k) > 500) then
      return false; end if;
  end loop;
  if payload ? 'items' then
    if jsonb_typeof(payload -> 'items') is distinct from 'array' or jsonb_array_length(payload -> 'items') > 20 then
      return false; end if;
    for entry in select value from jsonb_array_elements(payload -> 'items') loop
      if jsonb_typeof(entry) is distinct from 'object' then return false; end if;
      for k in select jsonb_object_keys(entry) loop
        if k not in ('event_id', 'item_id', 'definition_id', 'name', 'quantity', 'undone') then return false; end if;
      end loop;
      foreach k in array array['event_id', 'item_id', 'definition_id'] loop
        if jsonb_typeof(entry -> k) is distinct from 'string' or entry ->> k !~ uuid_shape then return false; end if;
      end loop;
      if jsonb_typeof(entry -> 'name') is distinct from 'string' or char_length(entry ->> 'name') > 120
          or jsonb_typeof(entry -> 'quantity') is distinct from 'number'
          or (entry ? 'undone' and jsonb_typeof(entry -> 'undone') is distinct from 'boolean') then
        return false; end if;
    end loop;
  end if;
  if payload ? 'gold' then
    if jsonb_typeof(payload -> 'gold') is distinct from 'object' then return false; end if;
    for k in select jsonb_object_keys(payload -> 'gold') loop
      if k not in ('delta', 'balance_after', 'reason', 'group_id', 'undone') then return false; end if;
    end loop;
    if jsonb_typeof(payload #> '{gold,delta}') is distinct from 'number'
        or (payload -> 'gold' ? 'balance_after' and jsonb_typeof(payload #> '{gold,balance_after}') is distinct from 'number')
        or (payload -> 'gold' ? 'reason' and (jsonb_typeof(payload #> '{gold,reason}') is distinct from 'string'
          or char_length(payload #>> '{gold,reason}') > 500))
        or (payload -> 'gold' ? 'group_id' and (jsonb_typeof(payload #> '{gold,group_id}') is distinct from 'string'
          or payload #>> '{gold,group_id}' !~ uuid_shape))
        or (payload -> 'gold' ? 'undone' and jsonb_typeof(payload #> '{gold,undone}') is distinct from 'boolean') then
      return false; end if;
  end if;
  if payload ? 'got' then
    if jsonb_typeof(payload -> 'got') is distinct from 'array' or jsonb_array_length(payload -> 'got') > 10 then
      return false; end if;
    for entry in select value from jsonb_array_elements(payload -> 'got') loop
      if jsonb_typeof(entry) is distinct from 'object' then return false; end if;
      for k in select jsonb_object_keys(entry) loop
        if k not in ('name', 'quantity') then return false; end if;
      end loop;
      if jsonb_typeof(entry -> 'name') is distinct from 'string' or char_length(entry ->> 'name') > 120
          or jsonb_typeof(entry -> 'quantity') is distinct from 'number' then return false; end if;
    end loop;
  end if;
  if payload ? 'subjects' then
    if jsonb_typeof(payload -> 'subjects') is distinct from 'array' or jsonb_array_length(payload -> 'subjects') > 20 then
      return false; end if;
    for entry in select value from jsonb_array_elements(payload -> 'subjects') loop
      if jsonb_typeof(entry) is distinct from 'object' then return false; end if;
      for k in select jsonb_object_keys(entry) loop
        if k not in ('type', 'id') then return false; end if;
      end loop;
      if entry ->> 'type' is null or entry ->> 'type' not in ('person', 'chapter')
          or jsonb_typeof(entry -> 'id') is distinct from 'string' or entry ->> 'id' !~ uuid_shape then
        return false; end if;
    end loop;
  end if;
  return true;
end;
$fn$;

/** Backstop: only whitelisted payloads and kind-module pairs are stored. */
create or replace function private.news_guard() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if not private.news_payload_ok(new.kind, new.payload)
      or new.module is distinct from private.news_module(new.kind) then
    raise exception 'Invalid news payload' using errcode = '22023'; end if;
  return new;
end;
$fn$;
drop trigger if exists news_guard on private.player_news;
create trigger news_guard before insert or update of kind, module, payload on private.player_news
  for each row execute function private.news_guard();

/** One signal per recipient and campaign per transaction. */
create or replace function private.news_signal(recipient uuid, target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  key text := recipient::text || ':' || target_campaign::text || ';';
  sent text := coalesce(current_setting('rytta.news_signals', true), '');
begin
  if recipient is null or target_campaign is null or strpos(sent, key) > 0 then return; end if;
  -- Nothing reads as news before the release gate opens, so nothing is announced either.
  if private.news_visible_from() > now() then return; end if;
  -- A campaign being deleted cascades into the observers' clean-up: nothing to signal then.
  if not exists (select 1 from public.campaigns c where c.id = target_campaign) then return; end if;
  insert into public.news_signals (user_id, campaign_id) values (recipient, target_campaign);
  perform set_config('rytta.news_signals', sent || key, true);
end;
$fn$;

/** Item lists of two payloads, at most 20 kept and the rest counted in more. */
create or replace function private.news_items(a jsonb, b jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
declare
  joined jsonb := coalesce(a -> 'items', '[]'::jsonb) || coalesce(b -> 'items', '[]'::jsonb);
  extra integer := coalesce((a ->> 'more')::integer, 0) + coalesce((b ->> 'more')::integer, 0);
  kept jsonb;
begin
  select coalesce(jsonb_agg(x.e order by x.n), '[]'::jsonb) into kept
    from jsonb_array_elements(joined) with ordinality x(e, n) where x.n <= 20;
  extra := extra + greatest(jsonb_array_length(joined) - 20, 0);
  return jsonb_build_object('items', kept) || case when extra > 0 then jsonb_build_object('more', extra)
    else '{}'::jsonb end;
end;
$fn$;

/** Two gold parts ({delta, balance_after, reason, group_id}) of one transaction and character. */
create or replace function private.news_gold(a jsonb, b jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
begin
  if a is null then return jsonb_strip_nulls(b); end if;
  if b is null then return jsonb_strip_nulls(a); end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'delta', coalesce((a ->> 'delta')::numeric, 0) + coalesce((b ->> 'delta')::numeric, 0),
    'balance_after', coalesce(b -> 'balance_after', a -> 'balance_after'),
    'reason', coalesce(b -> 'reason', a -> 'reason'),
    'group_id', coalesce(a -> 'group_id', b -> 'group_id')));
end;
$fn$;

/**
 * Folds an incoming personal kind into the row its transaction already wrote for the recipient and
 * character: {kind, payload, incoming} where incoming says the incoming kind won.
 */
create or replace function private.news_fold(old_kind text, old_payload jsonb, new_kind text, new_payload jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $fn$
declare
  items_kinds constant text[] := array['item_received', 'item_removed'];
  winner text;
  merged jsonb;
begin
  if old_kind = new_kind then
    if old_kind = any(items_kinds) then
      merged := private.news_items(old_payload, new_payload);
      if old_payload ? 'gold' or new_payload ? 'gold' then
        merged := merged || jsonb_build_object('gold', private.news_gold(old_payload -> 'gold', new_payload -> 'gold'));
      end if;
    elsif old_kind = 'gold_changed' then
      merged := private.news_gold(old_payload, new_payload)
        || jsonb_strip_nulls(jsonb_build_object('movement', coalesce(new_payload -> 'movement', old_payload -> 'movement')));
    else
      merged := old_payload || new_payload;
    end if;
    return jsonb_build_object('kind', old_kind, 'payload', merged, 'incoming', false);
  end if;
  -- Gold of the same transaction joins an item row (loot: items and gold in one row).
  if old_kind = any(items_kinds) and new_kind = 'gold_changed' then
    return jsonb_build_object('kind', old_kind, 'incoming', false, 'payload', old_payload
      || jsonb_build_object('gold', private.news_gold(old_payload -> 'gold', new_payload - 'movement')));
  end if;
  if old_kind = 'gold_changed' and new_kind = any(items_kinds) then
    return jsonb_build_object('kind', new_kind, 'incoming', true, 'payload', new_payload
      || jsonb_build_object('gold', private.news_gold(new_payload -> 'gold', old_payload - 'movement')));
  end if;
  if old_kind = any(items_kinds) and new_kind = any(items_kinds) then
    winner := case when private.news_precedence(new_kind) > private.news_precedence(old_kind) then new_kind
      else old_kind end;
    merged := private.news_items(old_payload, new_payload);
    if old_payload ? 'gold' or new_payload ? 'gold' then
      merged := merged || jsonb_build_object('gold', private.news_gold(old_payload -> 'gold', new_payload -> 'gold'));
    end if;
    return jsonb_build_object('kind', winner, 'payload', merged, 'incoming', winner = new_kind);
  end if;
  if private.news_precedence(new_kind) > private.news_precedence(old_kind) then
    return jsonb_build_object('kind', new_kind, 'payload', new_payload, 'incoming', true);
  end if;
  return jsonb_build_object('kind', old_kind, 'payload', old_payload, 'incoming', false);
end;
$fn$;

/** Active Player members of a campaign, in a fixed order (fan-out of party-wide kinds). */
create or replace function private.news_players(target_campaign uuid) returns setof uuid
language sql stable security definer set search_path = '' as $fn$
  select m.user_id from public.campaign_members m
   where m.campaign_id = target_campaign and m.active and m.role = 'player'
   order by m.user_id;
$fn$;

/**
 * Writes or folds one row of news for a recipient. Never raises on data: it returns without
 * writing when there is no actor, the actor is the recipient, the recipient is not an active
 * Player of the campaign, or the payload is not whitelisted.
 */
create or replace function private.news_put(target_campaign uuid, recipient uuid, target_character uuid,
  news_kind text, subject uuid, addition jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  actor uuid := auth.uid();
  tx xid8 := pg_current_xact_id();
  clean jsonb := coalesce(addition, '{}'::jsonb);
  found private.player_news;
  folded jsonb;
  family text[];
  merged jsonb;
  session uuid;
  strikeable constant text[] := array['gold_changed', 'item_received', 'item_removed'];
  incoming_group text := case when news_kind = 'gold_changed' then clean ->> 'group_id' end;
  keys uuid[] := '{}'::uuid[];
begin
  if actor is null or recipient is null or actor = recipient or target_campaign is null
      or private.news_module(news_kind) is null or not private.news_payload_ok(news_kind, clean) then
    return; end if;
  if not exists (select 1 from public.campaign_members m where m.campaign_id = target_campaign
      and m.user_id = recipient and m.active and m.role = 'player') then
    return; end if;
  if private.news_personal(news_kind) then
    if target_character is null then return; end if;
    keys := array(select (e ->> 'event_id')::uuid from jsonb_array_elements(coalesce(clean -> 'items', '[]'::jsonb)) e)
      || case when incoming_group is not null then array[incoming_group::uuid] else '{}'::uuid[] end;
    -- One gold group per row, so undoing a group strikes exactly the gold it reversed.
    select * into found from private.player_news n
      where n.user_id = recipient and n.campaign_id = target_campaign and n.tx_id = tx
        and n.character_id = target_character and private.news_personal(n.kind)
        and (news_kind <> 'gold_changed' or not (n.kind = 'gold_changed' or n.payload ? 'gold')
          or coalesce(n.payload ->> 'group_id', n.payload #>> '{gold,group_id}') is not distinct from incoming_group)
      order by n.created_at, n.id limit 1
      for update;
    if found.id is not null then
      folded := private.news_fold(found.kind, found.payload, news_kind, clean);
      if not private.news_payload_ok(folded ->> 'kind', folded -> 'payload') then return; end if;
      update private.player_news n set kind = folded ->> 'kind', module = private.news_module(folded ->> 'kind'),
          payload = folded -> 'payload', updated_at = now(),
          subject_id = case when (folded ->> 'incoming')::boolean then subject else n.subject_id end,
          undo_keys = case when folded ->> 'kind' = any(strikeable)
            then (case when n.kind = any(strikeable) then n.undo_keys else '{}'::uuid[] end)
              || (case when news_kind = any(strikeable) then keys else '{}'::uuid[] end)
            else '{}'::uuid[] end
        where n.id = found.id;
      perform private.news_signal(recipient, target_campaign);
      return;
    end if;
  else
    family := case when news_kind in ('quest_revealed', 'quest_changed') then array['quest_revealed', 'quest_changed']
      else array[news_kind] end;
    perform pg_advisory_xact_lock(hashtextextended('player_news:' || recipient::text || ':'
      || target_campaign::text || ':' || family[1], 254));
    select * into found from private.player_news n
      where n.user_id = recipient and n.campaign_id = target_campaign and n.seen_at is null
        and n.kind = any(family) and n.subject_id is not distinct from subject
        and n.character_id is not distinct from target_character
        and n.created_at > now() - interval '30 days' and n.created_at >= private.news_visible_from()
      order by n.updated_at desc, n.id desc limit 1
      for update;
    if found.id is not null then
      merged := case
        -- Subjects in order of arrival, each once, the first twenty kept.
        when news_kind = 'chronicle_revealed' then jsonb_build_object('subjects', coalesce((
          select jsonb_agg(r.e order by r.n) from (
            select d.e, d.n, row_number() over (order by d.n) rk from (
              select distinct on (t.e) t.e, t.n
                from jsonb_array_elements(coalesce(found.payload -> 'subjects', '[]'::jsonb)
                  || coalesce(clean -> 'subjects', '[]'::jsonb)) with ordinality t(e, n)
               order by t.e, t.n) d) r
          where r.rk <= 20), '[]'::jsonb))
        when news_kind in ('level_available', 'rest_resolved') then clean
        else found.payload end;
      if not private.news_payload_ok(found.kind, merged) then return; end if;
      update private.player_news n set payload = merged, updated_at = now() where n.id = found.id;
      perform private.news_signal(recipient, target_campaign);
      return;
    end if;
  end if;
  select s.id into session from public.chronicle_sessions s
    where s.campaign_id = target_campaign and s.closed_at is null
    order by s.opened_at desc, s.id limit 1;
  insert into private.player_news (campaign_id, user_id, character_id, kind, module, subject_id, actor_id,
      payload, session_id, undo_keys)
    values (target_campaign, recipient, target_character, news_kind, private.news_module(news_kind), subject,
      actor, clean, session, keys);
  perform private.news_signal(recipient, target_campaign);
end;
$fn$;

/**
 * A row as its recipient reads it, or null when it must not be shown: module switched off for
 * Players, a character the viewer no longer plays, or a subject the viewer can no longer read.
 */
create or replace function private.news_view(n private.player_news, viewer uuid, modules text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare
  character_name text;
  title text;
  picture text;
  entries jsonb;
  shown jsonb := n.payload;
  subject jsonb;
  target uuid;
begin
  if n.user_id is distinct from viewer or n.created_at <= now() - interval '30 days'
      or n.created_at < private.news_visible_from()
      or not n.module = any(coalesce(modules, '{}'::text[])) then
    return null; end if;
  if n.character_id is not null then
    select c.name into character_name from public.characters c
      where c.campaign_id = n.campaign_id and c.id = n.character_id and c.user_id = viewer;
    if character_name is null then return null; end if;
  end if;
  if n.kind in ('quest_revealed', 'quest_changed') then
    if not exists (select 1 from public.quests q where q.campaign_id = n.campaign_id and q.id = n.subject_id) then
      return null; end if;
    title := private.quest_visible(n.subject_id) ->> 'title';
    if title is null then return null; end if;
    subject := jsonb_build_object('title', title);
  elsif n.kind = 'shop_opened' then
    if not private.shop_visible(n.subject_id, n.character_id) then return null; end if;
    select s.name, s.image_path into title, picture from public.shops s
      where s.campaign_id = n.campaign_id and s.id = n.subject_id;
    if title is null then return null; end if;
    subject := jsonb_build_object('title', title, 'picture_path', picture);
  elsif n.kind = 'chronicle_revealed' then
    select coalesce(jsonb_agg(x.entry order by x.k), '[]'::jsonb) into entries from (
      select s.k, case s.e ->> 'type'
          when 'person' then (select jsonb_build_object('type', 'person', 'id', p.id, 'title', p.name)
            from public.chronicle_people p
            where p.campaign_id = n.campaign_id and p.id = (s.e ->> 'id')::uuid and not p.dm_only)
          when 'chapter' then (select jsonb_build_object('type', 'chapter', 'id', h.id, 'title', h.title,
              'episode', h.episode)
            from public.chronicle_chapters h
            where h.campaign_id = n.campaign_id and h.id = (s.e ->> 'id')::uuid)
        end entry
      from jsonb_array_elements(coalesce(n.payload -> 'subjects', '[]'::jsonb)) with ordinality s(e, k)) x
      where x.entry is not null;
    if jsonb_array_length(entries) = 0 then return null; end if;
    shown := jsonb_build_object('subjects', (select jsonb_agg(jsonb_build_object('type', e ->> 'type', 'id', e -> 'id')
      order by k) from jsonb_array_elements(entries) with ordinality t(e, k)));
    subject := jsonb_build_object('title', entries -> 0 ->> 'title', 'entries', entries);
  elsif n.kind in ('item_received', 'item_removed') then
    select d.image_path into picture from public.item_definitions d
      where d.campaign_id = n.campaign_id and d.id = (n.payload #>> '{items,0,definition_id}')::uuid;
    subject := jsonb_build_object('title', n.payload #>> '{items,0,name}', 'picture_path', picture);
  elsif n.kind = 'order_decided' then
    subject := jsonb_build_object('title', n.payload ->> 'shop_name');
  elsif n.kind = 'proposal_decided' then
    select d.image_path into picture from public.item_definitions d
      where d.campaign_id = n.campaign_id and d.id = (n.payload ->> 'definition_id')::uuid;
    subject := jsonb_build_object('title', n.payload ->> 'item_name', 'picture_path', picture);
  elsif n.kind in ('trade_ended', 'trade_invited') then
    subject := jsonb_build_object('title', n.payload ->> 'partner_name');
  end if;
  -- What touching the row opens, only while the viewer may still see it.
  target := case
    when n.kind in ('quest_revealed', 'quest_changed', 'shop_opened') then n.subject_id
    when n.kind = 'chronicle_revealed' then (entries -> 0 ->> 'id')::uuid
    when n.kind in ('item_received', 'item_removed') then (select i.id from public.inventory_items i
      where i.campaign_id = n.campaign_id and i.character_id = n.character_id
        and i.id = (n.payload #>> '{items,0,item_id}')::uuid and i.quantity > 0)
    when n.kind = 'order_decided' then (select o.id from public.shop_orders o
      where o.campaign_id = n.campaign_id and o.id = n.subject_id and o.character_id = n.character_id)
    when n.kind = 'proposal_decided' then (select p.id from public.item_proposals p
      where p.campaign_id = n.campaign_id and p.id = n.subject_id and p.character_id = n.character_id)
    when n.kind in ('trade_ended', 'trade_invited') then (select t.id from public.trades t
      where t.campaign_id = n.campaign_id and t.id = n.subject_id
        and n.character_id in (t.initiator_character, t.partner_character))
    else n.character_id end;
  return jsonb_build_object('id', n.id, 'kind', n.kind, 'module', n.module, 'subject_id', target,
    'character_id', n.character_id, 'character_name', character_name,
    -- Someone outside the members (a super admin through admin access) reads as the DM, unnamed.
    'actor_name', (select p.username from public.profiles p where p.user_id = n.actor_id
      and exists (select 1 from public.campaign_members m
        where m.campaign_id = n.campaign_id and m.user_id = n.actor_id)),
    'actor_role', coalesce((select m.role from public.campaign_members m
      where m.campaign_id = n.campaign_id and m.user_id = n.actor_id),
      case when n.actor_id is not null then 'dm' end),
    'payload', shown, 'subject', subject, 'created_at', n.created_at, 'updated_at', n.updated_at,
    'session', (select jsonb_build_object('id', s.id, 'episode', s.episode, 'opened_at', s.opened_at)
      from public.chronicle_sessions s where s.campaign_id = n.campaign_id and s.id = n.session_id),
    'seen', n.seen_at is not null,
    'card_pending', n.kind = 'item_received' and n.card_shown_at is null and n.seen_at is null and n.undone_at is null,
    'undone', n.undone_at is not null);
end;
$fn$;

/** The caller's active role in the campaign; Forbidden for anyone else and for OAuth tokens. */
create or replace function private.news_role(target_campaign uuid) returns text
language plpgsql stable security definer set search_path = '' as $fn$
declare found_role text;
begin
  if auth.uid() is null or target_campaign is null or mcp.oauth_client() is not null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select m.role into found_role from public.campaign_members m
    where m.campaign_id = target_campaign and m.user_id = auth.uid() and m.active;
  if found_role is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  return found_role;
end;
$fn$;

/**
 * The tray, newest first: max_rows (1..100) rows updated before before_at within the last 30 days,
 * plus any row sharing the oldest returned instant. {rows, next_before}. A DM gets no rows.
 */
create or replace function public.list_my_news(target_campaign uuid, before_at timestamptz default null,
  max_rows integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  modules text[];
  oldest timestamptz;
  n integer;
  player boolean;
begin
  player := private.news_role(target_campaign) = 'player';
  if max_rows is null or max_rows not between 1 and 100 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if not player then return jsonb_build_object('rows', '[]'::jsonb, 'next_before', null); end if;
  select c.player_modules into modules from public.campaigns c where c.id = target_campaign;
  select min(x.updated_at), count(*) into oldest, n from (select r.updated_at from private.player_news r
      where r.user_id = viewer and r.campaign_id = target_campaign
        and r.created_at > now() - interval '30 days' and r.created_at >= private.news_visible_from()
        and (before_at is null or r.updated_at < before_at)
      order by r.updated_at desc, r.id desc limit max_rows) x;
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(v.j order by v.updated_at desc, v.id desc) from (
        select r.updated_at, r.id, private.news_view(r, viewer, modules) j from private.player_news r
         where r.user_id = viewer and r.campaign_id = target_campaign
           and r.created_at > now() - interval '30 days' and r.created_at >= private.news_visible_from()
           and (before_at is null or r.updated_at < before_at)
           and r.updated_at >= oldest) v
      where v.j is not null), '[]'::jsonb),
    'next_before', case when n = max_rows and exists (select 1 from private.player_news r
        where r.user_id = viewer and r.campaign_id = target_campaign
          and r.created_at > now() - interval '30 days' and r.created_at >= private.news_visible_from() and r.updated_at < oldest)
      then oldest end);
end;
$fn$;

/**
 * Counts for the bell, the bar dots and the loot card: one row per campaign where the caller is an
 * active Player (all of them when target_campaign is null). unseen: visible rows not seen and not
 * undone; modules: modules with visible rows newer than the caller's last visit; cards: loot rows
 * whose card was not shown and that were not seen in the tray. A DM of target_campaign gets zeros.
 */
create or replace function public.news_summary(target_campaign uuid default null)
returns table(campaign_id uuid, unseen integer, modules text[], cards integer, latest_at timestamptz)
language plpgsql stable security definer set search_path = '' as $fn$
#variable_conflict use_column
declare viewer uuid := auth.uid();
begin
  if viewer is null or mcp.oauth_client() is not null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if target_campaign is not null and private.news_role(target_campaign) <> 'player' then
    return query select target_campaign, 0, '{}'::text[], 0, null::timestamptz;
    return;
  end if;
  return query
    select m.campaign_id, coalesce(s.unseen, 0)::integer, coalesce(s.modules, '{}'::text[]),
        coalesce(s.cards, 0)::integer, s.latest_at
      from public.campaign_members m join public.campaigns c on c.id = m.campaign_id
      left join lateral (
        select count(*) filter (where v.seen_at is null and v.undone_at is null) unseen,
            array_agg(distinct v.module order by v.module) filter (where v.undone_at is null
              and v.updated_at > coalesce((select r.seen_at from private.player_news_reads r
                where r.user_id = viewer and r.campaign_id = m.campaign_id and r.module = v.module),
                '-infinity'::timestamptz)) modules,
            count(*) filter (where v.kind = 'item_received' and v.card_shown_at is null
              and v.seen_at is null and v.undone_at is null) cards,
            max(v.updated_at) latest_at
          from (select n.module, n.kind, n.seen_at, n.undone_at, n.card_shown_at, n.updated_at
              from private.player_news n
             where n.user_id = viewer and n.campaign_id = m.campaign_id
               and n.created_at > now() - interval '30 days' and n.created_at >= private.news_visible_from()
               and private.news_view(n, viewer, c.player_modules) is not null) v) s on true
     where m.user_id = viewer and m.active and m.role = 'player'
       and (target_campaign is null or m.campaign_id = target_campaign)
     order by m.campaign_id;
end;
$fn$;

/** Opening the tray: rows updated up to shown_until are seen. Returns how many were marked. */
create or replace function public.mark_news_seen(target_campaign uuid, shown_until timestamptz) returns integer
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); marked integer; player boolean;
begin
  player := private.news_role(target_campaign) = 'player';
  if shown_until is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  if not player then return 0; end if;
  update private.player_news n set seen_at = now()
    where n.id in (select x.id from private.player_news x
      where x.user_id = viewer and x.campaign_id = target_campaign and x.seen_at is null
        and x.updated_at <= shown_until and x.created_at >= private.news_visible_from()
      for update skip locked);
  get diagnostics marked = row_count;
  if marked > 0 then perform private.news_signal(viewer, target_campaign); end if;
  return marked;
end;
$fn$;

/** Entering a module clears its dot. */
create or replace function public.mark_news_module_seen(target_campaign uuid, target_module text) returns void
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); player boolean; previous timestamptz;
begin
  player := private.news_role(target_campaign) = 'player';
  if target_module is null or target_module not in ('inventory', 'shops', 'quests', 'chronicles', 'party') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if not player then return; end if;
  select r.seen_at into previous from private.player_news_reads r
    where r.user_id = viewer and r.campaign_id = target_campaign and r.module = target_module;
  insert into private.player_news_reads as r (user_id, campaign_id, module, seen_at)
    values (viewer, target_campaign, target_module, now())
    on conflict (user_id, campaign_id, module) do update set seen_at = greatest(r.seen_at, excluded.seen_at);
  -- Other devices hear of it only when a dot actually cleared.
  if exists (select 1 from private.player_news n
      where n.user_id = viewer and n.campaign_id = target_campaign and n.module = target_module
        and n.undone_at is null and n.created_at > now() - interval '30 days' and n.created_at >= private.news_visible_from()
        and n.updated_at > coalesce(previous, '-infinity'::timestamptz)) then
    perform private.news_signal(viewer, target_campaign);
  end if;
end;
$fn$;

/** The loot card was closed: its rows (at most 20 of the caller's) are shown and seen. */
create or replace function public.mark_news_card_shown(target_campaign uuid, news_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); player boolean; marked integer;
begin
  player := private.news_role(target_campaign) = 'player';
  if news_ids is null or cardinality(news_ids) not between 1 and 20 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if not player then return; end if;
  update private.player_news n set card_shown_at = coalesce(n.card_shown_at, now()),
      seen_at = coalesce(n.seen_at, now())
    where n.id in (select x.id from private.player_news x
      where x.id = any(news_ids) and x.user_id = viewer and x.campaign_id = target_campaign
        and (x.card_shown_at is null or x.seen_at is null)
      for update skip locked);
  get diagnostics marked = row_count;
  if marked > 0 then perform private.news_signal(viewer, target_campaign); end if;
end;
$fn$;

revoke all on function private.news_visible_from(), private.news_module(text), private.news_precedence(text), private.news_personal(text),
  private.news_payload_ok(text, jsonb), private.news_guard(), private.news_signal(uuid, uuid),
  private.news_items(jsonb, jsonb), private.news_gold(jsonb, jsonb),
  private.news_fold(text, jsonb, text, jsonb), private.news_players(uuid),
  private.news_put(uuid, uuid, uuid, text, uuid, jsonb), private.news_view(private.player_news, uuid, text[]),
  private.news_role(uuid)
  from public, anon, authenticated;
revoke all on function public.list_my_news(uuid, timestamptz, integer), public.news_summary(uuid),
  public.mark_news_seen(uuid, timestamptz), public.mark_news_module_seen(uuid, text),
  public.mark_news_card_shown(uuid, uuid[])
  from public, anon;
grant execute on function public.list_my_news(uuid, timestamptz, integer), public.news_summary(uuid),
  public.mark_news_seen(uuid, timestamptz), public.mark_news_module_seen(uuid, text),
  public.mark_news_card_shown(uuid, uuid[])
  to authenticated;
$ddl$;
begin
  execute ddl;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.campaign_members') is null
        or to_regclass('pre.characters') is null
        or to_regclass('pre.chronicle_sessions') is null
        or to_regclass('pre.chronicle_people') is null
        or to_regclass('pre.chronicle_chapters') is null
        or to_regclass('pre.quests') is null
        or to_regclass('pre.shops') is null
        or to_regclass('pre.item_definitions') is null
        or to_regclass('pre.profiles') is null
        or to_regprocedure('pre_private.quest_visible(uuid)') is null
        or to_regprocedure('pre_private.shop_visible(uuid,uuid)') is null
        or to_regprocedure('mcp.oauth_client()') is null then
      raise exception 'Incomplete PRE prerequisites for player news';
    end if;
    execute pre_admin.remap(ddl);
    -- PRE opens at apply; running the file again keeps the moment it opened.
    update pre_private.news_settings set visible_from = now() where visible_from = 'infinity';
  end if;
end;
$migration$;

-- The release gate is the owner's alone, also against the service role; the PRE refresh never
-- copies production's gate over PRE's (owner-only maintenance).
do $etl$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke all on private.news_settings from service_role';
    if to_regclass('pre_private.news_settings') is not null then
      execute 'revoke all on pre_private.news_settings from service_role';
    end if;
  end if;
  if to_regclass('pre_admin.etl_schema_only') is null then return; end if;
  insert into pre_admin.etl_schema_only (source_schema, source_table, reason) values
    ('private', 'news_settings', 'RYT-254: PRE keeps its own player news release gate')
    on conflict (source_schema, source_table) do nothing;
end;
$etl$;

-- A PRE refresh leaves the gate open from the refresh on: PRE shows only what happens after it.
-- pre_admin.refresh is patched in place before its final report, as 20270212120000 patched it.
do $refresh$
declare
  def text;
  anchor constant text := 'return jsonb_build_object(''dryRun'',false';
  step constant text := 'insert into pre_private.news_settings (id, visible_from) values (true, now()) '
    'on conflict (id) do update set visible_from = excluded.visible_from;';
begin
  if to_regprocedure('pre_admin.refresh(boolean,boolean)') is null then return; end if;
  def := pg_get_functiondef('pre_admin.refresh(boolean,boolean)'::regprocedure);
  if strpos(def, 'pre_private.news_settings') > 0 then return; end if;
  if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'pre_admin.refresh changed: one final report expected'; end if;
  execute replace(def, anchor, step || chr(10) || '  ' || anchor);
end;
$refresh$;

-- Realtime follows the secret-free signal, and an OAuth token never reads it (both environments).
do $realtime$
declare env text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(format('%I.news_signals', env)) is null then continue; end if;
    if not exists (select 1 from pg_policies where schemaname = env
        and tablename = 'news_signals' and policyname = 'mcp_first_party') then
      execute format('create policy mcp_first_party on %I.news_signals as restrictive '
        'for select to authenticated using ((select mcp.first_party()))', env);
    end if;
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
        and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
          and schemaname = env and tablename = 'news_signals') then
      execute format('alter publication supabase_realtime add table %I.news_signals', env);
    end if;
  end loop;
end;
$realtime$;
