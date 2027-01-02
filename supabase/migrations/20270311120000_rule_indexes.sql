-- RYT-288: the indexes of the spells, classes and rules packs of a campaign in one answer.
--
-- Why. The glossary of a campaign needs the index of every pack it has before it can name or link anything.
-- get_campaign_rule_pack gives one pack and category at a time: a campaign with six packs asked fifteen
-- questions on every opening, beside the ones of the screen itself.
--
-- What. public.get_campaign_rule_indexes(target_campaign) returns one row for each pack and category that
-- get_campaign_rule_packs lists: {pack, category, version, rows}, where version and rows are what
-- get_campaign_rule_pack answers for 'index' at the campaign's pinned version. The texts of the entries stay
-- in get_campaign_rule_pack, asked for when one is read. It stops at the first pack that takes the answer over
-- 8 MB (Too large), and the application asks for them one by one.
--
-- Actor matrix. As get_campaign_rule_pack:
--   anon: no execution.
--   outsider, inactive member, member or DM of another campaign: Forbidden.
--   active member of the campaign (Player or DM, also admin access): the packs of that campaign that are
--   still offered to it, hidden entries included and marked by get_campaign_rule_packs.
-- Reads only. No table gains a grant and no private helper is opened.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
-- Data: none. Recovery: drop function public.get_campaign_rule_indexes(uuid) and pre.get_campaign_rule_indexes(uuid);
-- without it the application asks one by one.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create or replace function public.get_campaign_rule_indexes(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare result jsonb := '[]'::jsonb; index_part jsonb; total bigint := 0; c record;
begin
  perform private.campaign_rule_require_member(target_campaign);
  for c in select cc.pack_id, cc.category, cc.version from public.campaign_content cc
      where cc.campaign_id = target_campaign and cc.category in ('spells', 'classes', 'rules')
        and private.content_offered(cc.pack_id, target_campaign)
      order by cc.pack_id, cc.category loop
    index_part := private.rule_pack_part(c.pack_id, c.category, c.version, 'index');
    total := total + octet_length(index_part::text);
    if total > 8388608 then raise exception 'Too large' using errcode = '22023'; end if;
    result := result || jsonb_build_array(
      jsonb_build_object('pack', c.pack_id, 'category', c.category) || index_part);
  end loop;
  return result;
end;
$fn$;

revoke all on function public.get_campaign_rule_indexes(uuid) from public, anon;
grant execute on function public.get_campaign_rule_indexes(uuid) to authenticated;
$ddl$;
begin
  if to_regprocedure('pre_private.rule_pack_part(uuid,text,integer,text)') is not null then
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
