-- RYT-236: what a DM's own AI asks for during play waits for the DM's approval in Rytta (ADR 067,
-- decision 5, and D8 B for deletions): gold, hit points and conditions, the party level, a
-- character's vitals and resources, items given, removed or archived, item proposals resolved, new
-- shops, listings and market events, revealing a quest or a person, and deleting an encounter, a
-- quest or a glossary entry.
--
-- What.
--   - New kinds in private.mcp_kinds, each with the tool that may queue it and its toolset:
--     combat (apply_hp, set_condition), economy (give_gold, charge_gold, undo_gold, save_shop,
--     save_listing, market_event), characters (party_level, set_vitals, set_resources), items
--     (grant_item, remove_item, resolve_proposal, archive_item), reveal (reveal_quest,
--     reveal_person), encounters (delete_encounter), story (delete_quest) and homebrew
--     (delete_glossary).
--   - private.mcp_call_valid, private.mcp_execute and private.mcp_pending_preview gain those kinds;
--     the preview shows the names, numbers before and after, and texts the change will touch.
--     Each runs the RPC the DM screens use with the DM's own session, the pending change's id as
--     request id where the RPC takes one, and the revision the server read when it queued the
--     change, so a change made in between refuses the approval instead of being overwritten. Shops
--     and listings are only created, never updated, so an existing access list is never cleared.
--
-- Actor matrix: unchanged from RYT-234 and RYT-235. Only the connection's member decides; a Player
-- connection never holds these toolsets; each RPC keeps its own rules (DM only, except hit points,
-- conditions and vitals of a Player's own character, which the gate already keeps from Players).
--
-- No deletion of existing data by the migration. Deletions it enables run only on the DM's approval,
-- through the delete RPCs the DM screens already use.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
insert into private.mcp_kinds(kind, tool, toolset) values
  ('apply_hp', 'apply_hp', 'combat'),
  ('set_condition', 'set_condition', 'combat'),
  ('give_gold', 'give_gold', 'economy'),
  ('charge_gold', 'charge_gold', 'economy'),
  ('undo_gold', 'undo_gold', 'economy'),
  ('save_shop', 'create_shop', 'economy'),
  ('save_listing', 'sell_in_shop', 'economy'),
  ('market_event', 'start_market_event', 'economy'),
  ('party_level', 'set_party_level', 'characters'),
  ('set_vitals', 'set_character_hp', 'characters'),
  ('set_resources', 'set_resources', 'characters'),
  ('grant_item', 'give_item', 'items'),
  ('remove_item', 'remove_item', 'items'),
  ('resolve_proposal', 'resolve_proposal', 'items'),
  ('archive_item', 'archive_item', 'items'),
  ('reveal_quest', 'reveal_quest', 'reveal'),
  ('reveal_person', 'reveal_person', 'reveal'),
  ('delete_encounter', 'delete_encounter', 'encounters'),
  ('delete_quest', 'delete_quest', 'story'),
  ('delete_glossary', 'delete_glossary_entry', 'homebrew');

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
    when 'add_combatants' then
      jsonb_typeof(call -> 'encounter') = 'string' and jsonb_typeof(call -> 'entries') = 'array'
      and jsonb_array_length(call -> 'entries') between 1 and 30
    when 'save_quest' then
      jsonb_typeof(call -> 'quest') = 'string' and jsonb_typeof(call -> 'payload') = 'object'
      and jsonb_typeof(call -> 'expected_revision') in ('number', 'null')
    when 'save_person' then
      jsonb_typeof(call -> 'person') = 'string' and jsonb_typeof(call -> 'payload') = 'object'
      and jsonb_typeof(call -> 'expected_revision') in ('number', 'null')
    when 'save_thread' then
      jsonb_typeof(call -> 'thread') = 'string' and jsonb_typeof(call -> 'payload') = 'object'
    when 'live_note' then
      jsonb_typeof(call -> 'note') = 'string' and jsonb_typeof(call -> 'payload') = 'object'
    when 'glossary_entry' then
      jsonb_typeof(call -> 'entry') = 'string' and jsonb_typeof(call -> 'payload') = 'object'
      and jsonb_typeof(call -> 'expected_revision') in ('number', 'null')
    when 'apply_hp' then
      jsonb_typeof(call -> 'encounter') = 'string' and jsonb_typeof(call -> 'mode') = 'string'
      and jsonb_typeof(call -> 'hits') = 'array' and jsonb_array_length(call -> 'hits') between 1 and 30
    when 'set_condition' then
      jsonb_typeof(call -> 'combatant') = 'string' and jsonb_typeof(call -> 'condition') = 'string'
      and jsonb_typeof(call -> 'enabled') = 'boolean'
    when 'give_gold' then jsonb_typeof(call -> 'payload') = 'object'
    when 'charge_gold' then jsonb_typeof(call -> 'payload') = 'object'
    when 'undo_gold' then jsonb_typeof(call -> 'group') = 'string'
    when 'save_shop' then jsonb_typeof(call -> 'definition') = 'object'
    when 'save_listing' then
      jsonb_typeof(call -> 'shop') = 'string' and jsonb_typeof(call -> 'definition') = 'object'
    when 'market_event' then
      jsonb_typeof(call -> 'event') = 'string' and jsonb_typeof(call -> 'payload') = 'object'
    when 'party_level' then jsonb_typeof(call -> 'level') in ('number', 'null')
    when 'set_vitals' then
      jsonb_typeof(call -> 'character') = 'string' and jsonb_typeof(call -> 'expected_revision') = 'number'
      and jsonb_typeof(call -> 'current_hp') = 'number' and jsonb_typeof(call -> 'temp_hp') = 'number'
      and jsonb_typeof(call -> 'hit_dice_spent') = 'number'
      and jsonb_typeof(call -> 'death_successes') = 'number'
      and jsonb_typeof(call -> 'death_failures') = 'number'
      and jsonb_typeof(call -> 'heroic_inspiration') = 'boolean'
      and jsonb_typeof(call -> 'conditions') = 'array' and jsonb_typeof(call -> 'slots_used') = 'array'
      and jsonb_typeof(call -> 'tracker_uses') = 'object'
    when 'set_resources' then
      jsonb_typeof(call -> 'character') = 'string' and jsonb_typeof(call -> 'expected_revision') = 'number'
      and jsonb_typeof(call -> 'gold') = 'number' and jsonb_typeof(call -> 'water') = 'number'
      and jsonb_typeof(call -> 'rations') = 'number' and jsonb_typeof(call -> 'exhaustion') = 'number'
    when 'grant_item' then
      jsonb_typeof(call -> 'character') = 'string' and jsonb_typeof(call -> 'definition') = 'string'
      and jsonb_typeof(call -> 'amount') = 'number'
    when 'remove_item' then
      jsonb_typeof(call -> 'item') = 'string' and jsonb_typeof(call -> 'expected_revision') = 'number'
      and jsonb_typeof(call -> 'amount') = 'number'
    when 'resolve_proposal' then
      jsonb_typeof(call -> 'proposal') = 'string' and call ->> 'resolution' in ('accept', 'reject')
      and jsonb_typeof(call -> 'expected_revision') = 'number'
      and jsonb_typeof(call -> 'quantity') in ('number', 'null')
    when 'archive_item' then
      jsonb_typeof(call -> 'definition') = 'string'
      and jsonb_typeof(call -> 'expected_revision') = 'number'
    when 'reveal_quest' then
      jsonb_typeof(call -> 'quest') = 'string' and jsonb_typeof(call -> 'payload') = 'object'
      and jsonb_typeof(call -> 'expected_revision') = 'number'
    when 'reveal_person' then
      jsonb_typeof(call -> 'person') = 'string' and jsonb_typeof(call -> 'payload') = 'object'
      and jsonb_typeof(call -> 'expected_revision') = 'number'
    when 'delete_encounter' then
      jsonb_typeof(call -> 'encounter') = 'string' and jsonb_typeof(call -> 'expected_revision') = 'number'
    when 'delete_quest' then
      jsonb_typeof(call -> 'quest') = 'string' and jsonb_typeof(call -> 'expected_revision') = 'number'
    when 'delete_glossary' then
      jsonb_typeof(call -> 'entry') = 'string' and jsonb_typeof(call -> 'expected_revision') = 'number'
    else false end, false);
end;
$fn$;

/** Runs one approved change with the member's own session. */
create or replace function private.mcp_execute(kind text, target_campaign uuid, call jsonb,
  request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare line jsonb; listing public.shop_listings; modifier integer; result jsonb;
  revision bigint := case when jsonb_typeof(call -> 'expected_revision') = 'number'
                          then (call ->> 'expected_revision')::bigint end;
begin
  case kind
    when 'use_item' then
      return public.use_item(target_campaign, (call ->> 'item')::uuid, revision,
        (call ->> 'amount')::integer, request_id);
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
    when 'add_combatants' then
      return public.add_combatants(target_campaign, (call ->> 'encounter')::uuid, call -> 'entries',
        request_id);
    when 'save_quest', 'reveal_quest' then
      return public.save_quest(target_campaign, (call ->> 'quest')::uuid, revision,
        call -> 'payload');
    when 'save_person', 'reveal_person' then
      return public.save_chronicle_person(target_campaign, (call ->> 'person')::uuid, revision,
        call -> 'payload');
    when 'save_thread' then
      return public.save_chronicle_thread(target_campaign, (call ->> 'thread')::uuid, null,
        call -> 'payload');
    when 'live_note' then
      return public.add_chronicle_live_note(target_campaign, (call ->> 'note')::uuid,
        call -> 'payload');
    when 'glossary_entry' then
      return public.save_glossary_entry(target_campaign, (call ->> 'entry')::uuid, revision,
        call -> 'payload');
    when 'apply_hp' then
      return public.apply_combat_hp(target_campaign, (call ->> 'encounter')::uuid,
        call ->> 'mode', call -> 'hits', request_id);
    when 'set_condition' then
      return public.set_combat_condition(target_campaign, (call ->> 'combatant')::uuid,
        call ->> 'condition', (call ->> 'enabled')::boolean, request_id);
    when 'give_gold' then
      return public.award_gold(target_campaign, call -> 'payload', request_id);
    when 'charge_gold' then
      return public.charge_gold(target_campaign, call -> 'payload', request_id);
    when 'undo_gold' then
      return public.undo_gold(target_campaign, (call ->> 'group')::uuid, request_id);
    when 'save_shop' then
      return jsonb_build_object('id', public.save_shop(target_campaign, null, null,
        call -> 'definition', request_id));
    when 'save_listing' then
      return jsonb_build_object('id', public.save_listing(target_campaign,
        (call ->> 'shop')::uuid, null, null, call -> 'definition', request_id));
    when 'market_event' then
      return public.start_market_event(target_campaign, (call ->> 'event')::uuid, call -> 'payload',
        request_id);
    when 'party_level' then
      return to_jsonb(public.set_party_level(target_campaign,
        case when jsonb_typeof(call -> 'level') = 'number' then (call ->> 'level')::integer end,
        request_id));
    when 'set_vitals' then
      return to_jsonb(public.set_character_vitals(target_campaign, (call ->> 'character')::uuid,
        revision, (call ->> 'current_hp')::integer, (call ->> 'temp_hp')::integer,
        (call ->> 'hit_dice_spent')::integer, (call ->> 'death_successes')::integer,
        (call ->> 'death_failures')::integer, (call ->> 'heroic_inspiration')::boolean,
        array(select jsonb_array_elements_text(call -> 'conditions')),
        array(select (x)::integer from jsonb_array_elements_text(call -> 'slots_used')
          with ordinality s(x, n) order by s.n),
        call -> 'tracker_uses', request_id));
    when 'set_resources' then
      return to_jsonb(public.set_character_resources(target_campaign, (call ->> 'character')::uuid,
        revision, (call ->> 'gold')::numeric, (call ->> 'water')::integer,
        (call ->> 'rations')::integer, (call ->> 'exhaustion')::integer, request_id,
        call ->> 'reason'));
    when 'grant_item' then
      return public.grant_item(target_campaign, (call ->> 'character')::uuid,
        (call ->> 'definition')::uuid, (call ->> 'amount')::integer, request_id);
    when 'remove_item' then
      return public.remove_item(target_campaign, (call ->> 'item')::uuid, revision,
        (call ->> 'amount')::integer, request_id);
    when 'resolve_proposal' then
      return public.resolve_item_proposal(target_campaign, (call ->> 'proposal')::uuid,
        call ->> 'resolution', null, null,
        case when jsonb_typeof(call -> 'quantity') = 'number' then (call ->> 'quantity')::integer end,
        call ->> 'note', revision, request_id);
    when 'archive_item' then
      return public.archive_item_definition(target_campaign, (call ->> 'definition')::uuid, revision,
        request_id);
    when 'delete_encounter' then
      -- The encounter the DM approved deleting, unchanged since: a fight that gained combatants, a
      -- plan or an outcome since then is refused, and one already gone is a failure.
      perform 1 from public.campaigns c where c.id = target_campaign for update;
      perform 1 from public.encounters e where e.campaign_id = target_campaign
        and e.id = (call ->> 'encounter')::uuid
        and e.revision = (call ->> 'expected_revision')::bigint for update;
      if not found then raise exception 'Stale revision' using errcode = 'P0001'; end if;
      result := public.delete_encounter(target_campaign, (call ->> 'encounter')::uuid);
      if not coalesce((result ->> 'deleted')::boolean, false) then
        raise exception 'Encounter unavailable' using errcode = 'P0001';
      end if;
      return result;
    when 'delete_quest' then
      return public.delete_quest(target_campaign, (call ->> 'quest')::uuid, revision);
    when 'delete_glossary' then
      return public.delete_glossary_entry(target_campaign, (call ->> 'entry')::uuid, revision);
    else
      raise exception 'Invalid request' using errcode = '22023';
  end case;
end;
$fn$;

/**
 * What a pending change will do, from the exact call that will run: the texts Players will read in
 * full and the names involved, and whether Players will see the result. RYT-236: every kind.
 */
create or replace function private.mcp_pending_preview(kind text, target_campaign uuid, call jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare fields jsonb := '[]'::jsonb; visible boolean := false; payload jsonb := call -> 'payload';
  line jsonb; entry jsonb;
begin
  case kind
    when 'use_item' then
      select jsonb_build_array(
          private.mcp_field('Character', c.name), private.mcp_field('Item', d.name),
          private.mcp_field('Quantity', i.quantity::text || ' → ' ||
            (i.quantity - (call ->> 'amount')::integer)::text))
        into fields
        from public.inventory_items i
        join public.item_definitions d on d.id = i.definition_id and d.campaign_id = i.campaign_id
        join public.characters c on c.id = i.character_id and c.campaign_id = i.campaign_id
       where i.campaign_id = target_campaign and i.id = (call ->> 'item')::uuid;
    when 'checkout' then
      fields := jsonb_build_array(
        private.mcp_field('Character', (select c.name from public.characters c
          where c.campaign_id = target_campaign and c.id = (call ->> 'character')::uuid)),
        private.mcp_field('Shop', (select s.name from public.shops s
          where s.campaign_id = target_campaign and s.id = (call ->> 'shop')::uuid)));
      for line in select * from jsonb_array_elements(call -> 'lines') loop
        fields := fields || jsonb_build_array(private.mcp_field(
          coalesce((select d.name from public.shop_listings l
              join public.shops s on s.id = l.shop_id and s.campaign_id = target_campaign
              join public.item_definitions d on d.id = l.definition_id
                and d.campaign_id = target_campaign
             where l.id = (line ->> 'listing_id')::uuid
               and l.shop_id = (call ->> 'shop')::uuid), 'Item'),
          (line ->> 'quantity') || ' × ' || (line ->> 'unit_price') || ' gp'));
      end loop;
      if coalesce(call ->> 'note', '') <> '' then
        fields := fields || jsonb_build_array(private.mcp_field('Note to the DM', call ->> 'note'));
      end if;
    when 'invite_trade' then
      visible := true;
      fields := jsonb_build_array(
        private.mcp_field('From', (select c.name from public.characters c
          where c.campaign_id = target_campaign and c.id = (call ->> 'from')::uuid)),
        private.mcp_field('To', (select c.name from public.characters c
          where c.campaign_id = target_campaign and c.id = (call ->> 'to')::uuid)));
    when 'add_combatants' then
      select e.status <> 'draft', jsonb_build_array(private.mcp_field('Encounter',
          e.name || ' (' || e.status || ')'))
        into visible, fields
        from public.encounters e
       where e.campaign_id = target_campaign and e.id = (call ->> 'encounter')::uuid;
      for entry in select * from jsonb_array_elements(call -> 'entries') loop
        fields := coalesce(fields, '[]'::jsonb) || jsonb_build_array(case entry ->> 'kind'
          when 'character' then private.mcp_field('Character', (select c.name from public.characters c
            where c.campaign_id = target_campaign and c.id = (entry ->> 'character_id')::uuid))
          else private.mcp_field('Creature', coalesce(entry ->> 'name', (select t.name
              from public.combatant_templates t where t.campaign_id = target_campaign
               and t.id = (entry ->> 'template_id')::uuid), '?')
            || ' × ' || coalesce(entry ->> 'count', '1')
            || case when (entry ->> 'hidden')::boolean then ', hidden from Players' else '' end) end);
      end loop;
    when 'save_quest' then
      visible := coalesce((payload ->> 'published')::boolean, false)
        or coalesce((select q.published from public.quests q where q.campaign_id = target_campaign
                      and q.id = (call ->> 'quest')::uuid), false);
      fields := jsonb_build_array(private.mcp_field('Title', payload ->> 'title'),
        private.mcp_field('Summary', payload ->> 'summary'),
        private.mcp_field('State', payload ->> 'status'),
        private.mcp_field('Published', payload ->> 'published'));
      for entry in select * from jsonb_array_elements(coalesce(payload -> 'objectives', '[]'::jsonb)) loop
        fields := fields || jsonb_build_array(private.mcp_field(
          case when (entry ->> 'visible')::boolean then 'Objective' else 'Hidden objective' end,
          entry ->> 'body'));
      end loop;
      if coalesce(payload ->> 'note', '') <> '' then
        fields := fields || jsonb_build_array(private.mcp_field('DM note (DM only)', payload ->> 'note'));
      end if;
    when 'save_person' then
      visible := not coalesce((payload ->> 'dm_only')::boolean, true)
        or exists (select 1 from public.chronicle_people p where p.campaign_id = target_campaign
                    and p.id = (call ->> 'person')::uuid and not p.dm_only);
      fields := jsonb_build_array(private.mcp_field('Name', payload ->> 'name'),
        private.mcp_field('Played by', payload ->> 'played_by'),
        private.mcp_field('Also known as', (select string_agg(a, ', ')
          from jsonb_array_elements_text(coalesce(payload -> 'aliases', '[]'::jsonb)) a)),
        private.mcp_field('Role', payload ->> 'role'),
        private.mcp_field('Description', payload ->> 'description'),
        private.mcp_field('Faction', payload ->> 'faction'),
        private.mcp_field('Place', payload ->> 'place'),
        private.mcp_field('DM only', payload ->> 'dm_only'));
      if not coalesce((payload ->> 'dm_only')::boolean, true) then
        fields := fields || private.mcp_person_reveal(target_campaign, (call ->> 'person')::uuid);
      end if;
    when 'save_thread' then
      visible := not coalesce((payload ->> 'dm_only')::boolean, true);
      fields := jsonb_build_array(
        private.mcp_field('From', (select p.name from public.chronicle_people p
          where p.campaign_id = target_campaign and p.id = (payload ->> 'from_person')::uuid)),
        private.mcp_field('To', (select p.name from public.chronicle_people p
          where p.campaign_id = target_campaign and p.id = (payload ->> 'to_person')::uuid)),
        private.mcp_field('Kind', (select k.name from public.chronicle_thread_kinds k
          where k.campaign_id = target_campaign and k.id = (payload ->> 'kind_id')::uuid)),
        private.mcp_field('Motive', payload ->> 'motive'),
        private.mcp_field('Certainty', payload ->> 'certainty'),
        private.mcp_field('DM only', payload ->> 'dm_only'));
    when 'live_note' then
      visible := not coalesce((payload ->> 'dm_only')::boolean, true);
      fields := jsonb_build_array(private.mcp_field('Note', payload ->> 'body'),
        private.mcp_field('DM only', payload ->> 'dm_only'));
    when 'glossary_entry' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Category', payload ->> 'category'),
        private.mcp_field('Name', payload ->> 'name'),
        private.mcp_field('Also known as', (select string_agg(a, ', ')
          from jsonb_array_elements_text(coalesce(payload -> 'aliases', '[]'::jsonb)) a)),
        private.mcp_field('Summary', payload ->> 'summary'),
        private.mcp_field('Text', payload ->> 'body'));
      for entry in select * from jsonb_array_elements(coalesce(payload -> 'facts', '[]'::jsonb)) loop
        fields := fields || jsonb_build_array(private.mcp_field('Fact',
          (entry ->> 'label') || ': ' || (entry ->> 'value')));
      end loop;
    when 'apply_hp' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Encounter', (select e.name from public.encounters e
          where e.campaign_id = target_campaign and e.id = (call ->> 'encounter')::uuid)),
        private.mcp_field('Change', call ->> 'mode'));
      for line in select * from jsonb_array_elements(call -> 'hits') loop
        fields := fields || jsonb_build_array(private.mcp_field(
          coalesce((select c.name from public.encounter_combatants c
            where c.campaign_id = target_campaign and c.id = (line ->> 'combatant_id')::uuid), 'Combatant'),
          coalesce((select c.current_hp::text || '/' || c.max_hp::text from public.encounter_combatants c
            where c.campaign_id = target_campaign and c.id = (line ->> 'combatant_id')::uuid), '?')
            || ', ' || (call ->> 'mode') || ' ' || (line ->> 'amount')));
      end loop;
    when 'set_condition' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Combatant', (select c.name
          from public.encounter_combatants c
          where c.campaign_id = target_campaign and c.id = (call ->> 'combatant')::uuid)),
        private.mcp_field('Condition', (call ->> 'condition') || case when (call ->> 'enabled')::boolean
          then ' on' else ' off' end));
    when 'give_gold', 'charge_gold' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Reason', payload ->> 'reason'));
      for line in select * from jsonb_array_elements(coalesce(payload -> 'lines', '[]'::jsonb)) loop
        fields := fields || jsonb_build_array(private.mcp_field(
          coalesce((select c.name from public.characters c
            where c.campaign_id = target_campaign and c.id = (line ->> 'character_id')::uuid), 'Character'),
          coalesce((select r.gold::text from public.character_resources r
            where r.campaign_id = target_campaign and r.character_id = (line ->> 'character_id')::uuid), '?')
            || case kind when 'give_gold' then ' + ' else ' − ' end || (line ->> 'amount') || ' gp'));
      end loop;
    when 'undo_gold' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Undo', (select string_agg(coalesce(c.name, '?') ||
          ' ' || m.delta::text || ' gp', ', ') from public.gold_movements m
          left join public.characters c on c.id = m.character_id
          where m.campaign_id = target_campaign and m.group_id = (call ->> 'group')::uuid)));
    when 'save_shop' then
      visible := (call -> 'definition' ->> 'visibility') = 'party';
      fields := jsonb_build_array(private.mcp_field('Shop', call -> 'definition' ->> 'name'),
        private.mcp_field('Description', call -> 'definition' ->> 'description'),
        private.mcp_field('Visibility', call -> 'definition' ->> 'visibility'),
        private.mcp_field('Purchases', call -> 'definition' ->> 'mode'));
    when 'save_listing' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Shop', (select s.name from public.shops s
          where s.campaign_id = target_campaign and s.id = (call ->> 'shop')::uuid)),
        private.mcp_field('Item', (select d.name from public.item_definitions d
          where d.campaign_id = target_campaign and d.id = (call -> 'definition' ->> 'definition_id')::uuid)),
        private.mcp_field('Price', coalesce(call -> 'definition' ->> 'price', (select d.value_gp::text
          from public.item_definitions d where d.campaign_id = target_campaign
           and d.id = (call -> 'definition' ->> 'definition_id')::uuid), '0') || ' gp'),
        private.mcp_field('Stock', coalesce(call -> 'definition' ->> 'stock', 'unlimited')));
    when 'market_event' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Event', payload ->> 'name'),
        private.mcp_field('Players read', payload ->> 'player_line'),
        private.mcp_field('Prices', (payload ->> 'percent') || '%'),
        private.mcp_field('Categories', (select string_agg(x, ', ')
          from jsonb_array_elements_text(payload -> 'categories') x)),
        private.mcp_field('Shops', (select string_agg(s.name, ', ') from public.shops s
          where s.campaign_id = target_campaign and s.id::text in (select jsonb_array_elements_text(payload -> 'shop_ids')))));
    when 'party_level' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Party level',
        coalesce((select c.party_level::text from public.campaigns c where c.id = target_campaign), 'none')
        || ' → ' || coalesce(call ->> 'level', 'none')));
    when 'set_vitals' then
      visible := true;
      select jsonb_build_array(private.mcp_field('Character', c.name),
          private.mcp_field('Hit points', v.current_hp::text || ' → ' || (call ->> 'current_hp')),
          private.mcp_field('Temporary hit points', v.temp_hp::text || ' → ' || (call ->> 'temp_hp')),
          private.mcp_field('Conditions', coalesce(array_to_string(v.conditions, ', '), '') || ' → '
            || coalesce((select string_agg(x, ', ') from jsonb_array_elements_text(call -> 'conditions') x), '')),
          private.mcp_field('Hit dice spent', v.hit_dice_spent::text || ' → ' || (call ->> 'hit_dice_spent')),
          private.mcp_field('Death saves', v.death_successes::text || '/' || v.death_failures::text || ' → '
            || (call ->> 'death_successes') || '/' || (call ->> 'death_failures')),
          private.mcp_field('Heroic inspiration', v.heroic_inspiration::text || ' → '
            || (call ->> 'heroic_inspiration')),
          private.mcp_field('Spell slots used', coalesce(array_to_string(v.slots_used, ', '), '') || ' → '
            || coalesce((select string_agg(x, ', ') from jsonb_array_elements_text(call -> 'slots_used') x), '')),
          private.mcp_field('Feature uses', coalesce(v.tracker_uses::text, '{}') || ' → '
            || coalesce(call ->> 'tracker_uses', '{}')))
        into fields
        from public.characters c join public.character_vitals v on v.character_id = c.id
       where c.campaign_id = target_campaign and c.id = (call ->> 'character')::uuid;
    when 'set_resources' then
      visible := true;
      select jsonb_build_array(private.mcp_field('Character', c.name),
          private.mcp_field('Gold', r.gold::text || ' → ' || (call ->> 'gold')),
          private.mcp_field('Water', r.water_units::text || ' → ' || (call ->> 'water')),
          private.mcp_field('Rations', r.rations::text || ' → ' || (call ->> 'rations')),
          private.mcp_field('Exhaustion', r.exhaustion::text || ' → ' || (call ->> 'exhaustion')))
        into fields
        from public.characters c join public.character_resources r on r.character_id = c.id
       where c.campaign_id = target_campaign and c.id = (call ->> 'character')::uuid;
    when 'grant_item' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Character', (select c.name from public.characters c
          where c.campaign_id = target_campaign and c.id = (call ->> 'character')::uuid)),
        private.mcp_field('Item', (select d.name from public.item_definitions d
          where d.campaign_id = target_campaign and d.id = (call ->> 'definition')::uuid)),
        private.mcp_field('Quantity', call ->> 'amount'));
    when 'remove_item' then
      visible := true;
      select jsonb_build_array(private.mcp_field('Character', c.name), private.mcp_field('Item', d.name),
          private.mcp_field('Quantity', i.quantity::text || ' → ' ||
            (i.quantity - (call ->> 'amount')::integer)::text))
        into fields
        from public.inventory_items i
        join public.item_definitions d on d.id = i.definition_id and d.campaign_id = i.campaign_id
        join public.characters c on c.id = i.character_id and c.campaign_id = i.campaign_id
       where i.campaign_id = target_campaign and i.id = (call ->> 'item')::uuid;
    when 'resolve_proposal' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Proposal', (select p.draft ->> 'name'
          from public.item_proposals p where p.campaign_id = target_campaign
           and p.id = (call ->> 'proposal')::uuid)),
        private.mcp_field('Decision', call ->> 'resolution'),
        private.mcp_field('Note to the Player', call ->> 'note'));
    when 'archive_item' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Archive', (select d.name
          from public.item_definitions d where d.campaign_id = target_campaign
           and d.id = (call ->> 'definition')::uuid)));
    when 'reveal_quest' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Reveal the quest', payload ->> 'title'),
        private.mcp_field('Summary', payload ->> 'summary'),
        private.mcp_field('State', payload ->> 'status'));
      for entry in select * from jsonb_array_elements(coalesce(payload -> 'objectives', '[]'::jsonb)) loop
        if (entry ->> 'visible')::boolean then
          fields := fields || jsonb_build_array(private.mcp_field('Objective', entry ->> 'body'));
        end if;
      end loop;
    when 'reveal_person' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Reveal', payload ->> 'name'),
        private.mcp_field('Also known as', (select string_agg(a, ', ')
          from jsonb_array_elements_text(coalesce(payload -> 'aliases', '[]'::jsonb)) a)),
        private.mcp_field('Played by', payload ->> 'played_by'),
        private.mcp_field('Role', payload ->> 'role'),
        private.mcp_field('Description', payload ->> 'description'),
        private.mcp_field('Faction', payload ->> 'faction'),
        private.mcp_field('Place', payload ->> 'place'))
        || private.mcp_person_reveal(target_campaign, (call ->> 'person')::uuid);
    when 'delete_encounter' then
      visible := coalesce((select e.status <> 'draft' from public.encounters e
        where e.campaign_id = target_campaign and e.id = (call ->> 'encounter')::uuid), false);
      fields := jsonb_build_array(private.mcp_field('Delete the encounter', (select e.name || ' ('
          || e.status || ', ' || (select count(*) from public.encounter_combatants c
            where c.campaign_id = e.campaign_id and c.encounter_id = e.id)::text || ' combatants)'
          from public.encounters e where e.campaign_id = target_campaign
           and e.id = (call ->> 'encounter')::uuid)),
        private.mcp_field('Undo', 'This cannot be undone'));
    when 'delete_quest' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Delete the quest', (select q.title
          from public.quests q where q.campaign_id = target_campaign and q.id = (call ->> 'quest')::uuid)),
        private.mcp_field('Undo', 'This cannot be undone'));
    when 'delete_glossary' then
      visible := true;
      fields := jsonb_build_array(private.mcp_field('Delete the entry', (select g.name
          from public.glossary_entries g where g.campaign_id = target_campaign
           and g.id = (call ->> 'entry')::uuid)),
        private.mcp_field('Undo', 'This cannot be undone'));
    else
      fields := jsonb_build_array(private.mcp_field('Change', kind));
      visible := true;
  end case;
  return jsonb_build_object('visible_to_players', coalesce(visible, true),
    'fields', coalesce(fields, '[]'::jsonb));
end;
$fn$;

/** Every refusal the RPCs these kinds run can give, most specific first; anything else is generic. */
create or replace function private.mcp_safe_error(message text)
returns text language sql immutable set search_path = '' as $fn$
  select coalesce((select k.reason from unnest(array['Price changed', 'Stale revision',
      'Insufficient gold', 'Insufficient quantity', 'Insufficient items', 'Insufficient',
      'Unavailable listing', 'Unavailable shop', 'Shop unavailable', 'Listing unavailable',
      'Shop closed', 'Out of stock', 'Item unavailable', 'Item equipped', 'Character unavailable',
      'Partner busy', 'Trade busy', 'Character absent', 'Encounter live', 'Encounter closed',
      'Encounter locked', 'Encounter unavailable', 'Combatant unavailable', 'Proposal closed',
      'Proposal unavailable', 'Already undone', 'Not undoable', 'Undo conflict', 'Open orders',
      'Gold limit', 'Quota exceeded', 'Invalid vitals', 'Invalid level', 'Invalid quantity',
      'Invalid state', 'Entry unavailable', 'Kind in use', 'Sheet incomplete', 'Too large',
      'Quest unavailable', 'Template unavailable', 'Event unavailable', 'Entry protected',
      'Change pending', 'Episode in use', 'Above party level',
      'Duplicate name', 'Encounter busy', 'Invalid transition', 'Not found', 'Unavailable',
      'Forbidden', 'Invalid request', 'Request mismatch', 'Not enough'])
      with ordinality k(reason, n)
     where position(k.reason in coalesce(message, '')) > 0 order by k.n limit 1),
    'Rytta refused the change');
$fn$;

revoke all on function private.mcp_call_valid(text, jsonb),
  private.mcp_execute(text, uuid, jsonb, uuid),
  private.mcp_pending_preview(text, uuid, jsonb), private.mcp_safe_error(text) from public, anon, authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.mcp_kinds') is null
        or to_regprocedure('pre.apply_combat_hp(uuid,uuid,text,jsonb,uuid)') is null
        or to_regprocedure('pre.set_combat_condition(uuid,uuid,text,boolean,uuid)') is null
        or to_regprocedure('pre.award_gold(uuid,jsonb,uuid)') is null
        or to_regprocedure('pre.charge_gold(uuid,jsonb,uuid)') is null
        or to_regprocedure('pre.undo_gold(uuid,uuid,uuid)') is null
        or to_regprocedure('pre.save_shop(uuid,uuid,bigint,jsonb,uuid)') is null
        or to_regprocedure('pre.save_listing(uuid,uuid,uuid,bigint,jsonb,uuid)') is null
        or to_regprocedure('pre.start_market_event(uuid,uuid,jsonb,uuid)') is null
        or to_regprocedure('pre.set_party_level(uuid,integer,uuid)') is null
        or to_regprocedure('pre.set_character_vitals(uuid,uuid,bigint,integer,integer,integer,integer,integer,boolean,text[],integer[],jsonb,uuid,boolean,text)') is null
        or to_regprocedure('pre.set_character_resources(uuid,uuid,bigint,numeric,integer,integer,integer,uuid,text)') is null
        or to_regprocedure('pre.grant_item(uuid,uuid,uuid,integer,uuid)') is null
        or to_regprocedure('pre.remove_item(uuid,uuid,bigint,integer,uuid)') is null
        or to_regprocedure('pre.resolve_item_proposal(uuid,uuid,text,jsonb,uuid,integer,text,bigint,uuid)') is null
        or to_regprocedure('pre.archive_item_definition(uuid,uuid,bigint,uuid)') is null
        or to_regprocedure('pre.delete_encounter(uuid,uuid)') is null
        or to_regprocedure('pre.delete_quest(uuid,uuid,bigint)') is null
        or to_regprocedure('pre.delete_glossary_entry(uuid,uuid,bigint)') is null
        or to_regprocedure('pre_private.mcp_pending_preview(text,uuid,jsonb)') is null
        or to_regprocedure('pre_private.mcp_person_reveal(uuid,uuid)') is null
        or to_regclass('pre.gold_movements') is null
        or to_regclass('pre.item_proposals') is null then
      raise exception 'Incomplete PRE prerequisites for MCP DM live play';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
