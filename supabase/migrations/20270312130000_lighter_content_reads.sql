-- RYT-302: reading what the packs hold costs the server less.
--
-- Why. Two readings unpack every entry of the packs, some of them several times. Measured in production on
-- 2 January 2027, with 3,380 entries and the campaign with the most packs:
--   - How many entries of each pack are not published yet, for its editors: 70 to 97 ms of processor, and 730 when the
--     server is slow. Each entry's draft was compared with what is published, to count almost always none.
--   - The index of the rules of a campaign, asked for by everybody who opens it: 112 to 125 ms. Each entry was unpacked up to
--     seven times, in two rounds over the pack. The texts of a pack, when one is read, did the same.
--
-- What. The answers do not change.
--   - content_entries_pending: an index of the entries whose draft is not what is published, empty when all is. It is kept as
--     entries are written. get_content_library and list_content_changes ask with its same condition, which says what
--     private.content_entry_state(e) <> 'published' says: if one changes, so does the other (tests/database/lighter-content.test.ts).
--   - private.rule_pack_part: one round, and each entry unpacked once. An answer of more than 8 MB is still refused, and
--     before it is built when its entries alone take that. Their text is measured only when they are that big unpacked, as
--     writing it is a good part of the work.
--
-- Actor matrix. Nothing changes:
--   get_content_library: any signed-in account; what is pending, only content editors.
--   list_content_changes: content editors.
--   private.rule_pack_part: nobody but the functions that call it, each of which checks who asks.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
-- Data: none. Recovery, in both environments: run `create or replace function` with the bodies of get_content_library and
-- list_content_changes in 20261116120000_content_library.sql and of rule_pack_part in 20261220120000_pack_rules.sql, and drop
-- the index content_entries_pending. In PRE its name is content_entries_pack_id_kind_key_idx once PRE has been copied again.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create index if not exists content_entries_pending on public.content_entries (pack_id, kind, key)
  where deleted or data is distinct from published_data
    or name_en is distinct from published_name_en or name_es is distinct from published_name_es;

create or replace function public.get_content_library() returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare editor boolean;
begin
  if auth.uid() is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  editor := private.is_content_editor();
  return jsonb_build_object('editor', editor, 'packs', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', p.id, 'slug', p.slug, 'title_en', p.title_en, 'title_es', p.title_es,
        'description_en', p.description_en, 'description_es', p.description_es, 'edition', p.edition,
        'license', p.license, 'attribution', p.attribution, 'visibility', p.visibility,
        'mine', p.owner_id = auth.uid(), 'version', p.version, 'published_at', p.published_at,
        'kinds', (select coalesce(jsonb_object_agg(k.kind, k.n), '{}'::jsonb) from (
            select e.kind, count(*) n from public.content_entries e
            where e.pack_id = p.id and e.published_data is not null group by e.kind) k),
        'drafts', case when editor then (select coalesce(jsonb_object_agg(k.kind, k.n), '{}'::jsonb) from (
            select e.kind, count(*) n from public.content_entries e
            where e.pack_id = p.id and not e.deleted group by e.kind) k) end,
        -- The condition of the index content_entries_pending.
        'pending', case when editor then (select count(*) from public.content_entries e
            where e.pack_id = p.id and (e.deleted or e.data is distinct from e.published_data
              or e.name_en is distinct from e.published_name_en
              or e.name_es is distinct from e.published_name_es)) end,
        'revision', case when editor then p.revision end))
      order by p.slug)
    from public.content_packs p
    where editor or (p.version > 0 and (p.visibility = 'public' or p.owner_id = auth.uid()))), '[]'::jsonb));
end;
$fn$;

create or replace function public.list_content_changes(target_pack uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  perform private.content_require_editor();
  if not exists (select 1 from public.content_packs where id = target_pack) then
    raise exception 'Pack unavailable' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(c.row order by c.kind, c.key) from (
      select e.kind, e.key, jsonb_strip_nulls(private.content_draft_row(e) - 'index') as row
      from public.content_entries e
      -- The condition of the index content_entries_pending.
      where e.pack_id = target_pack and (e.deleted or e.data is distinct from e.published_data
        or e.name_en is distinct from e.published_name_en or e.name_es is distinct from e.published_name_es)
      order by e.kind, e.key limit 1000) c), '[]'::jsonb);
end;
$fn$;

/** A pack's entries of one category, at a version, shaped as the glossary reads them. */
create or replace function private.rule_pack_part(target_pack uuid, target_category text, at_version integer,
  part text) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare prefix text := case when target_pack = private.content_srd_pack() then ''
    else private.content_pack_ref(target_pack) || '--' end;
  other text := case part when 'en' then 'es' else 'en' end; result jsonb;
begin
  if part is null or part not in ('index', 'en', 'es') or target_category is null
      or target_category not in ('spells', 'classes', 'rules') then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  -- `body` is what is asked for of each entry, unpacked here and only here.
  with entries as materialized (
    select a.kind, a.name_en, a.name_es, a.kind || '.' || prefix || a.key as id,
        case when part = 'index' then a.data -> 'index'
          else coalesce(a.data -> part, a.data -> other) end as body
      from private.content_at(target_pack, target_category, at_version) a
     where a.kind <> 'table')
  select case
      when (select coalesce(sum(pg_column_size(e.body)), 0) from entries e) > 8388608
        and (select coalesce(sum(octet_length(e.body::text)), 0) from entries e) > 8388608 then null
      when part = 'index' then jsonb_build_object('version', at_version, 'rows',
        coalesce((select jsonb_agg(
            (case when jsonb_typeof(e.body) = 'object' then e.body else '{}'::jsonb end)
              || jsonb_build_object('id', e.id, 'cat', e.kind,
                'en', coalesce(nullif(e.body ->> 'en', ''), nullif(e.name_en, ''), e.name_es),
                'es', coalesce(nullif(e.body ->> 'es', ''), nullif(e.name_es, ''), e.name_en))
            order by e.id) from entries e), '[]'::jsonb))
      else jsonb_build_object('version', at_version, 'bodies',
        coalesce((select jsonb_object_agg(e.id, e.body) from entries e where e.body is not null),
          '{}'::jsonb)) end
    into result;
  if result is null or octet_length(result::text) > 8388608 then
    raise exception 'Too large' using errcode = '22023'; end if;
  return result;
end;
$fn$;
$ddl$;
begin
  execute ddl;
  if to_regclass('pre.content_entries') is not null
      and to_regprocedure('pre_private.rule_pack_part(uuid,text,integer,text)') is not null then
    execute pre_admin.remap(ddl);
  end if;
end;
$migration$;
