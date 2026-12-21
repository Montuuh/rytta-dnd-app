-- RYT-255: the DM command centre shows what is going on now (owner decisions M1-M11 and R1-R7 of
-- 21 December 2026).
--
-- What.
--   - public.get_dm_home(target_campaign): one DM-only read for the landing, with what has no
--     cheaper source: the five oldest pending shop orders (with whether a Player offered a price, so
--     only orders at the listed price settle in place, R7), the counts of pending orders, pending item
--     proposals, live sent invitations and active Players without a character, and the facts of the
--     preparation card for every campaign, older ones included (M9). Every count except prep.players
--     (at most the member quota) is capped at 1000 (1000 reads "1000 or more").
--   - public.open_chronicle_session(target_campaign, request_id): the DM opens the live session
--     explicitly ("Empezar sesión", M3). It returns the open session when there is one, so one session
--     stays open per campaign; otherwise it opens one for the next episode under the same quota of
--     1000 sessions as add_chronicle_live_note. It bumps no signal: like a DM-only note, a session
--     with no shared note stays out of Players' sight, and other DM devices see it on their poll.
--     The DM may do it with the chronicles module off for Players (R1): chronicle_gate admits the DM.
--     Returns get_chronicle_live as the DM reads it, plus opened (whether this request opened it).
--   - public.campaign_starts.origin: 'created' (the RYT-246 creation, the default, so every existing
--     row keeps its meaning) or 'hidden' (an older campaign whose DM hid the card). Nothing is written
--     for existing campaigns by this migration (K1 as revised by M9); a 'hidden' row appears only when
--     their DM presses Ocultar.
--   - update_campaign_start('hide_prep') stores the choice for a campaign without a start record
--     (an upsert of a 'hidden' row); 'close_notice' still needs a 'created' row. get_campaign_start
--     and undo_starter_items read 'created' rows only, so for an older campaign they answer as before
--     (null; Invalid request) and the storeroom notice and the starting kit logic are untouched.
--     Signatures and outputs do not change.
--   - Index shop_orders_pending (campaign_id, created_at) where status = 'pending'.
--
-- Cost of get_dm_home: one round trip, one DM check, each part an index read bounded per campaign:
--   orders: shop_orders_pending (new), then per order (at most 5) the shops and characters primary
--     keys and shop_order_lines_order_id_fk (campaign_id, order_id) with item_definitions' key;
--   proposals: item_proposals_campaign (campaign_id, status, created_at);
--   invitations: campaign_invitation_pending (campaign_id, email) where status = 'pending';
--   Players: campaign_members' key (campaign_id, user_id) and characters_member_idx;
--   prep: campaign_starts' key, item_definitions (campaign_id, id), encounters_campaign,
--     chronicle_sessions_open / chronicle_sessions_chapter (campaign_id leading).
--
-- Actor matrix.
--   anon: no execution of any function here, no access to campaign_starts.
--   outsider, inactive member, Player, DM of another campaign: Forbidden on get_dm_home,
--     open_chronicle_session and update_campaign_start (hide_prep included).
--   active DM of the campaign (also through admin access): all three.
--   public.campaign_starts keeps no client grant.
--
-- Idempotency and races. open_chronicle_session takes the campaign row lock (as every live notes
-- RPC does) and records its request in private.inventory_requests (private.shop_claim): the same
-- request again returns the current live state and the first answer's opened flag; another
-- account or call under that id is Request mismatch. The partial unique index chronicle_sessions_open
-- keeps one open session per campaign. hide_prep is a single insert ... on conflict.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. Nothing existing is deleted or rewritten. To undo: drop get_dm_home and
-- open_chronicle_session and the index shop_orders_pending, apply again get_campaign_start,
-- update_campaign_start and undo_starter_items from 20270211120000_campaign_ready_to_play.sql, then
-- delete from public.campaign_starts where origin = 'hidden' and drop the column origin.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.campaign_starts add column if not exists origin text not null default 'created';
alter table public.campaign_starts drop constraint if exists campaign_starts_origin_valid;
alter table public.campaign_starts add constraint campaign_starts_origin_valid
  check (origin in ('created', 'hidden'));
comment on column public.campaign_starts.origin is
  'RYT-255: created (RYT-246 creation) or hidden (an older campaign whose DM hid the prep card).';

create index if not exists shop_orders_pending on public.shop_orders (campaign_id, created_at)
  where status = 'pending';

/** The start of a new campaign for its DM: null for campaigns created before RYT-246. Replaces
 * 20270211120000_campaign_ready_to_play.sql; a 'hidden' row is not a start. */
create or replace function public.get_campaign_start(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare s public.campaign_starts;
begin
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into s from public.campaign_starts x
    where x.campaign_id = target_campaign and x.origin = 'created';
  if s.campaign_id is null then return null; end if;
  return jsonb_build_object(
    'starter_count', cardinality(s.starter_item_ids),
    'starter_live', (select count(*) from public.item_definitions d
      where d.campaign_id = target_campaign and d.id = any(s.starter_item_ids) and not d.archived),
    'starter_notice', s.starter_notice,
    'prep_hidden', s.prep_hidden,
    'storeroom_live', (select count(*) from public.item_definitions d
      where d.campaign_id = target_campaign and not d.archived),
    'session_started', exists (select 1 from public.chronicle_sessions x where x.campaign_id = target_campaign)
      or exists (select 1 from public.encounters e
        where e.campaign_id = target_campaign and e.status <> 'draft'));
end;
$fn$;

/** Closes the storeroom notice or hides the prep card, for every DM of the campaign. Idempotent.
 * Hiding works for every campaign: one without a start record gets a 'hidden' row. Replaces
 * 20270211120000_campaign_ready_to_play.sql. */
create or replace function public.update_campaign_start(target_campaign uuid, change text) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
begin
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if change is null or change not in ('close_notice', 'hide_prep') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if change = 'close_notice' then
    perform 1 from public.campaign_starts s
      where s.campaign_id = target_campaign and s.origin = 'created' for update;
    if not found then raise exception 'Invalid request' using errcode = '22023'; end if;
    update public.campaign_starts s set starter_notice = 'closed'
     where s.campaign_id = target_campaign and s.starter_notice = 'open';
  else
    insert into public.campaign_starts as s (campaign_id, origin, prep_hidden)
      values (target_campaign, 'hidden', true)
      on conflict (campaign_id) do update set prep_hidden = true where not s.prep_hidden;
  end if;
  return public.get_campaign_start(target_campaign);
end;
$fn$;

/** Takes the basic set brought in at creation out of the storeroom (archives exactly those items).
 * Replaces 20270211120000_campaign_ready_to_play.sql; a 'hidden' row has no basic set. */
create or replace function public.undo_starter_items(target_campaign uuid, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare ids uuid[]; result jsonb;
begin
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select s.starter_item_ids into ids from public.campaign_starts s
    where s.campaign_id = target_campaign and s.origin = 'created' for update;
  if ids is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select coalesce(array_agg(d.id order by d.id), '{}') into ids from public.item_definitions d
    where d.campaign_id = target_campaign and d.id = any(ids);
  if cardinality(ids) = 0 then
    result := jsonb_build_object('changed', '[]'::jsonb, 'changed_count', 0, 'unchanged_count', 0,
      'archived_listings', 0);
  else
    result := public.set_items_archived(target_campaign, ids, true, undo_starter_items.request_id);
  end if;
  update public.campaign_starts s set starter_notice = 'undone' where s.campaign_id = target_campaign;
  return result;
end;
$fn$;

/** What waits on the DM and the facts of the preparation card, in one read for the landing. */
create or replace function public.get_dm_home(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare s public.campaign_starts;
begin
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into s from public.campaign_starts x where x.campaign_id = target_campaign;
  return jsonb_build_object(
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'created_at', p.created_at,
        'kind', p.kind, 'shop_id', p.shop_id, 'shop_name', sh.name, 'character_id', p.character_id,
        'character_name', ch.name, 'total', p.total, 'line_count', coalesce(l.line_count, 0),
        'first_item', l.first_item, 'first_item_translations', l.first_translations,
        'offered', coalesce(l.offered, false)) order by p.created_at, p.id)
      from (select o.* from public.shop_orders o
              where o.campaign_id = target_campaign and o.status = 'pending'
              order by o.created_at, o.id limit 5) p
      join public.shops sh on sh.id = p.shop_id
      join public.characters ch on ch.id = p.character_id
      left join lateral (select count(*)::integer line_count,
          bool_or(ln.offered_price is not null and ln.offered_price <> ln.unit_price) offered,
          (array_agg(d.name order by d.name, ln.id))[1] first_item,
          (array_agg(d.translations order by d.name, ln.id))[1] first_translations
        from public.shop_order_lines ln join public.item_definitions d on d.id = ln.definition_id
        where ln.campaign_id = target_campaign and ln.order_id = p.id) l on true), '[]'::jsonb),
    'orders_pending', (select count(*) from (select 1 from public.shop_orders o
      where o.campaign_id = target_campaign and o.status = 'pending' limit 1000) x),
    'proposals_pending', (select count(*) from (select 1 from public.item_proposals r
      where r.campaign_id = target_campaign and r.status = 'pending' limit 1000) x),
    'invitations_pending', (select count(*) from (select 1 from public.campaign_invitations i
      where i.campaign_id = target_campaign and i.status = 'pending' and i.expires_at > now()
      limit 1000) x),
    'unlinked_players', (select count(*) from (select 1 from public.campaign_members m
      where m.campaign_id = target_campaign and m.active and m.role = 'player'
        and not exists (select 1 from public.characters c where c.campaign_id = target_campaign
          and c.user_id = m.user_id and c.archived_at is null) limit 1000) x),
    'prep', jsonb_build_object(
      'recorded', coalesce(s.origin = 'created', false),
      'hidden', coalesce(s.prep_hidden, false),
      'players', (select count(*) from public.campaign_members m
        where m.campaign_id = target_campaign and m.active and m.role = 'player'),
      'storeroom_live', (select count(*) from (select 1 from public.item_definitions d
        where d.campaign_id = target_campaign and not d.archived limit 1000) x),
      'encounters', (select count(*) from (select 1 from public.encounters e
        where e.campaign_id = target_campaign limit 1000) x),
      'session_started', exists (select 1 from public.chronicle_sessions x where x.campaign_id = target_campaign)
        or exists (select 1 from public.encounters e
          where e.campaign_id = target_campaign and e.status <> 'draft')));
end;
$fn$;

/** The DM opens the campaign's live session, or gets the one already open. Idempotent on the
 * request id. Returns get_chronicle_live as the DM reads it, plus opened. */
create or replace function public.open_chronicle_session(target_campaign uuid, request_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  payload jsonb := jsonb_build_array('open_chronicle_session', target_campaign);
  prior jsonb; open_id uuid; opened boolean := false;
begin
  if not dm then raise exception 'Forbidden' using errcode = '42501'; end if;
  if open_chronicle_session.request_id is null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  prior := private.shop_claim(open_chronicle_session.request_id, payload);
  if prior is not null then
    return public.get_chronicle_live(target_campaign)
      || jsonb_build_object('opened', coalesce((prior ->> 'opened')::boolean, false));
  end if;
  select s.id into open_id from public.chronicle_sessions s
    where s.campaign_id = target_campaign and s.closed_at is null;
  if open_id is null then
    if (select count(*) from public.chronicle_sessions x where x.campaign_id = target_campaign) >= 1000 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.chronicle_sessions (id, campaign_id, episode, opened_by, opened_at)
      values (gen_random_uuid(), target_campaign, private.chronicle_live_next_episode(target_campaign),
        (select auth.uid()), now())
      returning id into open_id;
    opened := true;
    -- No live signal: Players must not learn of a session before its first shared note.
  end if;
  perform private.inventory_finish(open_chronicle_session.request_id, payload,
    jsonb_build_object('session_id', open_id, 'opened', opened));
  return public.get_chronicle_live(target_campaign) || jsonb_build_object('opened', opened);
end;
$fn$;

revoke all on function public.get_campaign_start(uuid), public.update_campaign_start(uuid, text),
  public.undo_starter_items(uuid, uuid), public.get_dm_home(uuid),
  public.open_chronicle_session(uuid, uuid) from public, anon;
grant execute on function public.get_campaign_start(uuid), public.update_campaign_start(uuid, text),
  public.undo_starter_items(uuid, uuid), public.get_dm_home(uuid),
  public.open_chronicle_session(uuid, uuid) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.campaign_starts') is null
        or to_regclass('pre.shop_orders') is null
        or to_regclass('pre.shop_order_lines') is null
        or to_regclass('pre.shops') is null
        or to_regclass('pre.item_proposals') is null
        or to_regclass('pre.campaign_invitations') is null
        or to_regclass('pre.item_definitions') is null
        or to_regclass('pre.encounters') is null
        or to_regclass('pre.chronicle_sessions') is null
        or to_regclass('pre_private.inventory_requests') is null
        or to_regprocedure('pre.get_chronicle_live(uuid)') is null
        or to_regprocedure('pre.set_items_archived(uuid,uuid[],boolean,uuid)') is null
        or to_regprocedure('pre_private.chronicle_gate(uuid)') is null
        or to_regprocedure('pre_private.chronicle_live_next_episode(uuid)') is null
        or to_regprocedure('pre_private.shop_claim(uuid,jsonb)') is null
        or to_regprocedure('pre_private.inventory_finish(uuid,jsonb,jsonb)') is null then
      raise exception 'Incomplete PRE command centre prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
