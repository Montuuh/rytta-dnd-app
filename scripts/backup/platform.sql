-- What lives outside the application's own schemas and a dump of them does not hold. It writes SQL files.
\pset tuples_only on
\pset format unaligned
\o :dir/roles.sql
select format('do $r$ begin create role %I nologin%s; exception when duplicate_object then null; end $r$;',
         rolname, case when rolbypassrls then ' bypassrls' else '' end)
  from pg_roles where rolname !~ '^pg_' and rolname <> 'postgres' order by rolname;
\o :dir/platform.sql
select format('create policy %I on %I.%I as %s for %s to %s%s%s;', policyname, schemaname, tablename,
         permissive, cmd,
         (select string_agg(case when r = 'public' then 'public' else quote_ident(r) end, ', ') from unnest(roles) r),
         coalesce(' using (' || qual || ')', ''), coalesce(' with check (' || with_check || ')', ''))
  from pg_policies where schemaname = 'storage' order by policyname;
select format('alter publication supabase_realtime add table %I.%I;', schemaname, tablename)
  from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by tablename;
-- The check before every request of the API (mcp.check_request) is one of these.
select format('alter role authenticator set %s to %L;', split_part(v, '=', 1),
         case when v like 'pgrst.db_schemas=%' then 'public,graphql_public' else substr(v, strpos(v, '=') + 1) end)
  from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) v
 where r.rolname = 'authenticator' and v like 'pgrst.%' order by v;
\o :dir/cron.sql
select format('select cron.schedule(%L, %L, %L);', jobname, schedule, command) from cron.job order by jobname;
\o :dir/objects.tsv
\pset fieldsep '\t'
select bucket_id, name, metadata ->> 'size' from media.objects
 where name like 'public/%' and stored_at is not null order by 1, 2;
\o
