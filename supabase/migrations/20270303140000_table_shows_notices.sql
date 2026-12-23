-- RYT-266, part 3 of 4: the notice of what the DM shows, for a phone that is locked (owner's decision M8, 23
-- December 2026; ADR 081). Tables are in 20270303120000_table_shows.sql; devices, queue and sending in
-- 20270227120000_notices.sql and 20270227130000_notices_observers.sql.
--
-- What.
--   - One kind of notice more, 'shown', with a switch of its own: push_devices.show_on, called show.
--     It starts off, also for the devices there are. Without the change to push_wants the kind would follow the
--     switch of the next session.
--   - private.push_from_show, on private.table_show_people: one notice for each show and device, now, for an hour.
--     Not for who acts, so somebody who came later and opens it rings nothing; nor for a row that is born over.
--   - private.push_shown: what the notice says just before it leaves: who shows it, by username or null, and that is
--     all. Never what it is, nor that it is for one. Null when it is no longer in front of them (stopped,
--     replaced, removed, absent, out of the campaign), and seen when they have opened it.
--   - A silence drops it, like a turn or a gift; being in Rytta when it comes counts as seen.
--
-- Actor matrix. Unchanged: the devices are the caller's own, an OAuth token has none, and only the sender with the
--   wake token reads the queue. Somebody who was not chosen has no row, wakes nobody and leaves no line in the log.
--   The new functions have no grants.
--
-- Failure. The observer never breaks, delays or rolls back a show: it gives up after a quarter of a second and its
--   errors are a warning. A statement timeout is not caught, as in the other observers.
--
-- How. push_wants, push_device_view and push_check_changes are replaced, from 20270227120000_notices.sql. push_queue,
-- push_check, push_facts, register_push_device and set_push_device are changed in place from pg_get_functiondef, on top
-- of 20270302140000_stash_news_and_economy.sql: a patch already there is skipped and a changed text raises.
--
-- Accepted. A notice that is already on a locked phone stays there when the DM stops showing: the server cannot take it
-- back without sending another, which rings. The web closes it when it comes to the front.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap, and the patches run in both.
-- Clients already open keep working: they do not send the switch and drop a key they do not know. The function push
-- has to know the kind before the web asks for the switch; until then no device has it on and no row is written.
-- Recovery, in both environments. Drop the trigger push_from_show with its function; delete the rows of kind
-- 'shown' from private.push_outbox; restore the eight functions; drop private.push_shown. The column and the
-- kind of the CHECK may stay.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table private.push_devices add column if not exists show_on boolean not null default false;
do $kinds$
declare con record;
begin
  for con in select c.conname from pg_constraint c
      where c.conrelid = 'private.push_outbox'::regclass and c.contype = 'c'
        and pg_get_constraintdef(c.oid) like '%dropped_out%' loop
    execute format('alter table private.push_outbox drop constraint %I', con.conname);
  end loop;
end;
$kinds$;
alter table private.push_outbox add constraint push_outbox_kind_check check (kind in ('turn', 'gift', 'join',
  'next', 'remind_going', 'remind_unanswered', 'all_answered', 'dropped_out', 'shown'));

/** The switch of a kind. Dates, reminders and answers share one. */
create or replace function private.push_wants(d private.push_devices, push_kind text) returns boolean
language sql immutable set search_path = '' as $fn$
  select case push_kind when 'turn' then d.turn_on when 'gift' then d.gift_on when 'join' then d.join_on
    when 'shown' then d.show_on else d.next_on end;
$fn$;

/** What a person sees of their device. */
create or replace function private.push_device_view(d private.push_devices) returns jsonb
language sql stable set search_path = '' as $fn$
  select jsonb_build_object('id', d.id,
    'switches', jsonb_build_object('turn', d.turn_on, 'gift', d.gift_on, 'next', d.next_on, 'join', d.join_on,
      'show', d.show_on),
    'muted_until', case when d.muted_until > now() then d.muted_until end);
$fn$;

/** Refuses anything but the five switches, and what else is allowed, with values of the right type. */
create or replace function private.push_check_changes(changes jsonb, others text[]) returns void
language plpgsql immutable set search_path = '' as $fn$
declare k text; v jsonb;
begin
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(changes) loop
    if not ((k in ('turn', 'gift', 'next', 'join', 'show') and jsonb_typeof(v) = 'boolean')
        or (k = any(others) and jsonb_typeof(v) = 'string'
          and (k <> 'language' or v #>> '{}' in ('es', 'en')))) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
  end loop;
end;
$fn$;

/** What a notice says of a show to somebody now: the facts to print, {"seen": true}, or null. */
create or replace function private.push_shown(target_show uuid, viewer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare s private.table_shows;
begin
  select * into s from private.table_shows x where x.id = target_show;
  if s.id is null or not private.show_reaches(s, viewer) then return null; end if;
  if exists (select 1 from private.table_show_people p
      where p.show_id = s.id and p.user_id = viewer and p.opened_at is not null) then
    return '{"seen": true}'::jsonb; end if;
  return jsonb_build_object('kind', 'shown', 'by', private.show_by(s));
end;
$fn$;

create or replace function private.push_from_show() returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '250ms' as $fn$
declare failed text;
begin
  begin
    if auth.uid() is not null and new.user_id <> auth.uid()
        and exists (select 1 from private.push_devices d where d.user_id = new.user_id and d.show_on) then
      perform private.push_queue(new.user_id, new.campaign_id, 'shown', 'show:' || new.show_id, new.show_id,
        '{}'::jsonb, now(), now() + interval '1 hour');
    end if;
  exception when others then
    get stacked diagnostics failed = returned_sqlstate;
    raise warning 'notice observer % skipped: %', tg_name, failed;
  end;
  return null;
end;
$fn$;
drop trigger if exists push_from_show on private.table_show_people;
create trigger push_from_show after insert on private.table_show_people
  for each row when (new.over_at is null) execute function private.push_from_show();

revoke all on function private.push_wants(private.push_devices, text),
  private.push_device_view(private.push_devices), private.push_check_changes(jsonb, text[]),
  private.push_shown(uuid, uuid), private.push_from_show() from public, anon, authenticated;
$ddl$;
begin
  if to_regclass('private.table_show_people') is null then
    raise exception 'Apply 20270303120000_table_shows.sql first'; end if;
  if to_regclass('private.push_outbox') is null then
    raise exception 'Apply 20270227120000_notices.sql first'; end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_private.table_show_people') is null
        or to_regclass('pre_private.push_outbox') is null
        or to_regprocedure('pre_private.show_reaches(pre_private.table_shows,uuid)') is null
        or to_regprocedure('pre_private.push_queue(uuid,uuid,text,text,uuid,jsonb,timestamptz,timestamptz)') is null then
      raise exception 'Incomplete PRE prerequisites for the notice of what the DM shows';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

do $patches$
declare env text; helper text; patch record; fn regprocedure; def text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    for patch in select * from (values
      (helper || '.push_queue(uuid,uuid,text,text,uuid,jsonb,timestamptz,timestamptz)', '''shown''',
        'fleeting boolean := push_kind in (''turn'', ''gift'');',
        'fleeting boolean := push_kind in (''turn'', ''gift'', ''shown'');'),
      (helper || '.push_check(uuid)', '(''turn'', ''gift'', ''shown'')',
        'if o.kind in (''turn'', ''gift'') then', 'if o.kind in (''turn'', ''gift'', ''shown'') then'),
      (helper || '.push_check(uuid)', '(''turn'', ''gift'', ''join'', ''shown'')',
        'o.kind in (''turn'', ''gift'', ''join'') and', 'o.kind in (''turn'', ''gift'', ''join'', ''shown'') and'),
      (helper || '.push_facts(' || helper || '.push_outbox,uuid)', '.push_shown(',
        'elsif o.kind = ''gift'' then',
        'elsif o.kind = ''shown'' then' || chr(10) || '    return ' || helper
          || '.push_shown(o.subject_id, viewer);' || chr(10) || '  elsif o.kind = ''gift'' then'),
      (env || '.register_push_device(jsonb,text,text,jsonb)', 'join_on, show_on)',
        'turn_on, gift_on, next_on, join_on)', 'turn_on, gift_on, next_on, join_on, show_on)'),
      (env || '.register_push_device(jsonb,text,text,jsonb)', 'coalesce((wanted ->> ''show'')::boolean, false))',
        'coalesce((wanted ->> ''join'')::boolean, false))',
        'coalesce((wanted ->> ''join'')::boolean, false),' || chr(10)
          || '        coalesce((wanted ->> ''show'')::boolean, false))'),
      (env || '.register_push_device(jsonb,text,text,jsonb)', 'show_on = coalesce((wanted',
        'join_on = coalesce((wanted ->> ''join'')::boolean, false)',
        'join_on = coalesce((wanted ->> ''join'')::boolean, false),' || chr(10)
          || '        show_on = coalesce((wanted ->> ''show'')::boolean, false)'),
      (env || '.set_push_device(uuid,jsonb)', 'show_on = coalesce((changes',
        'join_on = coalesce((changes ->> ''join'')::boolean, x.join_on),',
        'join_on = coalesce((changes ->> ''join'')::boolean, x.join_on),' || chr(10)
          || '      show_on = coalesce((changes ->> ''show'')::boolean, x.show_on),')
      ) x(signature, done, anchor, replacement) loop
      fn := to_regprocedure(patch.signature);
      if fn is null then raise exception '% missing', patch.signature; end if;
      def := pg_get_functiondef(fn);
      if strpos(def, patch.done) > 0 then continue; end if;
      if (length(def) - length(replace(def, patch.anchor, ''))) / length(patch.anchor) <> 1 then
        raise exception '% changed: one anchor expected', patch.signature; end if;
      execute replace(def, patch.anchor, patch.replacement);
    end loop;
  end loop;
end;
$patches$;

-- Hosted projects have service_role: it reaches the four functions of the sender and nothing else.
do $service$
declare priv text; item text;
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then return; end if;
  foreach priv in array array['private', 'pre_private'] loop
    for item in select p.oid::regprocedure::text from pg_proc p
        where p.pronamespace = to_regnamespace(priv) and p.proname in ('push_shown', 'push_from_show') loop
      execute format('revoke all on function %s from service_role', item);
    end loop;
  end loop;
end;
$service$;
