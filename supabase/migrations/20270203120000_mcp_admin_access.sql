-- RYT-237 (ADR 067): a super admin inside a campaign through admin access (RYT-185) uses the DM's
-- "External AI" panel as the campaign DM does (owner, 2026-12-17: "rytta.dnd debe tener acceso
-- siempre").
--
-- What.
--   - private.mcp_require_dm, the check of the panel's three RPCs (mcp_campaign_settings,
--     mcp_set_campaign_access, mcp_cut_campaign_connection), accepts private.is_campaign_dm: the
--     campaign DM or an open admin access. Before, it required the DM's membership, so admin
--     access got Forbidden and the panel showed an error.
--   - The MCP gate is unchanged: an AI app acts only in campaigns where its member holds a seat
--     (private.mcp_role), so admin access never reaches a campaign through an AI app.
--
-- Actor matrix. anon: refused (no grant). Outsider, Player, DM of another campaign: Forbidden, as
-- before. The campaign DM: as before. A super admin with open admin access: reads and changes the
-- switches and cuts connections (updated_by records them); after exit or expiry: Forbidden. An AI
-- app token: refused by mcp_require_first_party (and by the PostgREST guard before it).
--
-- No table, no write, no deletion.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** First party only: the campaign DM, or a super admin inside it through admin access. */
create or replace function private.mcp_require_dm(target_campaign uuid)
returns void language plpgsql stable security definer set search_path = '' as $fn$
begin
  perform private.mcp_require_first_party();
  if target_campaign is null or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
end;
$fn$;
revoke all on function private.mcp_require_dm(uuid) from public, anon, authenticated;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.mcp_require_first_party()') is null
        or to_regprocedure('pre_private.mcp_require_dm(uuid)') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null then
      raise exception 'Incomplete PRE prerequisites for the MCP admin access';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
