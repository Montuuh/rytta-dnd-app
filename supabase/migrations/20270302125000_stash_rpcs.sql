-- RYT-265, part 2 of 5: what the group and the DM do with the stash (owner's decisions G4 to G10, 23 December
-- 2026; ADR 080). Tables and helpers are in 20270302120000_stash.sql.
--
-- What. Nine RPCs. Reads: get_stash, list_stash_moves. Things: leave_in_stash, take_from_stash,
--   return_to_stash, remove_from_stash. Gold: change_stash_gold, share_stash_gold. Both: stash_all_of.
--   A write answers what moved and the stash as it is now; a repeated request answers the same move and the
--   stash of the moment.
--
-- Actor matrix.
--   anon: no execution. Outsider, removed member, DM of another campaign, administrator without access:
--     'Forbidden' (42501), also for a campaign that does not exist.
--   Player: reads the stash without values or account ids; leaves, takes, gives back and moves gold for
--     their character in play only ('Character unavailable' for any other); shares the gold out while
--     they have one in play. remove_from_stash and stash_all_of: 'Forbidden'. A move does not name a
--     character of the DM's own that the Player cannot know of.
--   DM, and an administrator with access: any character of the campaign that is not archived, also an
--     absent one; gold also from and to nowhere. stash_all_of only for a character without a Player or
--     an archived one.
--   OAuth token: the two reads, as the member. Every write is 'Forbidden'.
--
-- Locks. Campaign, stash and lots by id, stacks by id, purses by character id. Every write checks who calls
-- before the campaign lock and after it. A request id is one intent: the same payload by the same account
-- replays it (private.campaign_requests), anything else is 'Request mismatch'.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
-- Only new functions: clients already open do not notice.
-- Recovery. First a web without the stash; then drop the nine RPCs and the six private functions below, in
-- both environments. The tables stay.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** Who calls, the campaign's lock, who calls again, and the request id. Answers what a repeated request
    answered, or null for a new one. */
create or replace function private.stash_begin(target_campaign uuid, req uuid, payload jsonb, dm_only boolean)
  returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare prior private.campaign_requests;
begin
  if auth.uid() is null or target_campaign is null or mcp.oauth_client() is not null
      or not private.is_campaign_member(target_campaign)
      or (dm_only and not private.is_campaign_dm(target_campaign)) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for update;
  if not private.is_campaign_member(target_campaign)
      or (dm_only and not private.is_campaign_dm(target_campaign)) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if req is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select * into prior from private.campaign_requests r where r.request_id = req;
  if prior.request_id is not null then
    if prior.actor_id <> auth.uid() or prior.campaign_id <> target_campaign or prior.payload <> payload then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;
  if exists (select 1 from public.gold_movements g where g.group_id = req)
      or exists (select 1 from private.stash_moves m where m.campaign_id = target_campaign and m.group_id = req) then
    raise exception 'Request mismatch' using errcode = '22023'; end if;
  return null;
end;
$fn$;

/** Keeps what a request answered, without the stash itself. */
create or replace function private.stash_finish(target_campaign uuid, req uuid, payload jsonb, result jsonb)
  returns jsonb
language plpgsql security definer set search_path = '' as $fn$
begin
  insert into private.campaign_requests (request_id, campaign_id, actor_id, payload, result)
    values (req, target_campaign, auth.uid(), payload, result);
  return result;
end;
$fn$;

/** The character a write is for: a Player's own one in play, or any of the campaign for a DM. */
create or replace function private.stash_character(target_campaign uuid, target_character uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $fn$
declare dm boolean := private.is_campaign_dm(target_campaign);
begin
  if not exists (select 1 from public.characters c where c.campaign_id = target_campaign
      and c.id = target_character and c.archived_at is null
      and (dm or (c.is_active and c.user_id = auth.uid()))) then
    raise exception 'Character unavailable' using errcode = '42501'; end if;
  return target_character;
end;
$fn$;

/** Reads [{<id_key>, quantity}], 1 to 20, none repeated, in the order of the locks. */
create or replace function private.stash_lines(lines jsonb, id_key text)
  returns table (line_id uuid, line_quantity integer)
language plpgsql immutable set search_path = '' as $fn$
declare entry jsonb; ids uuid[] := '{}'; amounts integer[] := '{}';
begin
  if jsonb_typeof(lines) is distinct from 'array' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if jsonb_array_length(lines) not between 1 and 20 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  for entry in select value from jsonb_array_elements(lines) loop
    if jsonb_typeof(entry) is distinct from 'object' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    if entry - array[id_key, 'quantity'] <> '{}'::jsonb
        or jsonb_typeof(entry -> id_key) is distinct from 'string'
        or entry ->> id_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or jsonb_typeof(entry -> 'quantity') is distinct from 'number'
        or entry ->> 'quantity' !~ '^([1-9][0-9]{0,4}|100000)$' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    if (entry ->> id_key)::uuid = any(ids) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    ids := ids || (entry ->> id_key)::uuid;
    amounts := amounts || (entry ->> 'quantity')::integer;
  end loop;
  return query select x.i, x.q from unnest(ids, amounts) x(i, q) order by x.i;
end;
$fn$;

/** The moves of things or of gold, newest first. A page is whole requests: max_rows counts instants. */
create or replace function private.stash_moves_view(target_campaign uuid, things boolean, before_at timestamptz,
  max_rows integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare oldest timestamptz; pages integer; mine uuid; dm boolean := private.is_campaign_dm(target_campaign);
begin
  if not dm then
    select c.id into mine from public.characters c
      where c.campaign_id = target_campaign and c.user_id = auth.uid() and c.is_active; end if;
  select min(x.created_at), count(*) into oldest, pages from (
    select distinct m.created_at from private.stash_moves m
     where m.campaign_id = target_campaign and (m.lot_id is not null) = things
       and (before_at is null or m.created_at < before_at)
     order by m.created_at desc limit max_rows) x;
  return jsonb_build_object(
    'moves', coalesce((select jsonb_agg(jsonb_build_object('group_id', m.group_id, 'kind', m.kind,
        'at', m.created_at,
        -- To a Player, no name of a character without a Player that never had one, unless it is free to claim.
        'who', case when c.id is not null and (dm or c.user_id is not null or c.ever_assigned
            or private.is_free_character(target_campaign, c.id)) then jsonb_build_object('character_id', c.id, 'name', c.name,
          'me', coalesce(c.user_id = auth.uid(), false)) end,
        -- A username only while its owner is a DM of the campaign.
        'by_dm', case when not m.by_dm then to_jsonb(false) else (select to_jsonb(p.username)
          from public.campaign_members mm join public.profiles p on p.user_id = mm.user_id
          where mm.campaign_id = target_campaign and mm.user_id = m.actor_id and mm.active and mm.role = 'dm') end,
        'item', case when d.id is not null then jsonb_build_object('definition_id', d.id, 'name', d.name,
          'translations', d.translations, 'icon', d.icon, 'category', d.category, 'basic_key', d.basic_key,
          'image_path', coalesce(l.image_path, d.image_path), 'custom_name', l.custom_name) end,
        'quantity', coalesce(m.quantity, sale.units), 'gold', m.delta, 'people', m.people,
        'returnable', case when m.kind = 'took' and m.character_id = mine
          then private.stash_returnable(m.id) else 0 end)
        order by m.created_at desc, m.group_id, d.name, m.id)
      from private.stash_moves m
        left join private.stash_lots l on l.campaign_id = m.campaign_id and l.id = m.lot_id
        -- What a sale was of: the item only when it was one.
        left join lateral (select sum(ln.quantity)::integer units,
            case when count(*) = 1 then (array_agg(ln.definition_id))[1] end definition_id
          from public.shop_order_lines ln
          where ln.campaign_id = m.campaign_id and ln.order_id = m.order_id) sale on m.order_id is not null
        left join public.item_definitions d on d.campaign_id = m.campaign_id
          and d.id = coalesce(l.definition_id, sale.definition_id)
        left join public.characters c on c.campaign_id = m.campaign_id and c.id = m.character_id
      where m.campaign_id = target_campaign and (m.lot_id is not null) = things
        and (before_at is null or m.created_at < before_at) and m.created_at >= oldest), '[]'::jsonb),
    'next_before', case when pages = max_rows and exists (select 1 from private.stash_moves m
        where m.campaign_id = target_campaign and (m.lot_id is not null) = things and m.created_at < oldest)
      then oldest end);
end;
$fn$;

/** The stash as the caller sees it. The caller has already been let in. */
create or replace function private.stash_view(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); dm boolean := private.is_campaign_dm(target_campaign);
  things jsonb := private.stash_moves_view(target_campaign, true, null, 20);
  money jsonb := private.stash_moves_view(target_campaign, false, null, 10);
begin
  return jsonb_build_object(
    'revision', coalesce((select s.revision from private.stashes s where s.campaign_id = target_campaign), 0),
    'gold', coalesce((select s.gold from private.stashes s where s.campaign_id = target_campaign), 0),
    'dm', dm,
    'me', (select jsonb_build_object('character_id', c.id, 'name', c.name, 'gold', coalesce(r.gold, 0),
        'here', c.is_active)
      from public.characters c left join public.character_resources r on r.character_id = c.id
      where not dm and c.id = private.next_session_character(target_campaign, viewer)),
    'people', coalesce((select jsonb_agg(jsonb_build_object('character_id', p.id, 'name', p.name,
          'class_key', sh.build ->> 'classKey', 'here', p.here, 'me', coalesce(not dm and p.user_id = viewer, false))
          || case when dm then jsonb_build_object('user_id', p.user_id) else '{}'::jsonb end
        order by (p.user_id is null), p.here desc, p.name, p.id)
      from (select c.id, c.name, c.is_active here, m.user_id from public.campaign_members m
            join public.characters c on c.id = private.next_session_character(target_campaign, m.user_id)
            where m.campaign_id = target_campaign and m.active and m.role = 'player'
          union all
          select c.id, c.name, false, null from public.characters c
            where dm and c.campaign_id = target_campaign and c.user_id is null and c.archived_at is null) p
        left join public.character_sheets sh on sh.character_id = p.id), '[]'::jsonb),
    'lots', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'quantity', l.quantity, 'source', l.source,
          'custom_name', l.custom_name, 'image_path', l.image_path, 'notes', l.notes, 'created_at', l.created_at,
          'definition', jsonb_build_object('id', d.id, 'campaign_id', d.campaign_id, 'name', d.name,
            'category', d.category, 'icon', d.icon, 'rarity', d.rarity, 'weight_tenths', d.weight_tenths,
            'weight_lb', d.weight_lb, 'value_gp', case when dm then d.value_gp end, 'description', d.description,
            'translations', d.translations, 'slot_kind', d.slot_kind, 'properties', d.properties,
            'origin', d.origin, 'basic_key', d.basic_key, 'is_template', d.is_template, 'archived', d.archived,
            'created_by', case when dm or d.created_by = viewer then d.created_by end, 'revision', d.revision,
            'image_path', d.image_path))
        order by l.created_at desc, l.id)
      from private.stash_lots l
        join public.item_definitions d on d.campaign_id = l.campaign_id and d.id = l.definition_id
      where l.campaign_id = target_campaign and l.quantity > 0), '[]'::jsonb),
    'moves', things -> 'moves', 'more_moves', things ->> 'next_before' is not null,
    'gold_moves', money -> 'moves', 'more_gold', money ->> 'next_before' is not null);
end;
$fn$;

create or replace function public.get_stash(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or target_campaign is null or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return private.stash_view(target_campaign);
end;
$fn$;

create or replace function public.list_stash_moves(target_campaign uuid, of text,
  before_at timestamptz default null, max_rows integer default 20) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or target_campaign is null or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if list_stash_moves.of is null or list_stash_moves.of not in ('things', 'gold')
      or max_rows is null or max_rows not between 1 and 100 then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  return private.stash_moves_view(target_campaign, list_stash_moves.of = 'things', before_at, max_rows);
end;
$fn$;

create or replace function public.leave_in_stash(target_campaign uuid, target_character uuid, lines jsonb,
  request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('leave_in_stash', target_campaign, target_character, lines);
  answer jsonb; line record; stack public.inventory_items; lot uuid; n integer := 0; total integer := 0;
begin
  answer := private.stash_begin(target_campaign, request_id, payload, false);
  if answer is null then
    perform private.stash_character(target_campaign, target_character);
    for line in select * from private.stash_lines(lines, 'item_id') loop
      n := n + 1;
      stack := private.stack_take(target_campaign, target_character, line.line_id, line.line_quantity,
        request_id, md5(request_id::text || ':' || n)::uuid);
      lot := private.lot_add(target_campaign, stack.definition_id, stack.source, stack.custom_name,
        stack.image_path, stack.notes, line.line_quantity);
      perform private.stash_thing(target_campaign, 'left', request_id, lot, line.line_quantity, target_character);
      total := total + line.line_quantity;
    end loop;
    perform private.stash_bump(target_campaign);
    answer := private.stash_finish(target_campaign, request_id, payload,
      jsonb_build_object('group_id', request_id, 'quantity', total));
  end if;
  return answer || jsonb_build_object('stash', private.stash_view(target_campaign));
end;
$fn$;

/** By the DM it is "Dar a", and the Player hears of it: a 'trade_in' by itself is no news. */
create or replace function public.take_from_stash(target_campaign uuid, target_character uuid, lines jsonb,
  request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('take_from_stash', target_campaign, target_character, lines);
  answer jsonb; line record; added jsonb; n integer := 0; total integer := 0; given jsonb := '[]'::jsonb;
begin
  answer := private.stash_begin(target_campaign, request_id, payload, false);
  if answer is null then
    perform private.stash_character(target_campaign, target_character);
    for line in select * from private.stash_lines(lines, 'lot_id') loop
      n := n + 1;
      perform private.lot_take(target_campaign, line.line_id, line.line_quantity);
      added := private.stack_add(target_campaign, target_character, line.line_id, line.line_quantity,
        request_id, md5(request_id::text || ':' || n)::uuid);
      perform private.stash_thing(target_campaign, 'took', request_id, line.line_id, line.line_quantity,
        target_character);
      total := total + line.line_quantity;
      given := given || jsonb_build_array(added || jsonb_build_object('quantity', line.line_quantity,
        'name', (select left(d.name, 80) from public.item_definitions d
          where d.campaign_id = target_campaign and d.id = (added ->> 'definition_id')::uuid)));
    end loop;
    perform private.stash_bump(target_campaign);
    if private.is_campaign_dm(target_campaign) then
      perform private.news_put(target_campaign, private.news_owner(target_campaign, target_character),
        target_character, 'item_received', (given #>> '{0,item_id}')::uuid, jsonb_build_object('items', given));
    end if;
    answer := private.stash_finish(target_campaign, request_id, payload,
      jsonb_build_object('group_id', request_id, 'quantity', total));
  end if;
  return answer || jsonb_build_object('stash', private.stash_view(target_campaign));
end;
$fn$;

/** Gives back what is still loose of one taking. */
create or replace function public.return_to_stash(target_campaign uuid, target_group uuid, target_character uuid,
  request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('return_to_stash', target_campaign, target_group, target_character);
  answer jsonb; m private.stash_moves; lot private.stash_lots; stack record; back integer; part integer;
  target_lot uuid; n integer := 0; total integer := 0;
begin
  answer := private.stash_begin(target_campaign, request_id, payload, false);
  if answer is null then
    perform private.stash_character(target_campaign, target_character);
    for m in select * from private.stash_moves x where x.campaign_id = target_campaign
        and x.group_id = target_group and x.kind = 'took' and x.character_id = target_character
        order by x.lot_id, x.id for update loop
      back := private.stash_returnable(m.id);
      continue when back is null or back = 0;
      select * into lot from private.stash_lots l where l.id = m.lot_id;
      total := total + back;
      update private.stash_moves x set returned = x.returned + back where x.id = m.id;
      target_lot := private.lot_add(target_campaign, lot.definition_id, lot.source, lot.custom_name,
        lot.image_path, lot.notes, back);
      perform private.stash_thing(target_campaign, 'returned', request_id, target_lot, back, target_character);
      for stack in select i.id, i.quantity from public.inventory_items i
          where i.campaign_id = target_campaign and i.character_id = target_character
            and i.definition_id = lot.definition_id and i.source = lot.source and i.equipped_slot is null
            and i.custom_name is not distinct from lot.custom_name
            and i.image_path is not distinct from lot.image_path and i.notes = lot.notes and i.quantity > 0
          order by i.id for update loop
        exit when back = 0;
        part := least(stack.quantity, back);
        n := n + 1;
        perform private.stack_take(target_campaign, target_character, stack.id, part, request_id,
          md5(request_id::text || ':' || n)::uuid);
        back := back - part;
      end loop;
      if back <> 0 then raise exception 'Insufficient quantity' using errcode = 'P0001'; end if;
    end loop;
    if total = 0 then raise exception 'Nothing to return' using errcode = 'P0001'; end if;
    perform private.stash_bump(target_campaign);
    answer := private.stash_finish(target_campaign, request_id, payload,
      jsonb_build_object('group_id', request_id, 'quantity', total));
  end if;
  return answer || jsonb_build_object('stash', private.stash_view(target_campaign));
end;
$fn$;

/** Puts gold in (above 0) or takes it out (below 0). Without a character it comes from nowhere: the DM only. */
create or replace function public.change_stash_gold(target_campaign uuid, target_character uuid, amount numeric,
  request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('change_stash_gold', target_campaign, target_character, amount);
  answer jsonb; dm boolean; moved numeric;
begin
  answer := private.stash_begin(target_campaign, request_id, payload, false);
  if answer is null then
    dm := private.is_campaign_dm(target_campaign);
    if target_character is not null or not dm then
      perform private.stash_character(target_campaign, target_character); end if;
    moved := private.money_arg(abs(amount), 100000000);
    if moved is null or moved = 0 then raise exception 'Invalid request' using errcode = '22023'; end if;
    perform private.stash_gold(target_campaign, case when amount > 0 then moved else -moved end,
      case when amount > 0 then 'gold_in' else 'gold_out' end, request_id, target_character, auth.uid(), dm);
    if target_character is not null then
      perform private.move_gold(target_campaign, target_character, case when amount > 0 then -moved else moved end,
        'stash', jsonb_build_object('group_id', request_id));
    end if;
    answer := private.stash_finish(target_campaign, request_id, payload,
      jsonb_build_object('group_id', request_id, 'gold', moved));
  end if;
  return answer || jsonb_build_object('stash', private.stash_view(target_campaign));
end;
$fn$;

/** Whole gold in equal parts between characters in play; the rest stays. The balance the caller saw keeps a
    second person who pressed at the same moment from sharing the remainder. */
create or replace function public.share_stash_gold(target_campaign uuid, target_characters uuid[],
  seen_gold numeric, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('share_stash_gold', target_campaign, to_jsonb(target_characters), seen_gold);
  answer jsonb; dm boolean; mine uuid; n integer; have numeric; each numeric; person record; balance numeric;
begin
  answer := private.stash_begin(target_campaign, request_id, payload, false);
  if answer is null then
    dm := private.is_campaign_dm(target_campaign);
    if not dm then
      select c.id into mine from public.characters c
        where c.campaign_id = target_campaign and c.user_id = auth.uid() and c.is_active and c.archived_at is null;
      if mine is null then raise exception 'Forbidden' using errcode = '42501'; end if;
    end if;
    n := coalesce(cardinality(target_characters), 0);
    if n not between 1 and 100 or seen_gold is null
        or (select count(distinct x) from unnest(target_characters) x) <> n then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    if (select count(*) from public.characters c join public.campaign_members m
          on m.campaign_id = c.campaign_id and m.user_id = c.user_id and m.active and m.role = 'player'
        where c.campaign_id = target_campaign and c.id = any(target_characters) and c.is_active
          and c.archived_at is null) <> n then
      raise exception 'Character unavailable' using errcode = '42501'; end if;
    select s.gold into have from private.stashes s where s.campaign_id = target_campaign for update;
    have := coalesce(have, 0);
    if have <> seen_gold then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    each := floor(have / n);
    if each < 1 then raise exception 'Insufficient gold' using errcode = 'P0001'; end if;
    perform private.stash_gold(target_campaign, -each * n, 'shared', request_id, mine, auth.uid(), dm,
      jsonb_build_object('people', n));
    for person in select c.id, c.user_id from public.characters c
        where c.campaign_id = target_campaign and c.id = any(target_characters) order by c.id loop
      balance := private.move_gold(target_campaign, person.id, each, 'stash',
        jsonb_build_object('group_id', request_id));
      perform private.news_put(target_campaign, person.user_id, person.id, 'gold_changed', request_id,
        jsonb_build_object('delta', each, 'balance_after', balance, 'movement', 'stash_share',
          'group_id', request_id));
    end loop;
    answer := private.stash_finish(target_campaign, request_id, payload,
      jsonb_build_object('group_id', request_id, 'gold', each * n));
  end if;
  return answer || jsonb_build_object('stash', private.stash_view(target_campaign));
end;
$fn$;

/** The DM takes things out of the game. */
create or replace function public.remove_from_stash(target_campaign uuid, lines jsonb, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('remove_from_stash', target_campaign, lines);
  answer jsonb; line record; total integer := 0;
begin
  answer := private.stash_begin(target_campaign, request_id, payload, true);
  if answer is null then
    for line in select * from private.stash_lines(lines, 'lot_id') loop
      perform private.lot_take(target_campaign, line.line_id, line.line_quantity);
      perform private.stash_thing(target_campaign, 'removed', request_id, line.line_id, line.line_quantity, null);
      total := total + line.line_quantity;
    end loop;
    perform private.stash_bump(target_campaign);
    answer := private.stash_finish(target_campaign, request_id, payload,
      jsonb_build_object('group_id', request_id, 'quantity', total));
  end if;
  return answer || jsonb_build_object('stash', private.stash_view(target_campaign));
end;
$fn$;

/** The DM passes on everything, worn or not, and the gold of somebody who is gone. All or nothing. */
create or replace function public.stash_all_of(target_campaign uuid, target_character uuid, request_id uuid)
  returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare payload jsonb := jsonb_build_array('stash_all_of', target_campaign, target_character);
  answer jsonb; who public.characters; item record; stack public.inventory_items; lot uuid; purse numeric;
  n integer := 0; total integer := 0;
begin
  answer := private.stash_begin(target_campaign, request_id, payload, true);
  if answer is null then
    select * into who from public.characters c
      where c.campaign_id = target_campaign and c.id = target_character for update;
    if who.id is null then raise exception 'Character unavailable' using errcode = '42501'; end if;
    if who.user_id is not null and who.archived_at is null then
      raise exception 'Character in play' using errcode = 'P0001'; end if;
    for item in select i.id, i.quantity from public.inventory_items i
        where i.campaign_id = target_campaign and i.character_id = target_character and i.quantity > 0
        order by i.id for update loop
      n := n + 1;
      stack := private.stack_take(target_campaign, target_character, item.id, item.quantity, request_id,
        md5(request_id::text || ':' || n)::uuid, true);
      lot := private.lot_add(target_campaign, stack.definition_id, stack.source, stack.custom_name,
        stack.image_path, stack.notes, item.quantity);
      perform private.stash_thing(target_campaign, 'left', request_id, lot, item.quantity, target_character);
      total := total + item.quantity;
    end loop;
    select r.gold into purse from public.character_resources r
      where r.campaign_id = target_campaign and r.character_id = target_character for update;
    purse := coalesce(purse, 0);
    if n = 0 and purse = 0 then raise exception 'Item unavailable' using errcode = '42501'; end if;
    if n > 0 then
      perform private.recompute_armor_class(target_campaign, target_character);
      perform private.stash_bump(target_campaign);
    end if;
    if purse > 0 then
      perform private.stash_gold(target_campaign, purse, 'gold_in', request_id, target_character, auth.uid(), true);
      perform private.move_gold(target_campaign, target_character, -purse, 'stash',
        jsonb_build_object('group_id', request_id));
    end if;
    answer := private.stash_finish(target_campaign, request_id, payload,
      jsonb_build_object('group_id', request_id, 'quantity', total, 'gold', purse));
  end if;
  return answer || jsonb_build_object('stash', private.stash_view(target_campaign));
end;
$fn$;

revoke all on function private.stash_begin(uuid, uuid, jsonb, boolean),
  private.stash_finish(uuid, uuid, jsonb, jsonb), private.stash_character(uuid, uuid),
  private.stash_lines(jsonb, text), private.stash_moves_view(uuid, boolean, timestamptz, integer),
  private.stash_view(uuid) from public, anon, authenticated;
revoke all on function public.get_stash(uuid), public.list_stash_moves(uuid, text, timestamptz, integer),
  public.leave_in_stash(uuid, uuid, jsonb, uuid), public.take_from_stash(uuid, uuid, jsonb, uuid),
  public.return_to_stash(uuid, uuid, uuid, uuid), public.change_stash_gold(uuid, uuid, numeric, uuid),
  public.share_stash_gold(uuid, uuid[], numeric, uuid), public.remove_from_stash(uuid, jsonb, uuid),
  public.stash_all_of(uuid, uuid, uuid) from public, anon;
grant execute on function public.get_stash(uuid), public.list_stash_moves(uuid, text, timestamptz, integer),
  public.leave_in_stash(uuid, uuid, jsonb, uuid), public.take_from_stash(uuid, uuid, jsonb, uuid),
  public.return_to_stash(uuid, uuid, uuid, uuid), public.change_stash_gold(uuid, uuid, numeric, uuid),
  public.share_stash_gold(uuid, uuid[], numeric, uuid), public.remove_from_stash(uuid, jsonb, uuid),
  public.stash_all_of(uuid, uuid, uuid) to authenticated;
$ddl$;
begin
  if to_regclass('private.stash_moves') is null then raise exception 'Apply 20270302120000_stash.sql first'; end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.stash_moves') is null
        or to_regclass('pre_private.campaign_requests') is null
        or to_regclass('pre.profiles') is null
        or to_regprocedure('pre_private.next_session_character(uuid,uuid)') is null
        or to_regprocedure('pre_private.is_free_character(uuid,uuid)') is null
        or to_regprocedure('pre_private.news_put(uuid,uuid,uuid,text,uuid,jsonb)') is null
        or to_regprocedure('pre_private.news_owner(uuid,uuid)') is null
        or to_regprocedure('pre_private.money_arg(numeric,numeric)') is null
        or to_regprocedure('pre_private.recompute_armor_class(uuid,uuid)') is null then
      raise exception 'Incomplete PRE prerequisites for the stash RPCs';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
