-- RYT-242 (ADR 067, "Pictures"): pictures through the MCP server.
--
-- What.
--   - private.mcp_picture_visible(kind, campaign, id): whether Players already see a creature or
--     an item, so a DM's picture change for it waits for approval. An item: in the basic catalogue
--     and not archived, made by someone who is not a DM of the campaign, carried by a character,
--     or listed in a shop some Player's character can see (as can_read_item_image). A homebrew
--     creature (template): a
--     combatant from it, not hidden, in an encounter past its draft (as
--     private.can_view_creature_image lets Players read its picture). A pack creature's own
--     campaign picture (srd): never, Players read only the pack picture.
--   - public.mcp_picture_target(kind, campaign, id): for the DM's AI, inside an MCP call, the
--     creature or item a picture goes to: its name, current picture path, revision and whether
--     Players see it. Only the campaign's DM (membership, as the MCP gate counts roles).
--   - Two pending kinds, both run on the DM's approval with the attach RPC the app uses:
--     item_picture (set_item_picture, items): set_item_image; creature_picture
--     (set_creature_picture, bestiary): set_combatant_template_image. The call holds the uploaded
--     file's path, checked against the entity's folder; the preview shows the current and the new
--     picture as `Current picture` and `New picture` fields whose value is "bucket/path".
--     private.mcp_call_valid, mcp_execute and mcp_pending_preview keep their bodies under a
--     `_base` name and the new functions handle these kinds before calling them.
--   - public.media_expired also returns the files of picture changes rejected, failed or expired
--     more than an hour ago that no row uses, so the Worker's hourly purge deletes them: only a file
--     in the change's own campaign folder that the change's member uploaded.
--
-- Adding kinds later. These three functions now hand every other kind to their `_base` bodies.
-- A later migration adds kinds by wrapping again or by redefining the `_base` function; one that
-- redefines private.mcp_call_valid, mcp_execute or mcp_pending_preview in full must keep these two
-- branches (tests/database/mcp-dm-creation.test.ts checks every kind has its three branches).
--
-- Actor matrix. anon: no execution. Outsider, Player, DM of another campaign: Forbidden on
-- mcp_picture_target. The DM's own AI: target reads, queues these kinds (the gate keeps them from
-- Player connections). Approval: only the connection's member, through mcp_decide, as before;
-- set_item_image and set_combatant_template_image keep their own DM and revision checks.
--
-- Data. No tables; nothing is deleted by the migration. The purge deletes only files of decided
-- picture changes that no item, item copy, proposal, template or campaign creature picture uses.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
insert into private.mcp_kinds(kind, tool, toolset) values
  ('item_picture', 'set_item_picture', 'items'),
  ('creature_picture', 'set_creature_picture', 'bestiary')
on conflict (kind) do nothing;

/** Whether Players already see this creature or item (RYT-242). */
create or replace function private.mcp_picture_visible(target_kind text, target_campaign uuid,
  target_id text)
returns boolean language plpgsql stable security definer set search_path = '' as $fn$
begin
  if target_kind = 'item' then
    return exists (select 1 from public.item_definitions d
      where d.campaign_id = target_campaign and d.id = target_id::uuid
        and ((d.basic_key is not null and not d.archived)
          or (d.created_by is not null and not exists (select 1 from public.campaign_members m
            where m.campaign_id = target_campaign and m.user_id = d.created_by and m.role = 'dm'))
          or exists (select 1 from public.inventory_items i
            where i.campaign_id = target_campaign and i.definition_id = d.id and i.quantity > 0)
          or exists (select 1 from public.shop_listings l
            join public.characters c on c.campaign_id = l.campaign_id
            where l.campaign_id = target_campaign and l.definition_id = d.id
              and c.user_id is not null and private.listing_visible(l.id, c.id))));
  elsif target_kind = 'template' then
    return exists (select 1 from public.encounter_combatants c
      join public.encounters e on e.id = c.encounter_id
      where c.campaign_id = target_campaign and c.template_id = target_id::uuid and not c.hidden
        and e.status <> 'draft');
  end if;
  return false;
end;
$fn$;

/** The creature or item a DM's AI is about to give a picture (RYT-242). */
create or replace function public.mcp_picture_target(target_kind text, target_campaign uuid,
  target_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare result jsonb;
begin
  if auth.uid() is null or target_campaign is null or target_id is null
      or private.mcp_role(target_campaign) is distinct from 'dm' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if target_kind in ('item', 'template')
      and target_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  case target_kind
    when 'item' then
      select jsonb_build_object('kind', 'item', 'id', d.id, 'name', d.name, 'path', d.image_path,
          'revision', d.revision, 'archived', d.archived, 'basic_key', d.basic_key,
          'visible', private.mcp_picture_visible('item', target_campaign, target_id))
        into result from public.item_definitions d
       where d.campaign_id = target_campaign and d.id = target_id::uuid;
    when 'template' then
      select jsonb_build_object('kind', 'template', 'id', t.id, 'name', t.name, 'path', t.image_path,
          'revision', t.revision,
          'visible', private.mcp_picture_visible('template', target_campaign, target_id))
        into result from public.combatant_templates t
       where t.campaign_id = target_campaign and t.id = target_id::uuid;
    when 'srd' then
      if target_id !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(target_id) > 80 then
        raise exception 'Invalid request' using errcode = '22023';
      end if;
      result := jsonb_build_object('kind', 'srd', 'id', target_id, 'path', (select i.image_path
          from public.campaign_creature_images i
         where i.campaign_id = target_campaign and i.srd_id = target_id), 'visible', false);
    else
      raise exception 'Invalid request' using errcode = '22023';
  end case;
  if result is null then raise exception 'Unavailable' using errcode = 'P0002'; end if;
  return result;
end;
$fn$;
revoke all on function private.mcp_picture_visible(text, uuid, text) from public, anon, authenticated;
revoke all on function public.mcp_picture_target(text, uuid, text) from public, anon;
grant execute on function public.mcp_picture_target(text, uuid, text) to authenticated;

-- The previous bodies stay, renamed; the new functions handle the picture kinds first.
alter function private.mcp_call_valid(text, jsonb) rename to mcp_call_valid_base;
alter function private.mcp_execute(text, uuid, jsonb, uuid) rename to mcp_execute_base;
alter function private.mcp_pending_preview(text, uuid, jsonb) rename to mcp_pending_preview_base;

create or replace function private.mcp_call_valid(kind text, call jsonb)
returns boolean language plpgsql immutable set search_path = '' as $fn$
begin
  case kind
  when 'item_picture' then
    return coalesce(jsonb_typeof(call -> 'definition') = 'string'
      and (call ->> 'definition') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and jsonb_typeof(call -> 'expected_revision') = 'number'
      and jsonb_typeof(call -> 'path') = 'string'
      and (call ->> 'path') ~ ('^(public|pre)/[0-9a-f-]{36}/' || (call ->> 'definition')
        || '/[0-9a-f-]{36}[.](webp|png|jpg)$'), false);
  when 'creature_picture' then
    return coalesce(jsonb_typeof(call -> 'template') = 'string'
      and (call ->> 'template') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and jsonb_typeof(call -> 'expected_revision') = 'number'
      and jsonb_typeof(call -> 'path') = 'string'
      and (call ->> 'path') ~ ('^(public|pre)/[0-9a-f-]{36}/' || (call ->> 'template')
        || '/[0-9a-f-]{36}[.](webp|png|jpg)$'), false);
  else
    return private.mcp_call_valid_base(kind, call);
  end case;
end;
$fn$;

create or replace function private.mcp_execute(kind text, target_campaign uuid, call jsonb,
  request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  case kind
  when 'item_picture' then
    return public.set_item_image(target_campaign, (call ->> 'definition')::uuid,
      (call ->> 'expected_revision')::bigint, call ->> 'path', request_id);
  when 'creature_picture' then
    return public.set_combatant_template_image(target_campaign, (call ->> 'template')::uuid,
      (call ->> 'expected_revision')::bigint, call ->> 'path', request_id);
  else
    return private.mcp_execute_base(kind, target_campaign, call, request_id);
  end case;
end;
$fn$;

create or replace function private.mcp_pending_preview(kind text, target_campaign uuid, call jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare name text; current_path text;
begin
  case kind
  when 'item_picture' then
    select d.name, d.image_path into name, current_path from public.item_definitions d
     where d.campaign_id = target_campaign and d.id = (call ->> 'definition')::uuid;
    return jsonb_build_object('visible_to_players', true, 'fields', jsonb_build_array(
      private.mcp_field('Item', name),
      private.mcp_field('Current picture', case when current_path is not null
        then 'item-images/' || current_path end),
      private.mcp_field('New picture', 'item-images/' || (call ->> 'path'))));
  when 'creature_picture' then
    select t.name, t.image_path into name, current_path from public.combatant_templates t
     where t.campaign_id = target_campaign and t.id = (call ->> 'template')::uuid;
    return jsonb_build_object('visible_to_players', true, 'fields', jsonb_build_array(
      private.mcp_field('Creature', name),
      private.mcp_field('Current picture', case when current_path is not null
        then 'creature-images/' || current_path end),
      private.mcp_field('New picture', 'creature-images/' || (call ->> 'path'))));
  else
    return private.mcp_pending_preview_base(kind, target_campaign, call);
  end case;
end;
$fn$;

revoke all on function private.mcp_call_valid(text, jsonb),
  private.mcp_execute(text, uuid, jsonb, uuid),
  private.mcp_pending_preview(text, uuid, jsonb) from public, anon, authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.mcp_call_valid(text,jsonb)') is null
        or to_regprocedure('pre_private.mcp_execute(text,uuid,jsonb,uuid)') is null
        or to_regprocedure('pre_private.mcp_pending_preview(text,uuid,jsonb)') is null
        or to_regprocedure('pre_private.mcp_role(uuid)') is null
        or to_regprocedure('pre_private.listing_visible(uuid,uuid)') is null
        or to_regprocedure('pre.set_item_image(uuid,uuid,bigint,text,uuid)') is null
        or to_regprocedure('pre.set_combatant_template_image(uuid,uuid,bigint,text,uuid)') is null
        or to_regclass('pre_private.mcp_kinds') is null then
      raise exception 'Incomplete PRE prerequisites for MCP pictures';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

/**
 * RYT-009 and RYT-242: what the Worker's hourly cron deletes from R2. Album pictures removed more
 * than 30 days ago and album files no picture records a day after upload (as before), and the files
 * of MCP picture changes rejected, failed or expired more than an hour ago that no row uses. Their
 * records leave media.objects here and the Worker deletes the bytes. At most max_rows files.
 */
create or replace function public.media_expired(max_rows integer)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare env text; helper text; budget integer := least(greatest(coalesce(max_rows, 100), 1), 100);
  names text[] := '{}'; batch text[]; campaigns uuid[]; staged jsonb := '[]'::jsonb; found jsonb;
begin
  if not media.from_worker() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  foreach env in array array['public', 'pre'] loop
    if to_regclass(format('%I.chronicle_pictures', env)) is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    -- Only files under this environment's prefix: a PRE copy keeps production paths, and
    -- forgetting a PRE row must never delete a production file.
    execute format('with gone as (
        delete from %1$I.chronicle_pictures p where p.id in (select q.id from %1$I.chronicle_pictures q
          where q.removed_at < now() - interval ''30 days'' order by q.removed_at limit $1)
          and p.removed_at < now() - interval ''30 days''
        returning p.campaign_id, p.full_path, p.thumb_path)
      select coalesce(array_agg(x) filter (where x like $2), ''{}''),
          coalesce(array_agg(distinct g.campaign_id), ''{}'')
        from gone g, unnest(array[g.full_path, g.thumb_path]) x', env)
      into batch, campaigns using greatest(budget / 2, 1), env || '/%';
    names := names || batch;
    if cardinality(campaigns) > 0 and to_regprocedure(helper || '.chronicle_signal(uuid)') is not null then
      execute format('select %I.chronicle_signal(c) from unnest($1::uuid[]) c', helper) using campaigns;
    end if;
    execute format('select coalesce(array_agg(m.name), ''{}'') from (select m.name from media.objects m
        where m.bucket_id = ''chronicle-pictures'' and m.name like $1 and m.created_at < now() - interval ''1 day''
          and m.name <> all($3)
          and not exists (select 1 from %1$I.chronicle_pictures p
            where p.id = case when split_part(m.name, ''/'', 3) ~ $4 then split_part(m.name, ''/'', 3)::uuid end
              and m.name in (p.full_path, p.thumb_path))
        order by m.created_at limit $2) m', env)
      into batch using env || '/%', greatest(budget - cardinality(names), 0), names,
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    names := names || batch;
  end loop;
  delete from media.objects m where m.bucket_id = 'chronicle-pictures' and m.name = any(names);
  -- RYT-242: files of MCP picture changes that will never be attached, per environment.
  foreach env in array array['public', 'pre'] loop
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    if to_regclass(format('%I.mcp_pending', helper)) is null
        or to_regclass(format('%I.item_definitions', env)) is null then continue; end if;
    execute format('with candidates as (
        select distinct case p.kind when ''item_picture'' then ''item-images''
            else ''creature-images'' end as bucket, p.call ->> ''path'' as name, p.user_id
          from %1$I.mcp_pending p
         where p.kind in (''item_picture'', ''creature_picture'')
           and p.status <> ''approved'' and (p.call ->> ''path'') like $1
           and split_part(p.call ->> ''path'', ''/'', 2) = p.campaign_id::text
           and coalesce(p.decided_at, p.expires_at) < now() - interval ''1 hour''
           and (p.status <> ''pending'' or p.expires_at < now() - interval ''1 hour'')),
      unused as (
        select c.bucket, c.name from candidates c
         where exists (select 1 from media.objects m where m.bucket_id = c.bucket and m.name = c.name
             and m.owner = c.user_id)
           and not exists (select 1 from %2$I.item_definitions d where d.image_path = c.name)
           and not exists (select 1 from %2$I.inventory_items i where i.image_path = c.name)
           and not exists (select 1 from %2$I.item_proposals x where x.image_path = c.name)
           and not exists (select 1 from %2$I.combatant_templates t where t.image_path = c.name)
           and not exists (select 1 from %2$I.campaign_creature_images s where s.image_path = c.name)
           and not exists (select 1 from %1$I.mcp_pending q where q.call ->> ''path'' = c.name
             and (q.status = ''approved'' or (q.status = ''pending'' and q.expires_at > now())))
         limit $2),
      gone as (
        delete from media.objects m using unused u
         where m.bucket_id = u.bucket and m.name = u.name
        returning m.bucket_id, m.name)
      select coalesce(jsonb_agg(jsonb_build_object(''bucket'', g.bucket_id, ''name'', g.name)),
          ''[]''::jsonb) from gone g', helper, env)
      into found using env || '/%', greatest(budget - cardinality(names) - jsonb_array_length(staged), 0);
    staged := staged || coalesce(found, '[]'::jsonb);
  end loop;
  return coalesce((select jsonb_agg(jsonb_build_object('bucket', 'chronicle-pictures', 'name', n))
    from unnest(names) n), '[]'::jsonb) || staged;
end;
$$;
revoke all on function public.media_expired(integer) from public, anon, authenticated;
grant execute on function public.media_expired(integer) to anon;
