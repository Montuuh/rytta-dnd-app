\set body `cat "$FILE"`
insert into supabase_migrations.schema_migrations (version, name, statements)
values (:'version', :'name', array[:'body']);
