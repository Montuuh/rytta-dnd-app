-- RYT-265, part 1 of 5: the group's stash ("Alijo"): its tables, the only ways in and out, its gold (owner's
-- decisions G1 to G10, 23 December 2026; ADR 080). Part 2, 20270302125000_stash_rpcs.sql, is what people call.
--
-- What.
--   - private.stashes (one row per campaign, made on the first write: gold and revision),
--     private.stash_lots (what is in it) and private.stash_moves (the journal of things and gold).
--     public.stash_signals says only "something changed", for realtime.
--   - A thing keeps its identity: definition, source, own name, own picture and note. Units join only
--     when the five are equal. private.lot_add and private.lot_take put units in a lot and take them out;
--     private.stack_add and private.stack_take do it in a satchel, with its ledger row.
--   - private.stash_gold is the only writer of the stash's gold. A deferred trigger refuses, at commit,
--     a change of gold without its move, as with the purses.
--   - In the satchel's ledger a taking is 'trade_in' and a leaving 'trade_out', with the request in
--     after_value.stash: the released web refuses the whole ledger if it meets a kind it does not know.
--     Whoever reads those two kinds must look at the mark.
--   - gold_movements.kind gains 'stash' (private.move_gold accepts it). list_gold_movements gains
--     with_stash (default false): without it such a row reads 'manual', which the released web knows.
--   - private.item_image_access: the file of a copy's picture cannot be written or deleted while a stack
--     or a lot of that environment names it, since units that travel share the file.
--
-- Who may. No function here can be called by anon or authenticated, but list_gold_movements (DM only, as
--   before) and item_image_access (the storage policies). The three private tables have no grant. Members of
--   the campaign read its row of stash_signals; an OAuth token does not.
--
-- Locks. Campaign, stash, lots, stacks, purses by character id. The caller of a helper holds the campaign's.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists. The copier
-- copies the four tables like the satchels. item_image_access serves both environments from private and
-- is replaced there alone.
--
-- Clients already open keep working: named calls resolve to the new list_gold_movements.
-- Recovery, after part 2's. In both environments: drop
-- public.list_gold_movements(uuid, uuid, timestamptz, integer, boolean, boolean) before the one of five arguments
-- comes back from 20270214120000_starting_kits.sql, or every named call is ambiguous. Then
-- private.item_image_access from 20270113120000_item_proposal_pictures_and_changes.sql. Keep the tables, the
-- 'stash' kind, private.move_gold and private.stash_gold with its guard: what is in them belongs to people, and
-- public.revert_order needs them while an order has pays_stash.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table if not exists private.stashes (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  gold numeric(12,2) not null default 0 check (gold between 0 and 9999999999.99),
  -- Any change, of things or of gold.
  revision bigint not null default 0,
  updated_at timestamptz not null default now()
);
create table if not exists private.stash_lots (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  definition_id uuid not null,
  -- 0: gone, kept for its moves.
  quantity integer not null check (quantity between 0 and 100000),
  source text not null check (source in ('dm', 'player', 'shop')),
  custom_name text check (custom_name is null or char_length(custom_name) between 1 and 100),
  image_path text check (image_path is null or image_path
    ~ '^(public|pre)/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](webp|png|jpg)$'),
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  unique (campaign_id, id),
  foreign key (campaign_id, definition_id) references public.item_definitions(campaign_id, id)
);
create index if not exists stash_lots_here on private.stash_lots (campaign_id, definition_id);
create table if not exists private.stash_moves (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  -- The request that made it.
  group_id uuid not null,
  kind text not null check (kind in ('left', 'took', 'returned', 'loot', 'removed',
    'gold_in', 'gold_out', 'gold_loot', 'shared', 'sold', 'sold_back')),
  lot_id uuid,
  quantity integer check (quantity > 0),
  -- Of a 'took': units given back since.
  returned integer not null default 0,
  delta numeric(12,2),
  balance_after numeric(12,2),
  stash_revision bigint,
  -- Of a 'shared': between how many.
  people integer check (people > 0),
  -- Whose satchel or purse; null when nobody's (the DM's own).
  character_id uuid,
  actor_id uuid references auth.users(id) on delete set null,
  by_dm boolean not null,
  order_id uuid,
  created_at timestamptz not null default now(),
  constraint stash_moves_shape check (case when kind in ('left', 'took', 'returned', 'loot', 'removed')
    then lot_id is not null and quantity is not null and delta is null
    else lot_id is null and quantity is null and delta is not null and delta <> 0
      and balance_after is not null and balance_after >= 0 and stash_revision is not null end),
  constraint stash_moves_returned check (returned between 0 and coalesce(quantity, 0)),
  unique (campaign_id, stash_revision),
  foreign key (campaign_id, lot_id) references private.stash_lots(campaign_id, id) on delete cascade,
  foreign key (campaign_id, character_id) references public.characters(campaign_id, id)
    on delete set null (character_id),
  foreign key (campaign_id, order_id) references public.shop_orders(campaign_id, id)
    on delete set null (order_id)
);
create index if not exists stash_moves_list on private.stash_moves (campaign_id, created_at desc, id desc);
create index if not exists stash_moves_group on private.stash_moves (campaign_id, group_id);
create index if not exists stash_moves_lot on private.stash_moves (campaign_id, lot_id, created_at);
-- The takings somebody might still give back.
create index if not exists stash_moves_open on private.stash_moves (campaign_id, lot_id, character_id)
  where kind = 'took' and returned < quantity;
create index if not exists stash_moves_character on private.stash_moves (campaign_id, character_id);
create index if not exists stash_moves_order on private.stash_moves (campaign_id, order_id);
create index if not exists stash_moves_actor on private.stash_moves (actor_id);
create table if not exists public.stash_signals (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  revision bigint not null,
  updated_at timestamptz not null default now()
);
alter table private.stashes enable row level security;
alter table private.stash_lots enable row level security;
alter table private.stash_moves enable row level security;
alter table public.stash_signals enable row level security;
revoke all on private.stashes, private.stash_lots, private.stash_moves, public.stash_signals
  from public, anon, authenticated;
grant select on public.stash_signals to authenticated;
drop policy if exists stash_signals_read on public.stash_signals;
create policy stash_signals_read on public.stash_signals for select to authenticated
  using (campaign_id in (select private.my_campaign_ids()));
comment on table private.stashes is 'RYT-265: the group''s purse, one row per campaign. RPC access only.';
comment on table private.stash_lots is
  'RYT-265: the things in the stash. Written by private.lot_add and private.lot_take only.';
comment on table private.stash_moves is
  'RYT-265: who left, took, gave back, put in or shared what. Written by definer functions only.';
comment on table public.stash_signals is
  'RYT-265 realtime signal: the stash of this campaign changed. Nothing else.';
insert into private.quota_limits (quota, max_count) values ('stash_lots_per_campaign', 300)
  on conflict (quota) do nothing;

/** At commit, a change of the stash's gold has its move: same revision, same balance. */
create or replace function private.stash_gold_guard() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if not exists (select 1 from private.stash_moves m where m.campaign_id = new.campaign_id
      and m.stash_revision = new.revision and m.balance_after = new.gold) then
    raise exception 'Stash gold change without move' using errcode = 'P0001'; end if;
  return null;
end;
$fn$;
drop trigger if exists stash_gold_guard on private.stashes;
create constraint trigger stash_gold_guard after update on private.stashes deferrable initially deferred
  for each row when (old.gold is distinct from new.gold) execute function private.stash_gold_guard();

/** One more revision of the stash, and the signal that says so. Makes the row on the first write. */
create or replace function private.stash_bump(target_campaign uuid) returns bigint
language plpgsql security definer set search_path = '' as $fn$
declare current_revision bigint;
begin
  insert into private.stashes as s (campaign_id, revision) values (target_campaign, 1)
    on conflict (campaign_id) do update set revision = s.revision + 1, updated_at = now()
    returning s.revision into current_revision;
  insert into public.stash_signals as g (campaign_id, revision) values (target_campaign, current_revision)
    on conflict (campaign_id) do update set revision = excluded.revision, updated_at = now();
  return current_revision;
end;
$fn$;

/** Changes the stash's gold by delta and writes its move. The caller holds the campaign lock. */
create or replace function private.stash_gold(target_campaign uuid, delta numeric, move_kind text,
  move_group uuid, target_character uuid, actor uuid, as_dm boolean, ref jsonb default null) returns numeric
language plpgsql security definer set search_path = '' as $fn$
declare balance numeric; new_revision bigint;
begin
  select s.gold into balance from private.stashes s where s.campaign_id = target_campaign for update;
  balance := coalesce(balance, 0) + delta;
  if balance < 0 then raise exception 'Insufficient gold' using errcode = 'P0001'; end if;
  if balance > 9999999999.99 then raise exception 'Gold limit' using errcode = 'P0001'; end if;
  if delta <> 0 then
    new_revision := private.stash_bump(target_campaign);
    update private.stashes s set gold = balance where s.campaign_id = target_campaign;
    insert into private.stash_moves (campaign_id, group_id, kind, delta, balance_after, stash_revision, people,
        character_id, actor_id, by_dm, order_id)
      values (target_campaign, move_group, move_kind, delta, balance, new_revision, (ref ->> 'people')::integer,
        target_character, actor, as_dm, (ref ->> 'order_id')::uuid);
  end if;
  return balance;
end;
$fn$;

/** Writes the move of a thing. */
create or replace function private.stash_thing(target_campaign uuid, move_kind text, move_group uuid,
  target_lot uuid, amount integer, target_character uuid) returns uuid
language plpgsql security definer set search_path = '' as $fn$
declare made uuid;
begin
  insert into private.stash_moves (campaign_id, group_id, kind, lot_id, quantity, character_id, actor_id, by_dm)
    values (target_campaign, move_group, move_kind, target_lot, amount, target_character, auth.uid(),
      private.is_campaign_dm(target_campaign))
    returning id into made;
  return made;
end;
$fn$;

/** Puts units in the stash: in the lot of the same identity, also an empty one, or in a new one. A new one
    beyond 1000 empty lots takes away, with their moves, those that moved longest ago; never one whose units
    can still be given back. */
create or replace function private.lot_add(target_campaign uuid, target_definition uuid, lot_source text,
  lot_name text, lot_picture text, lot_notes text, amount integer) returns uuid
language plpgsql security definer set search_path = '' as $fn$
declare lot private.stash_lots; excess bigint;
begin
  select * into lot from private.stash_lots l
    where l.campaign_id = target_campaign and l.definition_id = target_definition and l.source = lot_source
      and l.custom_name is not distinct from lot_name and l.image_path is not distinct from lot_picture
      and l.notes = coalesce(lot_notes, '') and l.quantity + amount <= 100000
    order by (l.quantity > 0) desc, l.created_at, l.id limit 1 for update;
  if (lot.id is null or lot.quantity = 0) and (select count(*) from private.stash_lots l
      where l.campaign_id = target_campaign and l.quantity > 0)
      >= private.quota_limit('stash_lots_per_campaign') then
    raise exception 'Stash full' using errcode = 'P0001'; end if;
  if lot.id is null then
    insert into private.stash_lots (campaign_id, definition_id, quantity, source, custom_name, image_path, notes)
      values (target_campaign, target_definition, amount, lot_source, lot_name, lot_picture,
        coalesce(lot_notes, ''))
      returning * into lot;
    select count(*) - 1000 into excess from private.stash_lots l
      where l.campaign_id = target_campaign and l.quantity = 0;
    if excess > 0 then
      -- What private.stash_returnable says, for all at once and from the loose units: without them no move is
      -- read. Grouped and probed one by one, never joined: with old statistics a join here took 15 seconds.
      with alike as materialized (select array_agg(x.lot) filter (where x.lot is not null) lots,
            array_agg(distinct x.holder) filter (where x.holder is not null) holders
          from (select l.id lot, null::uuid holder, l.definition_id, l.source, l.custom_name, l.image_path, l.notes
                from private.stash_lots l where l.campaign_id = target_campaign and l.quantity = 0
              union all
              select null, i.character_id, i.definition_id, i.source, i.custom_name, i.image_path, i.notes
                from public.inventory_items i where i.campaign_id = target_campaign and i.quantity > 0
                  and i.equipped_slot is null) x
          group by x.definition_id, x.source, x.custom_name, x.image_path, x.notes
          having count(x.lot) > 0 and count(x.holder) > 0),
        needed as materialized (select o.lot
          from alike a cross join lateral unnest(a.lots) o(lot) cross join lateral unnest(a.holders) h(holder)
          where (select true from private.stash_moves m where m.campaign_id = target_campaign and m.lot_id = o.lot
            and m.character_id = h.holder and m.kind = 'took' and m.returned < m.quantity limit 1))
      delete from private.stash_lots x where x.id in (select l.id from private.stash_lots l
        where l.campaign_id = target_campaign and l.quantity = 0
          and l.id <> all (array(select k.lot from needed k))
        order by coalesce((select max(m.created_at) from private.stash_moves m
          where m.campaign_id = l.campaign_id and m.lot_id = l.id), l.created_at), l.id
        limit excess);
    end if;
  else
    update private.stash_lots l set quantity = l.quantity + amount,
        created_at = case when l.quantity = 0 then now() else l.created_at end
      where l.id = lot.id;
  end if;
  return lot.id;
end;
$fn$;

/** Takes units out of a lot. What becomes of them is the caller's duty. */
create or replace function private.lot_take(target_campaign uuid, target_lot uuid, amount integer) returns void
language plpgsql security definer set search_path = '' as $fn$
declare have integer;
begin
  select l.quantity into have from private.stash_lots l
    where l.campaign_id = target_campaign and l.id = target_lot for update;
  if have is null then raise exception 'Item unavailable' using errcode = '42501'; end if;
  if have < amount then raise exception 'Insufficient quantity' using errcode = 'P0001'; end if;
  update private.stash_lots l set quantity = l.quantity - amount where l.id = target_lot;
end;
$fn$;

/** Puts units of a lot in a satchel: in the loose stack of the same identity, or in a new one. */
create or replace function private.stack_add(target_campaign uuid, target_character uuid, target_lot uuid,
  amount integer, move_group uuid, event_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare lot private.stash_lots; stack public.inventory_items; before jsonb; event_id uuid;
begin
  select * into lot from private.stash_lots l where l.campaign_id = target_campaign and l.id = target_lot;
  if lot.id is null then raise exception 'Item unavailable' using errcode = '42501'; end if;
  select * into stack from public.inventory_items i
    where i.campaign_id = target_campaign and i.character_id = target_character
      and i.definition_id = lot.definition_id and i.source = lot.source and i.equipped_slot is null
      and i.custom_name is not distinct from lot.custom_name and i.image_path is not distinct from lot.image_path
      and i.notes = lot.notes and i.quantity + amount <= 100000
    order by (i.quantity > 0) desc, i.created_at, i.id limit 1 for update;
  if stack.id is null then
    insert into public.inventory_items (campaign_id, character_id, definition_id, quantity, source, notes,
        custom_name, image_path)
      values (target_campaign, target_character, lot.definition_id, amount, lot.source, lot.notes,
        lot.custom_name, lot.image_path)
      returning * into stack;
    before := jsonb_build_object('quantity', 0, 'equipped_slot', null, 'revision', -1,
      'definition_id', lot.definition_id);
  else
    before := private.item_snapshot(stack);
    update public.inventory_items set quantity = quantity + amount, revision = revision + 1
      where id = stack.id returning * into stack;
  end if;
  insert into public.inventory_events (campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
      before_value, after_value, request_id)
    values (target_campaign, target_character, stack.id, auth.uid(), 'trade_in', amount, before,
      private.item_snapshot(stack) || jsonb_build_object('stash', move_group), event_request)
    returning id into event_id;
  return jsonb_build_object('item_id', stack.id, 'event_id', event_id, 'definition_id', lot.definition_id);
end;
$fn$;

/** Takes units out of a stack, also a worn one if the caller lets it, and writes the ledger. The caller
    puts them in the stash and recomputes the armor class. */
create or replace function private.stack_take(target_campaign uuid, target_character uuid, target_item uuid,
  amount integer, move_group uuid, event_request uuid, worn boolean default false) returns public.inventory_items
language plpgsql security definer set search_path = '' as $fn$
declare stack public.inventory_items; before jsonb;
begin
  select * into stack from public.inventory_items i
    where i.campaign_id = target_campaign and i.character_id = target_character and i.id = target_item
      and i.quantity > 0 for update;
  if stack.id is null then raise exception 'Item unavailable' using errcode = '42501'; end if;
  if stack.equipped_slot is not null and not worn then
    raise exception 'Item equipped' using errcode = 'P0001'; end if;
  if stack.quantity < amount then raise exception 'Insufficient quantity' using errcode = 'P0001'; end if;
  before := private.item_snapshot(stack);
  update public.inventory_items set quantity = quantity - amount, equipped_slot = null, revision = revision + 1
    where id = stack.id returning * into stack;
  insert into public.inventory_events (campaign_id, character_id, item_id, actor_id, kind, quantity_delta,
      before_value, after_value, request_id)
    values (target_campaign, target_character, stack.id, auth.uid(), 'trade_out', -amount, before,
      private.item_snapshot(stack) || jsonb_build_object('stash', move_group), event_request);
  return stack;
end;
$fn$;

/** What can still be given back of a 'took': no more than the loose units of that identity in that satchel. */
create or replace function private.stash_returnable(target_move uuid) returns integer
language sql stable security definer set search_path = '' as $fn$
  select greatest(0, least(m.quantity - m.returned, coalesce((select sum(i.quantity) from public.inventory_items i
      where i.campaign_id = m.campaign_id and i.character_id = m.character_id and i.definition_id = l.definition_id
        and i.source = l.source and i.equipped_slot is null and i.custom_name is not distinct from l.custom_name
        and i.image_path is not distinct from l.image_path and i.notes = l.notes), 0)))::integer
    from private.stash_moves m join private.stash_lots l on l.campaign_id = m.campaign_id and l.id = m.lot_id
   where m.id = target_move and m.kind = 'took';
$fn$;

do $kinds$
declare con record;
begin
  for con in select c.conname from pg_constraint c
      where c.conrelid = 'public.gold_movements'::regclass and c.contype = 'c'
        and pg_get_constraintdef(c.oid) like '%unattributed%' loop
    execute format('alter table public.gold_movements drop constraint %I', con.conname);
  end loop;
end;
$kinds$;
alter table public.gold_movements add constraint gold_movements_kind_check check (kind in ('purchase', 'sale',
  'revert', 'trade', 'manual', 'award', 'charge', 'loot', 'undo', 'opening', 'unattributed', 'starting', 'stash'));

/** Changes a purse by delta and journals it. Replaces 20270214120000_starting_kits.sql: adds 'stash'. */
create or replace function private.move_gold(target_campaign uuid, target_character uuid, delta numeric, movement_kind text, ref jsonb)
  returns numeric
language plpgsql security definer set search_path = '' as $fn$
declare balance numeric; new_revision bigint;
begin
  if movement_kind is null or movement_kind not in ('purchase', 'sale', 'revert', 'trade', 'manual', 'award',
      'charge', 'loot', 'undo', 'unattributed', 'starting', 'stash') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  select gold into balance from public.character_resources
    where campaign_id = target_campaign and character_id = target_character for update;
  if balance is null then raise exception 'Character unavailable' using errcode = '42501'; end if;
  if balance + delta < 0 then raise exception 'Insufficient gold' using errcode = 'P0001'; end if;
  if balance + delta > 9999999999.99 then raise exception 'Gold limit' using errcode = 'P0001'; end if;
  if delta <> 0 then
    update public.character_resources set gold = gold + delta, revision = revision + 1
      where campaign_id = target_campaign and character_id = target_character
      returning revision into new_revision;
    insert into public.gold_movements (campaign_id, character_id, delta, balance_after, resource_revision,
        kind, reason, group_id, reverses_group, order_id, trade_id, quest_id, encounter_id, promise_id, actor_id)
      values (target_campaign, target_character, delta, balance + delta, new_revision, movement_kind,
        nullif(ref ->> 'reason', ''), (ref ->> 'group_id')::uuid, (ref ->> 'reverses_group')::uuid,
        (ref ->> 'order_id')::uuid, (ref ->> 'trade_id')::uuid, (ref ->> 'quest_id')::uuid,
        (ref ->> 'encounter_id')::uuid, (ref ->> 'promise_id')::uuid, auth.uid());
  end if;
  return balance + delta;
end;
$fn$;

/** The journal (DM), newest first, as in 20270214120000_starting_kits.sql. A 'stash' row reads as 'manual'
    unless the caller passes with_stash, so clients that know only the older kinds keep parsing it. */
drop function if exists public.list_gold_movements(uuid, uuid, timestamptz, integer);
drop function if exists public.list_gold_movements(uuid, uuid, timestamptz, integer, boolean);
create or replace function public.list_gold_movements(target_campaign uuid, target_character uuid default null, before_at timestamptz default null, max_rows integer default 50, with_starting boolean default false, with_stash boolean default false)
  returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare oldest timestamptz; n integer;
begin
  if (select auth.uid()) is null or target_campaign is null or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if max_rows is null or max_rows not between 1 and 200 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  select min(x.created_at), count(*) into oldest, n from (select g.created_at from public.gold_movements g
     where g.campaign_id = target_campaign
       and (target_character is null or g.character_id = target_character)
       and (before_at is null or g.created_at < before_at)
     order by g.created_at desc, g.id desc limit max_rows) x;
  return jsonb_build_object(
    'movements', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'character_id', g.character_id,
        'character_name', c.name, 'delta', g.delta, 'balance_after', g.balance_after,
        'kind', case when (g.kind = 'starting' and not coalesce(with_starting, false))
          or (g.kind = 'stash' and not coalesce(with_stash, false)) then 'manual' else g.kind end,
        'reason', g.reason, 'group_id', g.group_id, 'reverses_group', g.reverses_group, 'order_id', g.order_id,
        'trade_id', g.trade_id, 'quest_id', g.quest_id, 'encounter_id', g.encounter_id,
        'promise_id', g.promise_id, 'reconstructed', g.reconstructed, 'actor_id', g.actor_id,
        'created_at', g.created_at,
        'undone', g.group_id is not null and exists (select 1 from public.gold_movements u
          where u.campaign_id = target_campaign and u.reverses_group = g.group_id))
        order by g.created_at desc, c.name, g.id)
      from public.gold_movements g join public.characters c on c.id = g.character_id
      where g.campaign_id = target_campaign
        and (target_character is null or g.character_id = target_character)
        and (before_at is null or g.created_at < before_at)
        and g.created_at >= oldest), '[]'::jsonb),
    'next_before', case when n = max_rows and exists (select 1 from public.gold_movements g
        where g.campaign_id = target_campaign
          and (target_character is null or g.character_id = target_character) and g.created_at < oldest)
      then oldest end);
end;
$fn$;

revoke all on function private.stash_gold_guard(), private.stash_bump(uuid),
  private.stash_gold(uuid, numeric, text, uuid, uuid, uuid, boolean, jsonb),
  private.stash_thing(uuid, text, uuid, uuid, integer, uuid),
  private.lot_add(uuid, uuid, text, text, text, text, integer), private.lot_take(uuid, uuid, integer),
  private.stack_add(uuid, uuid, uuid, integer, uuid, uuid),
  private.stack_take(uuid, uuid, uuid, integer, uuid, uuid, boolean), private.stash_returnable(uuid),
  private.move_gold(uuid, uuid, numeric, text, jsonb) from public, anon, authenticated;
revoke all on function public.list_gold_movements(uuid, uuid, timestamptz, integer, boolean, boolean)
  from public, anon;
grant execute on function public.list_gold_movements(uuid, uuid, timestamptz, integer, boolean, boolean)
  to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.gold_movements') is null
        or to_regclass('pre.item_definitions') is null
        or to_regclass('pre.shop_orders') is null
        or to_regclass('pre_private.quota_limits') is null
        or to_regprocedure('pre_private.item_snapshot(pre.inventory_items)') is null
        or to_regprocedure('pre_private.my_campaign_ids()') is null then
      raise exception 'Incomplete PRE prerequisites for the stash';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Realtime follows the secret-free signal, and an OAuth token never reads it (both environments).
do $realtime$
declare env text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(format('%I.stash_signals', env)) is null then continue; end if;
    if not exists (select 1 from pg_policies where schemaname = env
        and tablename = 'stash_signals' and policyname = 'mcp_first_party') then
      execute format('create policy mcp_first_party on %I.stash_signals as restrictive '
        'for select to authenticated using ((select mcp.first_party()))', env);
    end if;
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
        and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
          and schemaname = env and tablename = 'stash_signals') then
      execute format('alter publication supabase_realtime add table %I.stash_signals', env);
    end if;
  end loop;
end;
$realtime$;

/** Who reads and writes an item picture, for both environments. Replaces
    20270113120000_item_proposal_pictures_and_changes.sql: the file of a copy in use is not touched. */
create or replace function private.item_image_access(object_name text, writing boolean default false)
  returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare env text := split_part(object_name, '/', 1); helper text; campaign uuid; target uuid;
  allowed boolean; kind text; used boolean;
begin
  if object_name !~ '^(public|pre)/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](webp|png|jpg)$' then return false; end if;
  begin
    campaign := split_part(object_name, '/', 2)::uuid;
    target := split_part(object_name, '/', 3)::uuid;
  exception when invalid_text_representation then return false; end;
  helper := case env when 'pre' then 'pre_private' else 'private' end;
  if to_regprocedure(format('%I.can_read_item_image(uuid,uuid,text)', helper)) is null then return false; end if;
  execute format('select case when exists (select 1 from %1$I.item_definitions where campaign_id=$1 and id=$2) then ''item''
      when exists (select 1 from %1$I.item_proposals where campaign_id=$1 and id=$2) then ''proposal''
      when exists (select 1 from %1$I.inventory_items where campaign_id=$1 and id=$2) then ''copy'' end', env)
    into kind using campaign, target;
  if kind = 'item' then
    if writing then
      execute format('select %I.is_campaign_dm($1)', helper) into allowed using campaign;
    else
      -- DMs may read unattached uploads for preview and cleanup; Players never may.
      execute format('select %I.is_campaign_dm($1) or %I.can_read_item_image($1,$2,$3)', helper, helper)
        into allowed using campaign, target, object_name;
    end if;
  elsif kind = 'proposal' then
    if to_regprocedure(format('%I.proposal_image_ok(uuid,uuid,text,boolean)', helper)) is null then return false; end if;
    execute format('select %I.proposal_image_ok($1,$2,$3,$4)', helper)
      into allowed using campaign, target, object_name, writing;
  elsif kind = 'copy' then
    if to_regprocedure(format('%I.copy_image_ok(uuid,uuid,boolean)', helper)) is null then return false; end if;
    execute format('select %I.copy_image_ok($1,$2,$3)', helper) into allowed using campaign, target, writing;
    -- Units that went to the stash or to another satchel name the same file: nobody replaces or deletes it.
    if writing and allowed then
      execute format('select exists (select 1 from %I.inventory_items where campaign_id=$1 and image_path=$2)', env)
        into used using campaign, object_name;
      if not used and to_regclass(format('%I.stash_lots', helper)) is not null then
        execute format('select exists (select 1 from %I.stash_lots where campaign_id=$1 and image_path=$2)', helper)
          into used using campaign, object_name;
      end if;
      allowed := not used;
    end if;
  end if;
  return coalesce(allowed, false);
end;
$fn$;
revoke all on function private.item_image_access(text, boolean) from public, anon;
grant execute on function private.item_image_access(text, boolean) to authenticated;
