-- RYT-235: what a DM's own AI prepares that Players will see waits for the DM's approval in Rytta
-- (ADR 067, decision 5): publishing a quest, a person, a thread or a session note of the chronicle
-- that is not DM-only (or hiding one Players saw), a homebrew glossary entry, and adding combatants
-- to a fight that is not a draft or more than 10 at once.
-- Content the Players cannot see runs directly through the existing RPCs and needs nothing here.
--
-- What.
--   - private.mcp_kinds: the kinds a pending change can have, the tool that may queue each one and
--     its toolset (until now spelled in two functions). The Player kinds of RYT-234 move here;
--     mcp_kind_tool and mcp_kind_toolset read it.
--   - New kinds: add_combatants (encounters, add_to_encounter), save_quest, save_person,
--     save_thread and live_note (story; save_quest, save_person, save_thread, add_live_note) and
--     glossary_entry (homebrew, save_glossary_entry).
--   - private.mcp_call_valid and private.mcp_execute gain those kinds; each runs the RPC the DM
--     screens use, with the ids the server chose when it queued the change, so a retry replays.
--   - private.mcp_pending_preview: what a pending change will do, derived by the database from the
--     exact call that will run (never from the AI's own summary): every text Players will read, in
--     full, the names of the characters, items, shops and people involved, and whether Players will
--     see the result. mcp_pending_json returns it as `preview`, and the approval screen shows it.
--     A member sees it only while the change waits and they still have the role it needs;
--     mcp_decide keeps it in private.mcp_pending.preview as it was before the change ran.
--   - private.mcp_person_reveal: what Players start to see when a DM-only person is shown (facts,
--     portrait, threads and notes that were hidden only because of the person).
--
-- Actor matrix: unchanged from RYT-234. Only the connection's member decides; the change runs with
-- their session, so each RPC's own rules apply (these are DM-only or chronicle-gated). A Player's
-- connection never holds a DM toolset (RYT-233), so it cannot queue these kinds.
--
-- No deletion of existing data.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table private.mcp_kinds (
  kind text primary key check (kind ~ '^[a-z_]{2,40}$'),
  tool text not null check (tool ~ '^[a-z_]{2,40}$'),
  toolset text not null check (toolset in ('player', 'bestiary', 'encounters', 'combat',
    'characters', 'items', 'economy', 'story', 'reveal', 'homebrew'))
);
alter table private.mcp_kinds enable row level security;
revoke all on table private.mcp_kinds from public, anon, authenticated;
-- The preview as it was when the member decided; null while the change waits.
alter table private.mcp_pending add column if not exists preview jsonb
  check (preview is null or pg_column_size(preview) <= 262144);
insert into private.mcp_kinds(kind, tool, toolset) values
  ('use_item', 'use_item', 'player'),
  ('checkout', 'buy_from_shop', 'player'),
  ('invite_trade', 'invite_trade', 'player'),
  ('add_combatants', 'add_to_encounter', 'encounters'),
  ('save_quest', 'save_quest', 'story'),
  ('save_person', 'save_person', 'story'),
  ('save_thread', 'save_thread', 'story'),
  ('live_note', 'add_live_note', 'story'),
  ('glossary_entry', 'save_glossary_entry', 'homebrew');

/** The tool that may queue each kind. */
create or replace function private.mcp_kind_tool(kind text)
returns text language sql stable security definer set search_path = '' as $fn$
  select k.tool from private.mcp_kinds k where k.kind = mcp_kind_tool.kind;
$fn$;

/** The toolset each kind belongs to. */
create or replace function private.mcp_kind_toolset(kind text)
returns text language sql stable security definer set search_path = '' as $fn$
  select k.toolset from private.mcp_kinds k where k.kind = mcp_kind_toolset.kind;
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
    else false end, false);
end;
$fn$;

/** Runs one approved change with the member's own session. */
create or replace function private.mcp_execute(kind text, target_campaign uuid, call jsonb,
  request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare line jsonb; listing public.shop_listings; modifier integer;
  revision bigint := case when jsonb_typeof(call -> 'expected_revision') = 'number'
                          then (call ->> 'expected_revision')::bigint end;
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
    when 'add_combatants' then
      return public.add_combatants(target_campaign, (call ->> 'encounter')::uuid, call -> 'entries',
        request_id);
    when 'save_quest' then
      return public.save_quest(target_campaign, (call ->> 'quest')::uuid, revision,
        call -> 'payload');
    when 'save_person' then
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
    else
      raise exception 'Invalid request' using errcode = '22023';
  end case;
end;
$fn$;

/** A field of a preview: a label and its value as text. */
create or replace function private.mcp_field(label text, value text)
returns jsonb language sql immutable set search_path = '' as $fn$
  select jsonb_build_object('label', label, 'value', coalesce(value, ''));
$fn$;

/**
 * What a pending change will do, from the exact call that will run: the texts Players will read in
 * full and the names involved, and whether Players will see the result. RYT-236 adds its kinds.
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
    else
      fields := jsonb_build_array(private.mcp_field('Change', kind));
      visible := true;
  end case;
  return jsonb_build_object('visible_to_players', coalesce(visible, true),
    'fields', coalesce(fields, '[]'::jsonb));
end;
$fn$;

/**
 * What Players start to see when a DM-only person is shown: what was hidden only because of it
 * (the rules of chronicle_thread_secret and chronicle_sticky_secret with the person visible), at
 * most 40 of each, with a count of the rest.
 */
create or replace function private.mcp_person_reveal(target_campaign uuid, person uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare fields jsonb := '[]'::jsonb; total integer;
begin
  if not exists (select 1 from public.chronicle_people p where p.campaign_id = target_campaign
                  and p.id = person and p.dm_only) then
    return fields;
  end if;
  select coalesce(jsonb_agg(x.field), '[]'::jsonb), max(x.total) into fields, total from (
    select private.mcp_field('Fact', case f.kind
        when 'status' then f.status || case when f.body <> '' then ': ' || f.body else '' end
        else f.body end || case when f.certainty <> 'confirmed' then ' (' || f.certainty || ')'
        else '' end) field, count(*) over () total
      from public.chronicle_facts f
     where f.campaign_id = target_campaign and f.person_id = person and not f.dm_only
     order by f.from_episode, f.id limit 40) x;
  if total > 40 then
    fields := fields || jsonb_build_array(private.mcp_field('More facts', (total - 40)::text));
  end if;
  select fields || coalesce(jsonb_agg(private.mcp_field('Portrait',
      coalesce(nullif(pic.caption, ''), 'A picture of the album'))), '[]'::jsonb)
    into fields from public.chronicle_people p
    join public.chronicle_pictures pic on pic.campaign_id = p.campaign_id and pic.id = p.portrait_id
   where p.campaign_id = target_campaign and p.id = person and not pic.dm_only
     and pic.removed_at is null;
  total := null;
  select fields || coalesce(jsonb_agg(x.field), '[]'::jsonb), max(x.total) into fields, total from (
    select private.mcp_field('Thread', other.name || ' (' || k.name || ')'
        || case when t.motive <> '' then ': ' || t.motive else '' end) field, count(*) over () total
      from public.chronicle_threads t
      join public.chronicle_people other on other.campaign_id = t.campaign_id
        and other.id = case when t.from_person = person then t.to_person else t.from_person end
      join public.chronicle_thread_kinds k on k.campaign_id = t.campaign_id and k.id = t.kind_id
     where t.campaign_id = target_campaign and person in (t.from_person, t.to_person)
       and not t.dm_only and not other.dm_only and not k.dm_only
     order by other.name, t.id limit 40) x;
  if total > 40 then
    fields := fields || jsonb_build_array(private.mcp_field('More threads', (total - 40)::text));
  end if;
  total := null;
  select fields || coalesce(jsonb_agg(x.field), '[]'::jsonb), max(x.total) into fields, total from (
    select private.mcp_field('Note', n.body) field, count(*) over () total
      from public.chronicle_stickies n
      left join public.chronicle_threads t on t.campaign_id = n.campaign_id and t.id = n.thread_id
     where n.campaign_id = target_campaign and not n.dm_only
       and (n.person_id = person or person in (t.from_person, t.to_person))
       and (n.person_id is null or n.person_id = person
            or exists (select 1 from public.chronicle_people p where p.campaign_id = target_campaign
                        and p.id = n.person_id and not p.dm_only))
       and (n.thread_id is null or (not t.dm_only
            and not exists (select 1 from public.chronicle_people p
                             where p.campaign_id = target_campaign and p.id <> person
                               and p.id in (t.from_person, t.to_person) and p.dm_only)
            and not exists (select 1 from public.chronicle_thread_kinds k
                             where k.campaign_id = target_campaign and k.id = t.kind_id and k.dm_only)))
     order by n.id limit 40) x;
  if total > 40 then
    fields := fields || jsonb_build_array(private.mcp_field('More notes', (total - 40)::text));
  end if;
  return fields;
end;
$fn$;

/** The role a kind needs: 'player' for the Player toolset, 'dm' for every other. */
create or replace function private.mcp_kind_role(kind text)
returns text language plpgsql stable set search_path = '' as $fn$
begin
  return case private.mcp_kind_toolset(kind) when 'player' then 'player' else 'dm' end;
end;
$fn$;

/** The preview, or a plain one when the stored call cannot be read: it never breaks a list. */
create or replace function private.mcp_safe_preview(kind text, target_campaign uuid, call jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  return private.mcp_pending_preview(kind, target_campaign, call);
exception when others then
  return jsonb_build_object('visible_to_players', true, 'incomplete', true,
    'fields', jsonb_build_array(private.mcp_field('Change', kind)));
end;
$fn$;

/**
 * One pending change as its member (or their AI) reads it. The preview is computed now while the
 * change waits and the member still has the role it needs, and kept as it was at the decision
 * afterwards; a member who lost the role sees none.
 */
create or replace function private.mcp_pending_json(p private.mcp_pending)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  return jsonb_build_object(
    'id', p.id, 'campaign_id', p.campaign_id,
    'campaign_name', (select c.name from public.campaigns c where c.id = p.campaign_id),
    'client_name', (select k.client_name from private.mcp_connections k where k.id = p.connection_id),
    'kind', p.kind, 'summary', p.summary,
    'preview', case
      when p.status <> 'pending' then p.preview
      when p.expires_at > now()
       and private.mcp_role(p.campaign_id) is not distinct from private.mcp_kind_role(p.kind)
        then private.mcp_safe_preview(p.kind, p.campaign_id, p.call) end,
    'status', case when p.status = 'pending' and p.expires_at <= now() then 'expired' else p.status end,
    'error', p.error, 'result', p.result, 'created_at', p.created_at,
    'expires_at', p.expires_at, 'decided_at', p.decided_at);
end;
$fn$;

/**
 * Replaces 20270129120000_mcp_pending_actions.sql: keeps the preview as the member saw it before
 * the change ran, so a decided change shows what it was about, not the values after it.
 */
create or replace function public.mcp_decide(target_pending uuid, approve boolean)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare uid uuid := private.mcp_require_first_party(); p private.mcp_pending; outcome jsonb;
  message text; snapshot jsonb;
begin
  if approve is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select * into p from private.mcp_pending x where x.id = target_pending and x.user_id = uid
    for update;
  if not found then raise exception 'Pending change unavailable' using errcode = 'P0002'; end if;
  if p.status <> 'pending' then return private.mcp_pending_json(p); end if;
  if p.expires_at > now()
     and private.mcp_role(p.campaign_id) is not distinct from private.mcp_kind_role(p.kind) then
    snapshot := private.mcp_safe_preview(p.kind, p.campaign_id, p.call);
    if pg_column_size(snapshot) > 262144 then
      snapshot := jsonb_build_object('visible_to_players', true, 'incomplete', true,
        'fields', jsonb_build_array(private.mcp_field('Change', p.kind)));
    end if;
  end if;
  if p.expires_at <= now() then
    update private.mcp_pending set status = 'expired', decided_at = now(), preview = snapshot
     where id = p.id returning * into p;
  elsif not approve then
    update private.mcp_pending set status = 'rejected', decided_at = now(), preview = snapshot
     where id = p.id returning * into p;
  elsif not private.mcp_still_allowed(p) then
    update private.mcp_pending set status = 'failed', decided_at = now(), preview = snapshot,
        error = 'The connection no longer allows this change'
     where id = p.id returning * into p;
  else
    begin
      outcome := private.mcp_execute(p.kind, p.campaign_id, p.call, p.id);
      update private.mcp_pending set status = 'approved', result = outcome, decided_at = now(),
          preview = snapshot
       where id = p.id returning * into p;
    exception when others then
      get stacked diagnostics message = message_text;
      update private.mcp_pending set status = 'failed', error = private.mcp_safe_error(message),
          decided_at = now(), preview = snapshot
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

revoke all on function private.mcp_kind_tool(text), private.mcp_kind_toolset(text),
  private.mcp_call_valid(text, jsonb), private.mcp_execute(text, uuid, jsonb, uuid),
  private.mcp_field(text, text), private.mcp_pending_preview(text, uuid, jsonb),
  private.mcp_pending_json(private.mcp_pending), private.mcp_person_reveal(uuid, uuid),
  private.mcp_kind_role(text), private.mcp_safe_preview(text, uuid, jsonb)
  from public, anon, authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.mcp_pending') is null
        or to_regprocedure('pre.add_combatants(uuid,uuid,jsonb,uuid)') is null
        or to_regprocedure('pre.save_quest(uuid,uuid,bigint,jsonb)') is null
        or to_regprocedure('pre.save_chronicle_person(uuid,uuid,bigint,jsonb)') is null
        or to_regprocedure('pre.save_chronicle_thread(uuid,uuid,bigint,jsonb)') is null
        or to_regprocedure('pre.add_chronicle_live_note(uuid,uuid,jsonb)') is null
        or to_regprocedure('pre.save_glossary_entry(uuid,uuid,bigint,jsonb)') is null
        or to_regclass('pre.chronicle_people') is null
        or to_regclass('pre.chronicle_thread_kinds') is null
        or to_regclass('pre.combatant_templates') is null
        or to_regclass('pre.chronicle_facts') is null
        or to_regclass('pre.chronicle_stickies') is null
        or to_regprocedure('pre.mcp_decide(uuid,boolean)') is null then
      raise exception 'Incomplete PRE prerequisites for MCP DM creation';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
