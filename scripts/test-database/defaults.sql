-- Production was created without giving new objects to the roles of the API; a new project gives them all.
-- With production's defaults, a grant that a migration forgets is missed here too, before production.
alter default privileges for role postgres in schema public
  revoke select, insert, update, delete on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, service_role;
