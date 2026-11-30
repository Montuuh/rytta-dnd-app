-- RYT-190: the AI ledger survives a PRE refresh.
--
-- What. A PRE refresh (pre_admin.refresh) installs column defaults before it recreates functions,
-- and recreates functions in name order. 20261231120000_ai_ledger.sql broke both orders:
--   - private.ai_access.granted_in defaulted to private.ai_environment(), so in PRE the default
--     named pre_private.ai_environment() before it existed. The default is now the text 'public.',
--     which the remap of the migration and of every refresh turns into 'pre.' exactly as it does
--     inside private.ai_environment(). Existing rows keep their values; new rows get the same text.
--   - private.ai_cap was a SQL function, whose body is checked at creation, and it calls
--     private.ai_environment(), which sorts after it. It is now plpgsql (checked when called), with
--     the same result.
--
-- Actor matrix. No grant or policy changes and the same results: anon, outsider, Player, DM of another
-- campaign and super admins keep exactly what 20261231120000_ai_ledger.sql gives them.
--
-- PRE. The same DDL is applied to pre_private with pre_admin.remap when PRE has the table.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table private.ai_access alter column granted_in set default 'public.';

/** A cap as the environment applies it: PRE never allows more than 10 USD. */
create or replace function private.ai_cap(cap numeric) returns numeric
language plpgsql immutable set search_path = '' as $fn$
begin
  return case when private.ai_environment() = 'pre.' then least(cap, 10) else cap end;
end;
$fn$;
revoke all on function private.ai_cap(numeric) from public, anon, authenticated;
$ddl$;
begin
  execute ddl;
  if to_regclass('pre_private.ai_access') is not null then
    execute pre_admin.remap(ddl);
  end if;
end;
$migration$;
