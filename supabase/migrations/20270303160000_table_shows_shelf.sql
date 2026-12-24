-- RYT-266: "Mostrado" can be reached in a chronicle whose Álbum nobody has opened (owner's decision M6, 23 December
-- 2026; ADR 081). What is shown is in 20270303120000_table_shows.sql; the shelf in 20270222120000_chronicle_cover.sql.
--
-- What.
--   - private.shown_has(campaign, dm): whether list_shown would give the caller anything: for the DM, whatever was
--     shown; for a Player, something of their own that is kept, with the chronicle on.
--   - private.chronicle_shelf: the place 'album' is also there for whoever has something in it. The steps and
--     "existing" do not change.
--
-- It is the answer to the caller and nothing else: no row of private.chronicle_places and no signal. Those are of the
-- whole campaign, and whoever was not chosen would learn from them that something was shown.
--
-- Actor matrix. Unchanged: the shelf comes in get_chronicles and open_chronicle_place, for the DM and the Players with
--   the chronicle on. An OAuth token reads the shelf as before, without this. The new function has no grants.
--
-- How. chronicle_shelf is changed in place from pg_get_functiondef, by anchor: a patch already there is skipped and a
-- changed text raises. No lock: it only reads.
-- PRE. The function is applied to pre_private with pre_admin.remap, and the patch runs in both.
-- Clients already open keep working: they know the place, and draw the Álbum empty.
-- Recovery, in both environments. private.chronicle_shelf from 20270222120000_chronicle_cover.sql; then drop
-- private.shown_has(uuid, boolean).
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** Whether the caller has anything in "Mostrado": the same rule as list_shown. */
create or replace function private.shown_has(target_campaign uuid, dm boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid();
begin
  if viewer is null or mcp.oauth_client() is not null or not private.can_use_chronicles(target_campaign) then
    return false; end if;
  if dm then
    return exists (select 1 from private.table_shows s where s.campaign_id = target_campaign); end if;
  return exists (select 1 from private.table_show_people p join private.table_shows s on s.id = p.show_id
    where p.campaign_id = target_campaign and p.user_id = viewer and s.keep);
end;
$fn$;
revoke all on function private.shown_has(uuid, boolean) from public, anon, authenticated;
$ddl$;
begin
  if to_regclass('private.table_shows') is null then
    raise exception 'Apply 20270303120000_table_shows.sql first'; end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null or to_regclass('pre_private.table_shows') is null
        or to_regprocedure('pre_private.can_use_chronicles(uuid)') is null then
      raise exception 'Incomplete PRE prerequisites for the shelf of what the DM shows'; end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

do $patches$
declare helper text; fn regprocedure; def text; anchor text;
begin
  foreach helper in array array['private', 'pre_private'] loop
    if helper = 'pre_private' and to_regclass('pre.campaigns') is null then continue; end if;
    fn := to_regprocedure(helper || '.chronicle_shelf(uuid,boolean)');
    if fn is null then raise exception '%.chronicle_shelf missing', helper; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.shown_has(') > 0 then continue; end if;
    anchor := 'or ' || helper || '.chronicle_place_visible(target_campaign, x.place, dm)';
    if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
      raise exception '%.chronicle_shelf changed: one anchor expected', helper; end if;
    execute replace(def, anchor, anchor || chr(10) || '        -- RYT-266: the caller''s own, never written down.'
      || chr(10) || '        or (x.place = ''album'' and ' || helper || '.shown_has(target_campaign, dm))');
  end loop;
end;
$patches$;
