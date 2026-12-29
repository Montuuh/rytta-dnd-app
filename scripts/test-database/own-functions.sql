-- A new database is born with the address of production's server functions (RYT-264). It wakes its own.
select set_config('rytta.functions', 'https://' || :'project' || '.supabase.co/functions/v1/', true);
do $own$
begin
  if to_regclass('private.push_settings') is null then return; end if;
  update private.push_settings set functions_url = current_setting('rytta.functions')
   where functions_url <> current_setting('rytta.functions');
end;
$own$;
