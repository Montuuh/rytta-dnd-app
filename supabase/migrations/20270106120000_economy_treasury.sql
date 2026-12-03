-- RYT-208: economy Treasury, phase 1 (docs/economy-design.md sections 5, 7, 8 and 11; ADR 064).
--
-- What.
--   - public.economy_charters: one row per campaign with what "normal" means there (wealth and
--     magic factors, price index, tolerance, reward moments per level, an optional custom wealth
--     curve) and a revision. No row means the defaults (×1, ×1, ×1, normal, 8, no curve) at
--     revision 0.
--   - public.economy_acknowledgements: findings the DM marked as intended: rule id, subject and a
--     fingerprint of the inputs, the rules version and an optional note. One per (campaign, rule,
--     subject); a campaign keeps at most 500.
--   - public.get_economy_snapshot(campaign, since): everything the Treasury rules read, in one
--     read-only round trip: charter, party level and its level-up time, the highest complete sheet
--     level, active and absent characters (archived and a Player's inactive characters excluded)
--     with level and gold, holdings per character, definition and source, the definitions held,
--     listed or valued with their pack price, the mundane weapon/armor/shield prices of the enabled
--     packs, open and closed shops with access and modifiers, their listings (definitions, shops
--     and listings carry their revision for the fixes of RYT-209), gold flows since a
--     date per character and kind, purses at the last six level-ups, quest counts and the
--     acknowledgements. Bounded: 300 characters, 5000 holdings, 2000 definitions, 300 pack bases,
--     100 shops, 2000 listings; going over a limit truncates in a stable order and names the part
--     in `partial` ('characters', 'holdings', 'definitions', 'listings'). Flows look back to `since`
--     (at most now), else the last party_level event, else 90 days, and never past 365 days
--     ('history' in `partial` when that clamp applies). "Manual" flows are
--     reconstructed from character_resources events whose time matches no order or trade.
--   - public.save_economy_charter: creates (expected revision 0) or replaces the charter with a
--     revision check. public.acknowledge_finding: upserts on (campaign, rule, subject), keeping the
--     existing id and stamping created_at as the acceptance time. public.revoke_acknowledgement:
--     deletes it; revoking one already gone (or of another campaign) succeeds and changes nothing.
--   - private.economy_charter_json, private.economy_ack_json and private.economy_pack_prices (the
--     SQL mirror of itemReference in src/features/inventory/domain/pack-items.ts: enabled, offered
--     item packs at the campaign's pinned version, hidden items left out, the first pack in the
--     campaign's order wins a key; tested for parity).
--
-- Actor matrix.
--   anon: no table access, no function execution.
--   outsider, inactive member, Player, DM of another campaign: no table access; every RPC raises
--     Forbidden (42501). Players never receive the snapshot, the charter, values or findings.
--   active DM of the campaign, and a super admin with open admin access (private.is_campaign_dm):
--     reads the snapshot and writes the charter and acknowledgements.
--
-- Writes. Every write takes the campaign lock, needs a request id and is idempotent through
-- private.campaign_requests: the same id and payload replays the stored result; the same id with
-- another payload or by another account raises Request mismatch (22023). Invalid values raise
-- Invalid request (22023), an old revision Stale revision (P0001), the 501st acknowledgement Quota
-- exceeded (P0001). No money moves here: the Treasury only reads; fixes go through the existing
-- shop and item RPCs.
--
-- Data. Two new tables with no client grants, RLS on and no policies; nothing existing changes.
-- No sequences, identity columns, views, generated columns or custom types (PRE ETL).
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table if not exists public.economy_charters (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  wealth_factor numeric(4,2) not null default 1 check (wealth_factor between 0.25 and 8),
  magic_factor numeric(3,2) not null default 1 check (magic_factor between 0 and 3),
  price_index numeric(3,2) not null default 1 check (price_index between 0.5 and 3),
  tolerance text not null default 'normal' check (tolerance in ('strict', 'normal', 'loose')),
  rewards_per_level smallint not null default 8 check (rewards_per_level between 1 and 40),
  custom_curve jsonb check (custom_curve is null or (jsonb_typeof(custom_curve) = 'array'
    and jsonb_array_length(custom_curve) between 1 and 20 and octet_length(custom_curve::text) <= 2048)),
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  updated_at timestamptz not null default now()
);
alter table public.economy_charters enable row level security;
revoke all on public.economy_charters from public, anon, authenticated;
comment on table public.economy_charters is
  'RYT-208 economic charter per campaign (DM only). No client grants: get_economy_snapshot and save_economy_charter only.';

create table if not exists public.economy_acknowledgements (
  id uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  rule text not null check (rule ~ '^[MCDH][0-9]$'),
  subject text not null check (subject ~ '^[a-z0-9:|-]{1,240}$'),
  fingerprint text not null check (fingerprint ~ '^[a-z0-9:._|-]{1,240}$'),
  rules_version smallint not null check (rules_version >= 1),
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  unique (campaign_id, rule, subject)
);
alter table public.economy_acknowledgements enable row level security;
revoke all on public.economy_acknowledgements from public, anon, authenticated;
comment on table public.economy_acknowledgements is
  'RYT-208 Treasury findings the DM accepted as intended (DM only). No client grants: acknowledge_finding and revoke_acknowledgement only.';

/** The campaign's charter, or the defaults at revision 0 when it has none. */
create or replace function private.economy_charter_json(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return coalesce((select jsonb_build_object(
      'wealth_factor', c.wealth_factor, 'magic_factor', c.magic_factor, 'price_index', c.price_index,
      'tolerance', c.tolerance, 'rewards_per_level', c.rewards_per_level,
      'custom_curve', c.custom_curve, 'revision', c.revision)
    from public.economy_charters c where c.campaign_id = target_campaign),
    jsonb_build_object('wealth_factor', 1.00, 'magic_factor', 1.00, 'price_index', 1.00,
      'tolerance', 'normal', 'rewards_per_level', 8, 'custom_curve', null, 'revision', 0));
end;
$fn$;

create or replace function private.economy_ack_json(target_acknowledgement uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  return (select jsonb_build_object('id', a.id, 'rule', a.rule, 'subject', a.subject,
      'fingerprint', a.fingerprint, 'rules_version', a.rules_version, 'note', a.note,
      'created_at', a.created_at)
    from public.economy_acknowledgements a where a.id = target_acknowledgement);
end;
$fn$;

/**
 * The pack price of every item the campaign's enabled item packs offer, by the basic_key a
 * storeroom item imported from it carries (itemReference): the legacy key of the SRD and Rytta
 * basics, the entry key in the SRD pack, `<pack ref>--<entry key>` elsewhere. Entries whose index
 * would not read in the app are left out; the first pack in the campaign's order wins a key.
 */
create or replace function private.economy_pack_prices(target_campaign uuid)
returns table(key text, category text, rarity text, cost_cp bigint, lot_quantity integer,
  lot_cp bigint, properties jsonb)
language plpgsql stable security definer set search_path = '' as $fn$
declare srd uuid := private.content_srd_pack();
begin
  return query
  select distinct on (x.ref_key) x.ref_key, x.category, x.rarity, x.cost_cp, x.lot_quantity, x.lot_cp,
      x.properties
    from (select
        case when jsonb_typeof(i.ix -> 'key') = 'string' and (p.id = srd or p.slug = 'rytta-basics')
               then i.ix ->> 'key'
             when p.id = srd then a.key
             else private.content_pack_ref(p.id) || '--' || a.key end ref_key,
        i.ix ->> 'category' category,
        coalesce(i.ix ->> 'rarity', 'common') rarity,
        coalesce(v.cost, 0)::bigint cost_cp,
        v.lot_quantity::integer lot_quantity,
        v.lot_cost::bigint lot_cp,
        case when jsonb_typeof(i.ix -> 'properties') = 'object' then i.ix -> 'properties'
          else '{}'::jsonb end properties,
        (p.id = srd) is true is_srd, p.title_en, p.id pack_id, a.key entry_key
      from public.campaign_content c
      join public.content_packs p on p.id = c.pack_id
      cross join lateral private.content_at(p.id, 'items', c.version) a
      cross join lateral (select case when jsonb_typeof(a.data -> 'index') = 'object'
          then a.data -> 'index' end ix) i
      -- Numbers only where the JSON holds a number, so no cast can fail on odd pack data.
      cross join lateral (select
          case when jsonb_typeof(i.ix -> 'costCp') = 'number' then (i.ix ->> 'costCp')::numeric end cost,
          case when jsonb_typeof(i.ix -> 'pack' -> 'quantity') = 'number'
            then (i.ix -> 'pack' ->> 'quantity')::numeric end lot_quantity,
          case when jsonb_typeof(i.ix -> 'pack' -> 'costCp') = 'number'
            then (i.ix -> 'pack' ->> 'costCp')::numeric end lot_cost,
          case when jsonb_typeof(i.ix -> 'pack' -> 'weightLb') = 'number'
            then (i.ix -> 'pack' ->> 'weightLb')::numeric end lot_weight) v
     where c.campaign_id = target_campaign and c.category = 'items' and c.enabled
       and private.content_offered(p.id, target_campaign)
       and a.kind = 'item' and i.ix is not null
       -- What packItemIndexSchema and buildItemCatalogue require of the fields read here.
       and coalesce(nullif(btrim(coalesce(a.name_en, '')), ''), nullif(btrim(coalesce(a.name_es, '')), '')) is not null
       and i.ix ->> 'category' in ('weapon', 'armor', 'shield', 'gear', 'consumable', 'ammo', 'tool',
         'treasure', 'quest')
       and (i.ix -> 'key' is null
         or (jsonb_typeof(i.ix -> 'key') = 'string' and i.ix ->> 'key' ~ '^[a-z][A-Za-z0-9]{1,48}$'))
       and (i.ix -> 'rarity' is null
         or i.ix ->> 'rarity' in ('common', 'uncommon', 'rare', 'very_rare', 'legendary', 'artifact'))
       and (i.ix -> 'costCp' is null or (v.cost between 0 and 100000000 and v.cost = trunc(v.cost)))
       and (i.ix -> 'properties' is null or jsonb_typeof(i.ix -> 'properties') = 'object')
       and (i.ix -> 'pack' is null or (jsonb_typeof(i.ix -> 'pack') = 'object'
         and v.lot_quantity between 2 and 1000 and v.lot_quantity = trunc(v.lot_quantity)
         and v.lot_cost between 0 and 100000000 and v.lot_cost = trunc(v.lot_cost)
         and v.lot_weight >= 0))
       and not exists (select 1 from public.campaign_content_hidden h
         where h.campaign_id = target_campaign and h.pack_id = p.id and h.category = 'items'
           and h.kind = 'item' and h.key = a.key)) x
   order by x.ref_key, x.is_srd desc, x.title_en, x.pack_id, x.entry_key;
end;
$fn$;

/** What the Treasury rules read (DM and admin access only). See the header for the contract. */
create or replace function public.get_economy_snapshot(target_campaign uuid, since timestamptz default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare
  now_at timestamptz := now();
  oldest timestamptz := now() - interval '365 days';
  last_level timestamptz;
  from_at timestamptz;
  partial text[] := '{}';
  char_ids uuid[];
  shop_ids uuid[];
  listing_ids uuid[];
  def_ids uuid[];
  n integer;
  packs jsonb;
  prices jsonb;
  holdings jsonb;
  bases jsonb;
  wanted text[] := array['attackBonus', 'damageBonus', 'acBonus', 'base', 'armorType', 'dice',
    'damageType', 'rations', 'water'];
begin
  if target_campaign is null or (select auth.uid()) is null
      or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;

  select max(e.created_at) into last_level from public.campaign_events e
   where e.campaign_id = target_campaign and e.kind = 'party_level';
  from_at := least(coalesce(get_economy_snapshot.since, last_level, now_at - interval '90 days'), now_at);
  if from_at < oldest then
    from_at := oldest;
    partial := partial || 'history'::text;
  end if;

  -- Characters in play: not archived, not a Player's inactive character (absent ones are inactive).
  select coalesce(array_agg(x.id order by x.name, x.id), '{}') into char_ids
    from (select c.id, c.name from public.characters c
           where c.campaign_id = target_campaign and c.archived_at is null and (c.is_active or c.absent)
           order by c.name, c.id limit 301) x;
  if cardinality(char_ids) > 300 then
    char_ids := char_ids[1:300];
    partial := partial || 'characters'::text;
  end if;

  select count(*) into n from (select 1 from public.inventory_items i
     where i.campaign_id = target_campaign and i.character_id = any(char_ids) and i.quantity > 0
     group by i.character_id, i.definition_id, i.source limit 5001) x;
  if n > 5000 then partial := partial || 'holdings'::text; end if;
  select coalesce(jsonb_agg(jsonb_build_object('character_id', h.character_id,
      'definition_id', h.definition_id, 'source', h.source, 'quantity', h.quantity)
      order by h.character_id, h.definition_id, h.source), '[]'::jsonb) into holdings
    from (select i.character_id, i.definition_id, i.source, sum(i.quantity)::integer quantity
            from public.inventory_items i
           where i.campaign_id = target_campaign and i.character_id = any(char_ids) and i.quantity > 0
           group by i.character_id, i.definition_id, i.source
           order by i.character_id, i.definition_id, i.source limit 5000) h;

  select coalesce(array_agg(x.id order by x.name, x.id), '{}') into shop_ids
    from (select s.id, s.name from public.shops s
           where s.campaign_id = target_campaign and not s.archived
           order by s.name, s.id limit 101) x;
  if cardinality(shop_ids) > 100 then
    shop_ids := shop_ids[1:100];
    partial := partial || 'listings'::text;
  end if;
  select coalesce(array_agg(x.id order by x.shop_id, x.id), '{}') into listing_ids
    from (select l.id, l.shop_id from public.shop_listings l
           where l.campaign_id = target_campaign and l.shop_id = any(shop_ids) and not l.archived
           order by l.shop_id, l.id limit 2001) x;
  if cardinality(listing_ids) > 2000 then
    listing_ids := listing_ids[1:2000];
    partial := partial || 'listings'::text;
  end if;

  -- Held or listed first, then the rest that carry a DM value.
  with held as (select distinct i.definition_id id from public.inventory_items i
                 where i.campaign_id = target_campaign and i.character_id = any(char_ids) and i.quantity > 0),
       listed as (select distinct l.definition_id id from public.shop_listings l where l.id = any(listing_ids))
  select coalesce(array_agg(x.id order by x.rank, x.id), '{}') into def_ids
    from (select d.id, case when d.id in (select id from held) or d.id in (select id from listed)
                   then 0 else 1 end rank
            from public.item_definitions d
           where d.campaign_id = target_campaign
             and (d.id in (select id from held) or d.id in (select id from listed)
               or (d.value_gp is not null and not d.archived))
           order by rank, d.id limit 2001) x;
  if cardinality(def_ids) > 2000 then
    def_ids := def_ids[1:2000];
    partial := partial || 'definitions'::text;
  end if;

  -- The priced items of the enabled packs, read once.
  select coalesce(jsonb_agg(to_jsonb(p) order by p.key), '[]'::jsonb) into packs
    from private.economy_pack_prices(target_campaign) p where p.cost_cp > 0;
  select coalesce(jsonb_object_agg(p ->> 'key', jsonb_build_object(
      'cost_gp', round((p ->> 'cost_cp')::numeric / 100, 2),
      'lot_quantity', case when p ->> 'lot_quantity' is not null and coalesce((p ->> 'lot_cp')::numeric, 0) > 0
        then (p ->> 'lot_quantity')::integer end,
      'lot_gp', case when p ->> 'lot_quantity' is not null and coalesce((p ->> 'lot_cp')::numeric, 0) > 0
        then round((p ->> 'lot_cp')::numeric / 100, 2) end)), '{}'::jsonb) into prices
    from jsonb_array_elements(packs) p;

  select count(*) into n from jsonb_array_elements(packs) p
   where p ->> 'category' in ('weapon', 'armor', 'shield') and p ->> 'rarity' = 'common';
  if n > 300 then partial := partial || 'definitions'::text; end if;
  select coalesce(jsonb_agg(jsonb_build_object('key', b.p ->> 'key', 'category', b.p ->> 'category',
      'cost_gp', round((b.p ->> 'cost_cp')::numeric / 100, 2),
      'properties', (select coalesce(jsonb_object_agg(e.k, e.v), '{}'::jsonb)
        from jsonb_each(b.p -> 'properties') e(k, v) where e.k = any(wanted))) order by b.p ->> 'key'), '[]'::jsonb)
    into bases
    from (select p from jsonb_array_elements(packs) p
           where p ->> 'category' in ('weapon', 'armor', 'shield') and p ->> 'rarity' = 'common'
           order by p ->> 'key' limit 300) b;

  return jsonb_build_object(
    'version', 1,
    'generated_at', now_at,
    'since', from_at,
    'partial', to_jsonb(array(select distinct x from unnest(partial) x order by x)),
    'campaign', (select jsonb_build_object('party_level', c.party_level, 'level_since', last_level,
        'suggested_level', (select max(s.level) from public.character_sheets s
          join public.characters ch on ch.id = s.character_id
          where s.character_id = any(char_ids) and s.status = 'complete' and not ch.absent))
      from public.campaigns c where c.id = target_campaign),
    'charter', private.economy_charter_json(target_campaign),
    'characters', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'status', case when c.absent then 'absent' else 'active' end,
        'level', (select s.level from public.character_sheets s
          where s.character_id = c.id and s.status = 'complete'),
        'gold', coalesce(r.gold, 0)) order by c.name, c.id)
      from public.characters c left join public.character_resources r on r.character_id = c.id
     where c.id = any(char_ids)), '[]'::jsonb),
    'holdings', holdings,
    'definitions', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name,
        'translations', d.translations, 'category', d.category, 'rarity', d.rarity,
        'value_gp', d.value_gp, 'basic_key', d.basic_key, 'origin', d.origin,
        'is_template', d.is_template, 'archived', d.archived, 'revision', d.revision,
        'properties', (select coalesce(jsonb_object_agg(e.k, e.v), '{}'::jsonb)
          from jsonb_each(d.properties) e(k, v) where e.k = any(wanted)),
        'pack', case when d.basic_key is not null then prices -> d.basic_key end)
        order by array_position(def_ids, d.id))
      from public.item_definitions d where d.id = any(def_ids)), '[]'::jsonb),
    'pack_bases', bases,
    'shops', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind,
        'visibility', s.visibility, 'mode', s.mode, 'resale_percent', s.resale_percent,
        'is_open', s.is_open, 'revision', s.revision,
        'access', to_jsonb(array(select a.character_id from public.shop_access a
          where a.shop_id = s.id order by a.character_id)),
        'modifiers', coalesce((select jsonb_agg(jsonb_build_object('character_id', m.character_id,
            'percent', m.percent) order by m.character_id)
          from public.shop_modifiers m where m.shop_id = s.id), '[]'::jsonb))
        order by s.name, s.id)
      from public.shops s where s.id = any(shop_ids)), '[]'::jsonb),
    'listings', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'shop_id', l.shop_id,
        'definition_id', l.definition_id, 'price', l.price, 'stock', l.stock,
        'visibility', l.visibility, 'revision', l.revision,
        'access', to_jsonb(array(select a.character_id from public.listing_access a
          where a.listing_id = l.id order by a.character_id)))
        order by l.shop_id, l.id)
      from public.shop_listings l where l.id = any(listing_ids)), '[]'::jsonb),
    'flows', coalesce((select jsonb_agg(jsonb_build_object('character_id', f.character_id,
        'kind', f.kind, 'gold_in', f.gold_in, 'gold_out', f.gold_out, 'count', f.n)
        order by f.character_id, array_position(array['purchase', 'sale', 'revert', 'trade', 'manual'], f.kind))
      from (select g.character_id, g.kind, sum(g.gold_in) gold_in, sum(g.gold_out) gold_out, count(*)::integer n
        from (
          -- Completed orders, including those reverted later (their gold moved at closing).
          select o.character_id, o.kind,
              case when o.kind = 'sale' then o.total else 0 end gold_in,
              case when o.kind = 'purchase' then o.total else 0 end gold_out
            from public.shop_orders o
           where o.campaign_id = target_campaign and o.character_id = any(char_ids)
             and o.status in ('completed', 'reverted') and o.closed_at >= from_at
          union all
          select o.character_id, 'revert',
              case when o.kind = 'purchase' then o.refunded else 0 end,
              case when o.kind = 'sale' then o.refunded else 0 end
            from public.shop_orders o
           where o.campaign_id = target_campaign and o.character_id = any(char_ids)
             and o.status = 'reverted' and o.updated_at >= from_at
          union all
          select t.initiator_character, 'trade', t.partner_gold, t.initiator_gold
            from public.trades t
           where t.campaign_id = target_campaign and t.initiator_character = any(char_ids)
             and t.status = 'completed' and t.completed_at >= from_at
          union all
          select t.partner_character, 'trade', t.initiator_gold, t.partner_gold
            from public.trades t
           where t.campaign_id = target_campaign and t.partner_character = any(char_ids)
             and t.status = 'completed' and t.completed_at >= from_at
          union all
          -- Gold changes no order or trade explains (reconstructed from the resource events).
          select e.character_id, 'manual', greatest(e.delta, 0), greatest(-e.delta, 0)
            from (select ev.character_id, ev.created_at,
                    (ev.after_value ->> 'gold')::numeric - (ev.before_value ->> 'gold')::numeric delta
                    from public.character_events ev
                   where ev.campaign_id = target_campaign and ev.character_id = any(char_ids)
                     and ev.kind = 'character_resources:UPDATE' and ev.created_at >= from_at) e
           where e.delta <> 0
             and not exists (select 1 from public.shop_orders o
               where o.campaign_id = target_campaign and o.character_id = e.character_id
                 and ((o.status in ('completed', 'reverted') and o.closed_at = e.created_at)
                   or (o.status = 'reverted' and o.updated_at = e.created_at)))
             and not exists (select 1 from public.trades t
               where t.campaign_id = target_campaign and t.status = 'completed'
                 and t.completed_at = e.created_at
                 and e.character_id in (t.initiator_character, t.partner_character))
        ) g group by g.character_id, g.kind) f), '[]'::jsonb),
    'level_history', coalesce((select jsonb_agg(jsonb_build_object('level', h.party_level, 'at', h.happened,
        'purses', coalesce((select jsonb_agg(jsonb_build_object('character_id', ch.id,
            'gold', (select (ev.after_value ->> 'gold')::numeric from public.character_events ev
              where ev.campaign_id = target_campaign and ev.character_id = ch.id
                and ev.kind in ('character_resources:INSERT', 'character_resources:UPDATE')
                and ev.created_at <= h.happened
              order by ev.created_at desc, ev.id desc limit 1),
            'purchases', (select count(*)::integer from public.shop_orders o
              where o.campaign_id = target_campaign and o.character_id = ch.id and o.kind = 'purchase'
                and o.status = 'completed' and o.closed_at <= h.happened
                and (h.prev_at is null or o.closed_at > h.prev_at))) order by ch.id)
          from unnest(char_ids) ch(id)), '[]'::jsonb))
        order by h.happened, h.id)
      from (select * from (select l.party_level, l.happened, l.id,
                lag(l.happened) over (order by l.happened, l.id) as prev_at
              from (select (e.after_value ->> 'party_level')::integer as party_level, e.created_at as happened, e.id
                      from public.campaign_events e
                     where e.campaign_id = target_campaign and e.kind = 'party_level'
                       and jsonb_typeof(e.after_value -> 'party_level') = 'number') l) a
             order by a.happened desc, a.id desc limit 6) h), '[]'::jsonb),
    'quests', (select jsonb_build_object(
        'rumour', count(*) filter (where q.status = 'rumour'),
        'active', count(*) filter (where q.status = 'active'),
        'completed', count(*) filter (where q.status = 'completed'),
        'failed', count(*) filter (where q.status = 'failed'))
      from public.quests q where q.campaign_id = target_campaign),
    'acknowledgements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'rule', a.rule,
        'subject', a.subject, 'fingerprint', a.fingerprint, 'rules_version', a.rules_version,
        'note', a.note, 'created_at', a.created_at) order by a.created_at, a.id)
      from public.economy_acknowledgements a where a.campaign_id = target_campaign), '[]'::jsonb));
end;
$fn$;

/** Creates (expected revision 0) or replaces the campaign's charter (DM only). */
create or replace function public.save_economy_charter(target_campaign uuid, expected_revision bigint,
  payload jsonb, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  current public.economy_charters;
  new_wealth numeric;
  new_magic numeric;
  new_index numeric;
  new_tolerance text;
  new_rewards numeric;
  new_curve jsonb;
  point jsonb;
  point_level numeric;
  point_gp numeric;
  levels integer[] := '{}';
  points jsonb := '[]'::jsonb;
  request jsonb;
  result jsonb;
begin
  if viewer is null or target_campaign is null or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if save_economy_charter.request_id is null or expected_revision is null or expected_revision < 0
      or jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text) > 4096
      or jsonb_typeof(payload -> 'wealth_factor') is distinct from 'number'
      or jsonb_typeof(payload -> 'magic_factor') is distinct from 'number'
      or jsonb_typeof(payload -> 'price_index') is distinct from 'number'
      or jsonb_typeof(payload -> 'tolerance') is distinct from 'string'
      or jsonb_typeof(payload -> 'rewards_per_level') is distinct from 'number'
      or coalesce(jsonb_typeof(payload -> 'custom_curve'), 'null') not in ('null', 'array') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_wealth := (payload ->> 'wealth_factor')::numeric;
  new_magic := (payload ->> 'magic_factor')::numeric;
  new_index := (payload ->> 'price_index')::numeric;
  new_tolerance := payload ->> 'tolerance';
  new_rewards := (payload ->> 'rewards_per_level')::numeric;
  if new_wealth not between 0.25 and 8 or new_wealth <> round(new_wealth, 2)
      or new_magic not between 0 and 3 or new_magic <> round(new_magic, 2)
      or new_index not between 0.5 and 3 or new_index <> round(new_index, 2)
      or new_tolerance not in ('strict', 'normal', 'loose')
      or new_rewards not between 1 and 40 or new_rewards <> trunc(new_rewards) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if jsonb_typeof(payload -> 'custom_curve') = 'array' then
    if jsonb_array_length(payload -> 'custom_curve') > 20 then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    for point in select * from jsonb_array_elements(payload -> 'custom_curve') loop
      if jsonb_typeof(point) is distinct from 'object' or jsonb_typeof(point -> 'level') is distinct from 'number'
          or jsonb_typeof(point -> 'gp') is distinct from 'number' then
        raise exception 'Invalid request' using errcode = '22023'; end if;
      point_level := (point ->> 'level')::numeric;
      point_gp := (point ->> 'gp')::numeric;
      if point_level not between 1 and 20 or point_level <> trunc(point_level)
          or point_gp not between 0 and 10000000 or point_gp <> round(point_gp, 2)
          or point_level::integer = any(levels) then
        raise exception 'Invalid request' using errcode = '22023'; end if;
      levels := levels || point_level::integer;
      points := points || jsonb_build_array(jsonb_build_object('level', point_level::integer, 'gp', point_gp));
    end loop;
    -- An empty curve is no curve.
    if jsonb_array_length(points) > 0 then
      select jsonb_agg(x.p order by (x.p ->> 'level')::integer) into new_curve
        from jsonb_array_elements(points) x(p);
      if octet_length(new_curve::text) > 2048 then
        raise exception 'Invalid request' using errcode = '22023'; end if;
    end if;
  end if;
  request := jsonb_build_array('economy_charter', target_campaign, expected_revision,
    jsonb_build_object('wealth_factor', new_wealth, 'magic_factor', new_magic, 'price_index', new_index,
      'tolerance', new_tolerance, 'rewards_per_level', new_rewards::integer, 'custom_curve', new_curve));

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  -- The role may have changed while this call waited for the lock.
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into prior from private.campaign_requests r where r.request_id = save_economy_charter.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;

  select * into current from public.economy_charters c where c.campaign_id = target_campaign for update;
  if expected_revision = 0 then
    if found then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    insert into public.economy_charters (campaign_id, wealth_factor, magic_factor, price_index, tolerance,
        rewards_per_level, custom_curve)
      values (target_campaign, new_wealth, new_magic, new_index, new_tolerance, new_rewards::smallint, new_curve);
  else
    if not found or current.revision <> expected_revision then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update public.economy_charters c set wealth_factor = new_wealth, magic_factor = new_magic,
        price_index = new_index, tolerance = new_tolerance, rewards_per_level = new_rewards::smallint,
        custom_curve = new_curve, revision = c.revision + 1, updated_at = now()
      where c.campaign_id = target_campaign;
  end if;
  result := private.economy_charter_json(target_campaign);
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (save_economy_charter.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

/** Marks a finding as intended (DM only): one per rule and subject, at most 500 per campaign. */
create or replace function public.acknowledge_finding(target_campaign uuid, target_acknowledgement uuid,
  payload jsonb, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  existing public.economy_acknowledgements;
  new_rule text;
  new_subject text;
  new_fingerprint text;
  new_version numeric;
  new_note text;
  request jsonb;
  result jsonb;
begin
  if viewer is null or target_campaign is null or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if acknowledge_finding.request_id is null or target_acknowledgement is null
      or jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text) > 4096
      or jsonb_typeof(payload -> 'rule') is distinct from 'string'
      or jsonb_typeof(payload -> 'subject') is distinct from 'string'
      or jsonb_typeof(payload -> 'fingerprint') is distinct from 'string'
      or jsonb_typeof(payload -> 'rules_version') is distinct from 'number'
      or coalesce(jsonb_typeof(payload -> 'note'), 'null') not in ('null', 'string') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  new_rule := payload ->> 'rule';
  new_subject := payload ->> 'subject';
  new_fingerprint := payload ->> 'fingerprint';
  new_version := (payload ->> 'rules_version')::numeric;
  new_note := private.check_text(payload ->> 'note', 300, true);
  if new_rule !~ '^[MCDH][0-9]$' or new_subject !~ '^[a-z0-9:|-]{1,240}$'
      or new_fingerprint !~ '^[a-z0-9:._|-]{1,240}$'
      or new_version not between 1 and 32767 or new_version <> trunc(new_version) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  request := jsonb_build_array('economy_ack', target_campaign, target_acknowledgement,
    jsonb_build_object('rule', new_rule, 'subject', new_subject, 'fingerprint', new_fingerprint,
      'rules_version', new_version::integer, 'note', new_note));

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  -- The role may have changed while this call waited for the lock.
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into prior from private.campaign_requests r where r.request_id = acknowledge_finding.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;

  -- A client id taken in another campaign, or by another rule or subject, is a collision.
  select * into existing from public.economy_acknowledgements a where a.id = target_acknowledgement;
  if found and (existing.campaign_id <> target_campaign or existing.rule <> new_rule
      or existing.subject <> new_subject) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  select * into existing from public.economy_acknowledgements a
   where a.campaign_id = target_campaign and a.rule = new_rule and a.subject = new_subject for update;
  if found then
    update public.economy_acknowledgements a set fingerprint = new_fingerprint,
        rules_version = new_version::smallint, note = new_note, created_at = now()
      where a.id = existing.id;
    result := private.economy_ack_json(existing.id);
  else
    if (select count(*) from public.economy_acknowledgements a where a.campaign_id = target_campaign) >= 500 then
      raise exception 'Quota exceeded' using errcode = 'P0001'; end if;
    insert into public.economy_acknowledgements (id, campaign_id, rule, subject, fingerprint, rules_version, note)
      values (target_acknowledgement, target_campaign, new_rule, new_subject, new_fingerprint,
        new_version::smallint, new_note);
    result := private.economy_ack_json(target_acknowledgement);
  end if;
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (acknowledge_finding.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

/** Revokes an acknowledgement (DM only). Revoking one already gone succeeds. */
create or replace function public.revoke_acknowledgement(target_campaign uuid, target_acknowledgement uuid,
  request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  viewer uuid := auth.uid();
  prior private.campaign_requests;
  request jsonb;
  result jsonb;
begin
  if viewer is null or target_campaign is null or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if revoke_acknowledgement.request_id is null or target_acknowledgement is null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  request := jsonb_build_array('economy_ack_revoke', target_campaign, target_acknowledgement);
  result := jsonb_build_object('id', target_acknowledgement, 'revoked', true);

  perform 1 from public.campaigns c where c.id = target_campaign for update;
  -- The role may have changed while this call waited for the lock.
  if not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  select * into prior from private.campaign_requests r where r.request_id = revoke_acknowledgement.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.payload <> request then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;
  delete from public.economy_acknowledgements a
   where a.id = target_acknowledgement and a.campaign_id = target_campaign;
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (revoke_acknowledgement.request_id, target_campaign, viewer, request, result);
  return result;
end;
$fn$;

revoke all on function private.economy_charter_json(uuid), private.economy_ack_json(uuid),
  private.economy_pack_prices(uuid) from public, anon, authenticated;
revoke all on function public.get_economy_snapshot(uuid, timestamptz),
  public.save_economy_charter(uuid, bigint, jsonb, uuid),
  public.acknowledge_finding(uuid, uuid, jsonb, uuid),
  public.revoke_acknowledgement(uuid, uuid, uuid) from public, anon;
grant execute on function public.get_economy_snapshot(uuid, timestamptz),
  public.save_economy_charter(uuid, bigint, jsonb, uuid),
  public.acknowledge_finding(uuid, uuid, jsonb, uuid),
  public.revoke_acknowledgement(uuid, uuid, uuid) to authenticated;
$ddl$;
begin
  if to_regclass('pre.shop_listings') is not null
      and to_regclass('pre_private.campaign_requests') is not null
      and to_regprocedure('pre_private.is_campaign_dm(uuid)') is not null
      and to_regprocedure('pre_private.content_at(uuid,text,integer)') is not null
      and to_regprocedure('pre_private.check_text(text,integer,boolean)') is not null
      and to_regprocedure('pre_private.admin_access_campaign_ids()') is not null
      and to_regprocedure('pre_private.content_offered(uuid,uuid)') is not null
      and to_regprocedure('pre_private.content_srd_pack()') is not null
      and to_regprocedure('pre_private.content_pack_ref(uuid)') is not null then
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
