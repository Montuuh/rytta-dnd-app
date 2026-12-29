-- Every object of the application with a fingerprint of its definition and of who may use it. Two databases
-- with the same migrations give the same lines. Names and fingerprints only, never a row.
\pset tuples_only on
\pset format unaligned
\pset fieldsep '|'
set search_path = '';
with app as (select oid, nspname from pg_catalog.pg_namespace where nspname in ('public', 'private', 'media', 'mcp')),
roles(who) as (values ('anon'), ('authenticated'), ('service_role'), ('public')),
grants(kind, id, held) as (
  select 'table', c.oid, string_agg(r.who || ':' || a.privilege_type, ',' order by r.who, a.privilege_type)
    from pg_catalog.pg_class c join app on app.oid = c.relnamespace,
         aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a, roles r
   where c.relkind in ('r', 'v') and r.who = case when a.grantee = 0 then 'public' else a.grantee::regrole::text end
   group by c.oid
  union all
  select 'function', p.oid, string_agg(r.who, ',' order by r.who)
    from pg_catalog.pg_proc p join app on app.oid = p.pronamespace,
         aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a, roles r
   where r.who = case when a.grantee = 0 then 'public' else a.grantee::regrole::text end
   group by p.oid),
objects(kind, name, definition) as (
  select 'function', p.oid::regprocedure::text, pg_get_functiondef(p.oid) || coalesce(g.held, '')
    from pg_catalog.pg_proc p join app on app.oid = p.pronamespace
    left join grants g on g.kind = 'function' and g.id = p.oid
  union all
  select 'table', c.oid::regclass::text, c.relrowsecurity::text || c.relforcerowsecurity || coalesce(g.held, '')
    from pg_catalog.pg_class c join app on app.oid = c.relnamespace
    left join grants g on g.kind = 'table' and g.id = c.oid where c.relkind in ('r', 'v')
  union all
  select 'column', c.oid::regclass || '.' || a.attname, format_type(a.atttypid, a.atttypmod) || a.attnotnull
         || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || coalesce(a.attacl::text, '')
    from pg_catalog.pg_class c join app on app.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    left join pg_catalog.pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum where c.relkind = 'r'
  union all
  select 'constraint', k.conrelid::regclass || '.' || k.conname, pg_get_constraintdef(k.oid)
    from pg_catalog.pg_constraint k join app on app.oid = k.connamespace where k.contype <> 'n' and k.conrelid <> 0
  union all
  select 'index', i.indexrelid::regclass::text, pg_get_indexdef(i.indexrelid)
    from pg_catalog.pg_index i join pg_catalog.pg_class c on c.oid = i.indrelid join app on app.oid = c.relnamespace
  union all
  select 'trigger', t.tgrelid::regclass || '.' || t.tgname, pg_get_triggerdef(t.oid) || t.tgenabled::text
    from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid = t.tgrelid
    join app on app.oid = c.relnamespace where not t.tgisinternal
  union all
  select 'policy', schemaname || '.' || tablename || '.' || policyname,
         concat_ws('|', permissive, roles::text, cmd, qual, with_check)
    from pg_catalog.pg_policies where schemaname in ('public', 'private', 'media', 'mcp', 'storage')
  union all
  select 'live table', schemaname || '.' || tablename, ''
    from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
  union all
  select 'bucket', b.id, concat_ws('|', b.public::text, b.file_size_limit::text, b.allowed_mime_types::text)
    from storage.buckets b
  union all
  select 'job', j.jobname, concat_ws('|', j.schedule, j.command, j.active::text) from cron.job j
)
select kind, name, md5(definition) from objects order by kind collate "C", name collate "C", 3;
