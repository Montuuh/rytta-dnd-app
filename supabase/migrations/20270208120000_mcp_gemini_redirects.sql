-- RYT-237 (ADR 067): Gemini may connect to Rytta's MCP server.
--
-- Why. The Gemini web app adds a custom app by its MCP server URL and registers its OAuth client
-- through Dynamic Client Registration with six redirect URIs at once. Google's Connected Apps
-- Platform OAuth guide (developers.google.com/connected-apps/mcp/oauth, read 17 December 2026)
-- asks servers to allowlist:
--   https://oauth-redirect.googleusercontent.com/r/*  and  /a/*
--   https://oauth-redirect-sandbox.googleusercontent.com/r/*  and  /a/*
--   https://oauth-redirect-test.googleusercontent.com/r/*  and  /a/*
-- where * is a user-bound id such as user_bound_custom-mcp-52daa21ec0e98956d5f21956. A client is
-- allowed only when every redirect URI it registered is allowed (mcp_client_label), so all six
-- must match or Gemini's client is refused.
--
-- What. One anchored pattern in private.mcp_allowed_redirects, labelled Gemini: https only, the
-- three exact hosts, no port, user info, query or fragment, and after /r/ or /a/ one segment that
-- starts with Gemini's `user_bound_custom-mcp-` and goes on with letters, digits, underscore and
-- hyphen (no dots, so no traversal). The same hosts redirect for other Google account-linking
-- integrations under ids their developers choose; the prefix keeps those out.
--
-- Residual risk, as for Claude and ChatGPT (docs/security.md, MCP section): a member who consents
-- to a client registered with these URIs sends the code through Google's redirector to the Gemini
-- session that started the flow.
--
-- Actor matrix. No functions change; the table has no client grants. The consent page and
-- mcp_save_connection read it as before.
--
-- PRE. The same DML is applied to pre_private with pre_admin.remap when PRE exists.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
insert into private.mcp_allowed_redirects(pattern, label) values
  ('^https://oauth-redirect(-sandbox|-test)?\.googleusercontent\.com/[ar]/user_bound_custom-mcp-[A-Za-z0-9_-]{1,160}$',
   'Gemini')
on conflict (pattern) do nothing;
$ddl$;
begin
  if to_regnamespace('pre') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.mcp_allowed_redirects') is null then
      raise exception 'Incomplete PRE prerequisites for the Gemini redirects';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
