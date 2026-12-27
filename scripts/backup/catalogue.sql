-- What a copy must hold, said by the database that is asked: run on production when the copy is taken and
-- on the restored one, the two answers must be the same. Names and numbers only, never a value of a row.
\pset tuples_only on
\pset format unaligned
\pset fieldsep '\t'
\o :dir/counts.tsv
select format('select %L, count(*) from %I.%I;', n.nspname || '.' || c.relname, n.nspname, c.relname)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind = 'r'
   and (n.nspname in ('public', 'private', 'media', 'mcp', 'supabase_migrations')
     or n.nspname || '.' || c.relname in ('auth.users', 'auth.identities', 'auth.mfa_factors',
       'auth.oauth_clients', 'auth.oauth_consents', 'storage.buckets'))
 order by n.nspname, c.relname \gexec
\o :dir/shape.tsv
with app as (select oid, nspname from pg_namespace
  where nspname in ('public', 'private', 'media', 'mcp', 'supabase_migrations'))
select nspname, 'functions', (select count(*) from pg_proc p where p.pronamespace = app.oid) from app
union all select nspname, 'function bodies',
  (select count(distinct md5(p.prosrc || p.prosecdef::text || coalesce(p.proconfig::text, '')))
     from pg_proc p where p.pronamespace = app.oid) from app
union all select nspname, 'tables with row security',
  (select count(*) from pg_class c where c.relnamespace = app.oid and c.relkind = 'r' and c.relrowsecurity) from app
union all select nspname, 'policies', (select count(*) from pg_policies y where y.schemaname = nspname) from app
union all select nspname, 'triggers',
  (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where c.relnamespace = app.oid and not t.tgisinternal) from app
union all select nspname, 'constraints',
  (select count(*) from pg_constraint k where k.connamespace = app.oid and k.contype <> 'n') from app
union all select nspname, 'indexes',
  (select count(*) from pg_class c where c.relnamespace = app.oid and c.relkind = 'i') from app
-- Who may do what: a restored function that anybody can call would be worse than none.
union all select nspname, 'grants on tables for app roles',
  (select count(*) from pg_class c, aclexplode(c.relacl) a where c.relnamespace = app.oid
    and a.grantee::regrole::text in ('anon', 'authenticated', 'service_role')) from app
union all select nspname, 'grants on functions for app roles',
  (select count(*) from pg_proc p, aclexplode(p.proacl) a where p.pronamespace = app.oid
    and a.grantee::regrole::text in ('anon', 'authenticated', 'service_role')) from app
union all select nspname, 'functions open to everybody',
  (select count(*) from pg_proc p where p.pronamespace = app.oid
    and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))) from app
union all select 'storage', 'policies', (select count(*) from pg_policies y where y.schemaname = 'storage')
union all select 'realtime', 'published tables',
  (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public')
union all select 'api', 'settings',
  (select count(*) from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) v
    where r.rolname = 'authenticator' and v like 'pgrst.%')
order by 1, 2;
\o
