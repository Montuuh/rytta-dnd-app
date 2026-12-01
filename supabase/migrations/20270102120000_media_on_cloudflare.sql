-- RYT-198: every picture file lives on Cloudflare R2; Supabase keeps the rules and a record per
-- file (ADR 063).
--
-- What.
--   - media.objects: one record per file stored in R2 (bucket, path, owner, size and type in
--     `metadata`, as Storage keeps them). Not exposed: only the functions below touch it.
--   - media.files: the files Supabase knows of, whatever holds them: Storage objects not yet
--     recorded in R2 (the released app until the cut-over) and the R2 records. Built from the
--     columns storage.objects really has; a file in both stores counts once.
--   - The functions that read storage.objects (per-campaign and per-owner quota, account deletion
--     paths, the image and map attach checks) read media.files instead, in public, private, pre
--     and pre_private. The released app keeps uploading to Storage and still passes every check.
--   - public.media_authorize(bucket, names, action): what the media Worker asks before reading,
--     writing or deleting. It answers one boolean per name with the same helpers the Storage
--     policies use, so the rules do not fork.
--   - public.media_record / public.media_forget: the Worker reserves a file's record before it
--     stores the file and forgets the files it deletes. Only the Worker may call them: it sends a
--     key whose SHA-256 sits in media.worker_keys (header x-media-worker); a person calling the
--     RPC directly is refused. Recording takes one lock, then re-checks the write, the quotas, the
--     bucket's size and type limits and a global cap of 8 GB, so R2 stays inside its free 10 GB.
--   - public.media_copy_ticket_ok(ticket, bucket, name): the one-off copy of the Supabase buckets
--     proves itself with a ticket whose SHA-256 sits in media.copy_tickets for an hour, and only
--     for an object Storage holds and no R2 record names yet.
--
-- Actor matrix (media_authorize, per bucket; anon is refused before any check).
--   - Portraits: read as portrait_read_access, write and delete as can_access_portrait (write also
--     needs the path shape and the quota).
--   - Item, creature, shop images and tabletop media: read with access(name, false), write with
--     access(name, true) plus the quota, delete with access(name, true).
--   - Pack pictures: write and read as pack_image_access; delete never (earlier versions name it).
--     The Worker serves them publicly from media.rytta.app (ADR 063, accepted risk).
--   - media_record / media_forget: authenticated through the media Worker only, and only for
--     names media_authorize allows.
--   - media_copy_ticket_ok: the Worker (anon) and the copy function (service role).
--
-- PRE. Storage is global (outside PRE remapping) and so are these records and RPCs: the path's
-- first segment (`pre` or `public`) picks the helpers, as the Storage router does. The rewrite
-- below also covers the PRE copies of the rewritten functions when PRE exists.
--
-- Recovery. Nothing is deleted: Storage keeps its objects and policies until the cut-over. To
-- undo, replace `media.files` by `storage.objects` in the rewritten functions and drop schema media.

-- GLOBAL STORAGE: like storage itself, these live outside the PRE copy (the ETL clones public and
-- private only); the path's first segment tells the environment.
create schema if not exists media;
revoke all on schema media from public, anon, authenticated;

create table if not exists media.objects (
  bucket_id text not null check (bucket_id in ('character-portraits', 'item-images',
    'creature-images', 'shop-images', 'tabletop-media', 'pack-images')),
  name text not null check (char_length(name) between 1 and 300),
  owner uuid,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  primary key (bucket_id, name)
);
alter table media.objects enable row level security;
revoke all on table media.objects from public, anon, authenticated;

create table if not exists media.worker_keys (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
alter table media.worker_keys enable row level security;
revoke all on table media.worker_keys from public, anon, authenticated;

create table if not exists media.copy_tickets (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null
);
alter table media.copy_tickets enable row level security;
revoke all on table media.copy_tickets from public, anon, authenticated;

-- One view over both stores, built from the columns storage.objects has here.
do $view$
declare storage_part text := '';
  has_owner boolean; has_metadata boolean;
begin
  if to_regclass('storage.objects') is not null then
    select exists (select 1 from pg_attribute where attrelid = 'storage.objects'::regclass
        and attname = 'owner' and attnum > 0 and not attisdropped),
      exists (select 1 from pg_attribute where attrelid = 'storage.objects'::regclass
        and attname = 'metadata' and attnum > 0 and not attisdropped)
      into has_owner, has_metadata;
    storage_part := format('select o.bucket_id::text, o.name::text, %s, %s from storage.objects o
      where not exists (select 1 from media.objects m where m.bucket_id = o.bucket_id::text
        and m.name = o.name::text)
      union all ',
      case when has_owner then 'o.owner::uuid' else 'null::uuid' end,
      case when has_metadata then 'o.metadata::jsonb' else '''{}''::jsonb' end);
  end if;
  execute 'create or replace view media.files (bucket_id, name, owner, metadata) as '
    || storage_part
    || 'select m.bucket_id, m.name, m.owner, m.metadata from media.objects m';
end
$view$;
revoke all on media.files from public, anon, authenticated;

-- Every reader of storage.objects reads both stores from now on (public, private, pre and
-- pre_private copies). The function bodies are otherwise unchanged; CREATE OR REPLACE keeps their
-- security definer, search_path and grants.
do $rewrite$
declare f record;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private', 'pre', 'pre_private') and p.prokind = 'f'
       and p.proname in ('account_storage_paths', 'set_combatant_template_image',
         'set_creature_srd_image', 'set_item_image', 'set_shop_image', 'storage_quota_ok',
         'tabletop_media_ok')
       and p.prosrc like '%storage.objects%'
  loop
    execute replace(pg_get_functiondef(f.oid), 'storage.objects', 'media.files');
  end loop;
end
$rewrite$;

create or replace function media.bucket_allows(target_bucket text, object_size bigint,
  object_type text)
returns boolean language sql immutable set search_path = '' as $$
  select object_size is not null and object_size > 0 and object_type is not null and case
    when target_bucket in ('character-portraits', 'item-images', 'creature-images', 'shop-images')
      then object_size <= 1048576 and object_type in ('image/webp', 'image/png', 'image/jpeg')
    when target_bucket = 'pack-images'
      then object_size <= 2097152 and object_type in ('image/webp', 'image/png', 'image/jpeg')
    when target_bucket = 'tabletop-media'
      then object_size <= 20971520 and object_type in ('image/webp', 'image/png', 'image/jpeg',
        'audio/mpeg', 'audio/ogg', 'audio/mp4', 'audio/webm')
    else false end
$$;
revoke all on function media.bucket_allows(text, bigint, text) from public, anon, authenticated;

create or replace function media.allowed(target_bucket text, object_name text, action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or object_name is null or char_length(object_name) > 300
      or object_name !~ '^(public|pre)/' or action not in ('read', 'write', 'delete') then
    return false;
  end if;
  return coalesce(case target_bucket
    when 'character-portraits' then case action
      when 'read' then private.portrait_read_access(object_name)
      when 'write' then object_name ~
          '^(public|pre)/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](webp|png|jpg)$'
        and private.can_access_portrait(object_name)
        and private.storage_quota_ok(target_bucket, object_name)
      else private.can_access_portrait(object_name) end
    when 'item-images' then case action
      when 'read' then private.item_image_access(object_name, false)
      when 'write' then private.item_image_access(object_name, true)
        and private.storage_quota_ok(target_bucket, object_name)
      else private.item_image_access(object_name, true) end
    when 'creature-images' then case action
      when 'read' then private.creature_image_access(object_name, false)
      when 'write' then private.creature_image_access(object_name, true)
        and private.storage_quota_ok(target_bucket, object_name)
      else private.creature_image_access(object_name, true) end
    when 'shop-images' then case action
      when 'read' then private.shop_image_access(object_name, false)
      when 'write' then private.shop_image_access(object_name, true)
        and private.storage_quota_ok(target_bucket, object_name)
      else private.shop_image_access(object_name, true) end
    when 'tabletop-media' then case action
      when 'read' then private.tabletop_media_access(object_name, false)
      when 'write' then private.tabletop_media_access(object_name, true)
        and private.storage_quota_ok(target_bucket, object_name)
      else private.tabletop_media_access(object_name, true) end
    when 'pack-images' then case action
      when 'read' then private.pack_image_access(object_name, false)
      when 'write' then private.pack_image_access(object_name, true)
      else false end
    else false end, false);
end;
$$;
revoke all on function media.allowed(text, text, text) from public, anon, authenticated;

/** True when the request comes from the media Worker (its key's SHA-256 is in media.worker_keys). */
create or replace function media.from_worker()
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare presented text;
begin
  begin
    presented := current_setting('request.headers', true)::json ->> 'x-media-worker';
  exception when others then return false;
  end;
  return presented is not null and char_length(presented) between 32 and 200 and exists (
    select 1 from media.worker_keys k
     where k.hash = encode(sha256(convert_to(presented, 'UTF8')), 'hex'));
end;
$$;
revoke all on function media.from_worker() from public, anon, authenticated;

/** The media Worker's question: may the signed-in person read, write or delete these files? */
create or replace function public.media_authorize(target_bucket text, object_names text[],
  action text)
returns boolean[] language plpgsql stable security definer set search_path = '' as $$
declare answers boolean[] := '{}'; object_name text;
begin
  if auth.uid() is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  if object_names is null or cardinality(object_names) = 0 or cardinality(object_names) > 200 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  foreach object_name in array object_names loop
    answers := answers || media.allowed(target_bucket, object_name, action);
  end loop;
  return answers;
end;
$$;
revoke all on function public.media_authorize(text, text[], text) from public, anon;
grant execute on function public.media_authorize(text, text[], text) to authenticated;

/** Reserves the record of a file the Worker is about to store; false when anything refuses it. */
create or replace function public.media_record(target_bucket text, object_name text,
  object_size bigint, object_type text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare stored bigint;
begin
  if auth.uid() is null or not media.from_worker() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  -- One recorder at a time, so two uploads cannot both pass a quota or the cap.
  perform pg_advisory_xact_lock(hashtext('rytta.media_objects'));
  if not media.bucket_allows(target_bucket, object_size, object_type)
      or not media.allowed(target_bucket, object_name, 'write')
      or exists (select 1 from media.files f where f.bucket_id = target_bucket
        and f.name = object_name) then
    return false;
  end if;
  select coalesce(sum(case when f.metadata->>'size' ~ '^[0-9]{1,15}$'
      then (f.metadata->>'size')::bigint else 0 end), 0)
    into stored from media.files f;
  if stored + object_size > 8000000000 then return false; end if;
  insert into media.objects (bucket_id, name, owner, metadata)
    values (target_bucket, object_name, auth.uid(),
      jsonb_build_object('size', object_size, 'mimetype', object_type));
  return true;
end;
$$;
revoke all on function public.media_record(text, text, bigint, text) from public, anon;
grant execute on function public.media_record(text, text, bigint, text) to authenticated;

/** Forgets the files the person may delete; the Worker removes exactly those from R2. */
create or replace function public.media_forget(target_bucket text, object_names text[])
returns text[] language plpgsql volatile security definer set search_path = '' as $$
declare gone text[];
begin
  if auth.uid() is null or not media.from_worker() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if object_names is null or cardinality(object_names) > 200 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  with deleted as (
    delete from media.objects m
     where m.bucket_id = target_bucket and m.name = any(object_names)
       and media.allowed(target_bucket, m.name, 'delete')
    returning m.name)
  select coalesce(array_agg(name), '{}') into gone from deleted;
  return gone;
end;
$$;
revoke all on function public.media_forget(text, text[]) from public, anon;
grant execute on function public.media_forget(text, text[]) to authenticated;

/**
 * The one-off bucket copy: a ticket stored by its SHA-256 for an hour, valid only for an object
 * Storage holds and no R2 record names (so it can neither invent files nor replace R2 ones).
 */
create or replace function public.media_copy_ticket_ok(ticket text, target_bucket text,
  object_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare held boolean := false;
begin
  if ticket is null or char_length(ticket) not between 32 and 200 or not exists (
      select 1 from media.copy_tickets t
       where t.hash = encode(sha256(convert_to(ticket, 'UTF8')), 'hex') and t.expires_at > now()) then
    return false;
  end if;
  if target_bucket is null or object_name is null then return false; end if;
  if to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = $1 and name = $2)'
      into held using target_bucket, object_name;
  end if;
  return held and not exists (select 1 from media.objects m
    where m.bucket_id = target_bucket and m.name = object_name);
end;
$$;
revoke all on function public.media_copy_ticket_ok(text, text, text) from public, authenticated;
grant execute on function public.media_copy_ticket_ok(text, text, text) to anon;
do $grant$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.media_copy_ticket_ok(text, text, text) to service_role;
  end if;
end
$grant$;
