-- RYT-301: the first answer after a pause is as quick as the others (ADR 090).
--
-- Why. The API server lets go of its connections with the database after 30 seconds without use, and each new one
-- costs its start and the first reading of every function it calls. Measured in production on 1 January 2027: the
-- list of campaigns takes 228 ms, and 718 ms after a pause of 40 seconds. At the table that is every time somebody
-- wakes their phone. With six connections open beforehand it took 274 ms.
--
-- What.
--   - public.awake(): answers true. It reads nothing and exists to open a connection. The page calls it as it starts to
--     load, before the application is there (src/shared/lib/boot-shape.ts).
--   - private.awake_settings (one row): the project's own public address, its publishable key and how many connections
--     to keep. Without a key nothing is called: so it is in a new project and in the tests.
--   - private.keep_awake(): while somebody has Rytta open (a row of realtime.subscription) or something changed in a
--     campaign in the last 15 minutes, calls awake() that many times through pg_net. The server gives its connections
--     in turns, so that many calls touch that many. With nobody in, it calls nothing.
--   - The job 'rytta-keep-awake', every 25 seconds. Each run leaves a row in cron.job_run_details, some 440 MB a year, so
--     private.prune_stale_rows now deletes those of more than two days, as it did with the notices' job, and also those
--     of the failures' mail, which had been left out.
--
-- Actor matrix.
--   awake(): anybody, also anon. It gives nothing, and costs about what a reading that is refused does.
--   awake_settings and keep_awake(): the owner only. No grant to anon, authenticated or service_role, and RLS on.
--   The publishable key is the one the web already carries. It is not in this file because each project has its own.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists, and stays off: both environments
-- share the API server, so the one job calls production's. The settings join pre_admin.etl_schema_only.
-- Data: none. After applying: update private.awake_settings set api_key = '<publishable key>'; In any other project,
-- also one restored from a copy, set api_url to its own address in the same statement: the default is production's.
-- To stop it: update private.awake_settings set api_key = null;
-- Recovery: select cron.unschedule('rytta-keep-awake'); drop private.keep_awake, private.awake_settings and its row of
-- etl_schema_only, in both environments. public.awake stays while a released page calls it: without it each opening gets six 404.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** Opens a connection with the database, and nothing else. */
create or replace function public.awake() returns boolean
language sql stable set search_path = '' as $fn$ select true $fn$;
revoke all on function public.awake() from public;
grant execute on function public.awake() to anon, authenticated;
comment on function public.awake() is 'RYT-301: answers true. Called to open a connection before it is needed.';

create table if not exists private.awake_settings (
  id boolean primary key default true check (id),
  api_url text not null default 'https://ekscdsmniukuxqjixapu.supabase.co'
    check (api_url ~ '^https://[a-z0-9.-]+$'),
  api_key text check (api_key ~ '^sb_publishable_[A-Za-z0-9_-]+$'),
  connections integer not null default 6 check (connections between 1 and 10)
);
alter table private.awake_settings enable row level security;
revoke all on private.awake_settings from public, anon, authenticated;
insert into private.awake_settings (id) values (true) on conflict (id) do nothing;
comment on table private.awake_settings is
  'RYT-301: how the server is kept awake while somebody has Rytta open (one row). Without api_key, off. Owner only.';

/** Calls awake() as many times as connections to keep, if somebody is in. Returns how many calls. */
create or replace function private.keep_awake() returns integer
language plpgsql security definer set search_path = '' as $fn$
declare settings private.awake_settings; somebody boolean := false;
begin
  select * into settings from private.awake_settings s where s.id;
  if settings.api_key is null or to_regprocedure('net.http_get(text,jsonb,jsonb,integer)') is null then return 0; end if;
  if to_regclass('realtime.subscription') is not null then
    execute 'select exists (select 1 from realtime.subscription)' into somebody;
  end if;
  if not somebody and not exists (select 1 from public.campaign_changes c
      where c.created_at > now() - interval '15 minutes') then return 0; end if;
  perform net.http_get(url := settings.api_url || '/rest/v1/rpc/awake',
      headers := jsonb_build_object('apikey', settings.api_key), timeout_milliseconds := 5000)
    from generate_series(1, settings.connections);
  return settings.connections;
end;
$fn$;
revoke all on function private.keep_awake() from public, anon, authenticated;
$ddl$;
begin
  if to_regclass('public.campaign_changes') is null then
    raise exception 'Apply 20270311130000_campaign_changes.sql first'; end if;
  execute ddl;
  if to_regclass('pre.campaigns') is not null then execute pre_admin.remap(ddl); end if;
end;
$migration$;

do $etl$
begin
  if to_regclass('pre_admin.etl_schema_only') is null then return; end if;
  insert into pre_admin.etl_schema_only (source_schema, source_table, reason) values
    ('private', 'awake_settings', 'RYT-301: one server and one job for both environments')
    on conflict (source_schema, source_table) do nothing;
end;
$etl$;

do $patch$
declare helper text; fn regprocedure; def text;
  anchor constant text := 'j.jobname = ''''rytta-push-tick''''';
begin
  foreach helper in array array['private', 'pre_private'] loop
    fn := to_regprocedure(helper || '.prune_stale_rows()');
    if fn is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, 'rytta-keep-awake') > 0 then continue; end if;
    if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
      raise exception '%.prune_stale_rows changed: one anchor expected', helper; end if;
    execute replace(def, anchor,
      'j.jobname in (''''rytta-push-tick'''', ''''rytta-keep-awake'''', ''''rytta-failure-mail'''')');
  end loop;
end;
$patch$;

-- Less than the 30 seconds after which a connection is let go. Running it again replaces it.
do $schedule$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  create extension if not exists pg_cron;
  perform cron.schedule('rytta-keep-awake', '25 seconds', $job$do $run$
declare failed text;
begin
  perform private.keep_awake();
exception when others then
  get stacked diagnostics failed = returned_sqlstate;
  raise warning 'keeping the server awake failed: %', failed;
end
$run$$job$);
end
$schedule$;

notify pgrst, 'reload schema';
