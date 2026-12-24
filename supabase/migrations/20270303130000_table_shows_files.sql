-- RYT-266, part 2 of 4: the files of what the DM shows (ADR 081). Tables and RPCs are in
-- 20270303120000_table_shows.sql.
--
-- What.
--   - Bucket shown-pictures, in the private R2 bucket of each environment: '<env>/<campaign>/<file>/(full|thumb).
--     (webp|jpg|png)'. Images up to 4 MB. Nothing in a path says what it is: the media Worker copies the original
--     there (POST /storage/v1/object/copy), so the address of a painting, which is its name, never leaves.
--   - private.shown_file_access: the rule. media.shown_file_allowed asks the one of the environment that the path
--     names, with canonical ids only; media.allowed, which media_authorize, media_record and media_forget use, asks
--     that one.
--   - private.storage_quota_ok: these files count in the total of the campaign's owner and not in the limits of the
--     other buckets. The campaign has its own: shown_mb_per_campaign (512).
--   - public.media_expired also hands out the files that no show names a day after they were copied: never sent,
--     removed by the DM, or of a campaign that is gone.
--
-- Actor matrix.
--   read: a file that some show of its campaign names, for the DM, for whoever has it in front of them, for every
--     Player who has come while it is shown to everybody, and for whoever keeps it, with the chronicle on.
--   write: the DM, a file that no show names, while the campaign has room. delete: the DM, the same files.
--   Everybody else, an OAuth token included: no, and the same no for a file that does not exist. A Player who was
--     not chosen gets it also knowing the path.
--   media_expired: the media Worker's key alone, as before.
-- A signed link lives as long as the caller asked (the web asks 300 s), whatever happens meanwhile (accepted).
--
-- How. Four functions are changed in place from pg_get_functiondef, by anchor: media.bucket_allows, media.allowed,
-- private.storage_quota_ok and public.media_expired. A patch already there is skipped and a changed text raises.
--
-- Locks. A short one on media.objects for its CHECK. The purge deletes records only.
-- PRE. The rule is applied to pre_private with pre_admin.remap. The rest is global, like the whole of schema media.
-- Clients already open and today's Worker keep working: no path of theirs is in this bucket.
-- Recovery. Restore the four functions (media.bucket_allows and media.allowed from
-- 20270111120000_chronicles_album.sql, private.storage_quota_ok from the same, public.media_expired from
-- 20270209120000_mcp_pictures.sql) and drop the two new ones. The bucket may stay in the CHECK and in the Worker.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** Who reads, writes and deletes a file of what is shown in this environment (called by media.allowed). */
create or replace function private.shown_file_access(target_campaign uuid, object_name text, action text)
  returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); dm boolean; stored bigint;
begin
  if viewer is null or mcp.oauth_client() is not null then return false; end if;
  dm := private.is_campaign_dm(target_campaign);
  if action = 'read' then
    return exists (select 1 from private.table_shows s
      where s.campaign_id = target_campaign and (s.full_path = object_name or s.thumb_path = object_name)
        and (dm or private.show_reaches(s, viewer)
          -- What their table screen draws, also while they have something of their own.
          or (s.for_all and private.show_live(s, now()) and private.show_can_see(target_campaign, viewer))
          or (s.keep and private.can_use_chronicles(target_campaign) and exists (
            select 1 from private.table_show_people p where p.show_id = s.id and p.user_id = viewer))));
  end if;
  if action not in ('write', 'delete') or not dm or exists (select 1 from private.table_shows s
      where s.full_path = object_name or s.thumb_path = object_name) then return false; end if;
  if action = 'delete' then return true; end if;
  select coalesce(sum(case when m.metadata ->> 'size' ~ '^[0-9]{1,15}$'
      then (m.metadata ->> 'size')::bigint else 0 end), 0) into stored from media.objects m
    where m.bucket_id = 'shown-pictures'
      and m.name like private.chronicle_env() || '/' || target_campaign::text || '/%';
  return stored < private.quota_limit('shown_mb_per_campaign')::bigint * 1048576;
end;
$fn$;
revoke all on function private.shown_file_access(uuid, text, text) from public, anon, authenticated;
$ddl$;
begin
  if to_regclass('private.table_shows') is null then
    raise exception 'Apply 20270303120000_table_shows.sql first'; end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null or to_regclass('pre_private.table_shows') is null then
      raise exception 'Incomplete PRE prerequisites for the files of what the DM shows'; end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- GLOBAL (outside the PRE copy, like the rest of schema media).
alter table media.objects drop constraint if exists objects_bucket_id_check;
alter table media.objects add constraint objects_bucket_id_check check (bucket_id in
  ('character-portraits', 'item-images', 'creature-images', 'shop-images', 'tabletop-media',
   'pack-images', 'chronicle-pictures', 'shown-pictures'));

/** The rule of shown-pictures, asked of the environment the path names. */
create or replace function media.shown_file_allowed(object_name text, action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare campaign text; helper text; answer boolean;
begin
  -- Canonical ids only: another spelling of the same uuid would escape the quota counts.
  campaign := (regexp_match(object_name,
    '^(?:public|pre)/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(?:full|thumb)[.](?:webp|jpg|png)$'))[1];
  if campaign is null then return false; end if;
  helper := case split_part(object_name, '/', 1) when 'pre' then 'pre_private' else 'private' end;
  if to_regprocedure(helper || '.shown_file_access(uuid,text,text)') is null then return false; end if;
  execute format('select %I.shown_file_access($1::uuid, $2, $3)', helper)
    into answer using campaign, object_name, action;
  return coalesce(answer, false);
end;
$$;
revoke all on function media.shown_file_allowed(text, text) from public, anon, authenticated;

do $patches$
declare patch record; fn regprocedure; def text;
begin
  for patch in select * from (values
    ('media.bucket_allows(text,bigint,text)', '''shown-pictures''', 'else false end',
      'when target_bucket = ''shown-pictures''' || chr(10)
      || '      then object_size <= 4194304 and object_type in (''image/webp'', ''image/png'', ''image/jpeg'')'
      || chr(10) || '    else false end'),
    ('media.allowed(text,text,text)', '''shown-pictures''', 'else false end, false);',
      'when ''shown-pictures'' then media.shown_file_allowed(object_name, action)' || chr(10)
      || '      and (action <> ''write'' or private.storage_quota_ok(target_bucket, object_name))'
      || chr(10) || '    else false end, false);'),
    ('private.storage_quota_ok(text,text)', 'bucket not in (''chronicle-pictures''',
      'if bucket <> ''chronicle-pictures'' then',
      'if bucket not in (''chronicle-pictures'', ''shown-pictures'') then'),
    ('private.storage_quota_ok(text,text)', '''''shown-pictures''''', ', ''''chronicle-pictures'''')'';',
      ', ''''chronicle-pictures'''', ''''shown-pictures'''')'';'),
    ('public.media_expired(integer)', '''''shown-pictures''''',
      'return coalesce((select jsonb_agg(jsonb_build_object(''bucket'', ''chronicle-pictures'', ''name'', n))',
      $loop$-- RYT-266: shown pictures that no show names a day after they were copied, per environment.
  foreach env in array array['public', 'pre'] loop
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    if to_regclass(format('%I.table_shows', helper)) is null then continue; end if;
    execute format('with unused as (
        select m.name from media.objects m where m.bucket_id = ''shown-pictures'' and m.name like $1
          and m.created_at < now() - interval ''1 day''
          and not exists (select 1 from %1$I.table_shows s where s.full_path = m.name or s.thumb_path = m.name)
        order by m.created_at limit $2),
      gone as (
        delete from media.objects m using unused u where m.bucket_id = ''shown-pictures'' and m.name = u.name
        returning m.bucket_id, m.name)
      select coalesce(jsonb_agg(jsonb_build_object(''bucket'', g.bucket_id, ''name'', g.name)),
          ''[]''::jsonb) from gone g', helper)
      into found using env || '/%', greatest(budget - cardinality(names) - jsonb_array_length(staged), 0);
    staged := staged || coalesce(found, '[]'::jsonb);
  end loop;
  return coalesce((select jsonb_agg(jsonb_build_object('bucket', 'chronicle-pictures', 'name', n))$loop$)
    ) x(signature, done, anchor, replacement) loop
    fn := to_regprocedure(patch.signature);
    if fn is null then raise exception '% missing', patch.signature; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, patch.done) > 0 then continue; end if;
    if (length(def) - length(replace(def, patch.anchor, ''))) / length(patch.anchor) <> 1 then
      raise exception '% changed: one anchor expected', patch.signature; end if;
    execute replace(def, patch.anchor, patch.replacement);
  end loop;
end;
$patches$;
