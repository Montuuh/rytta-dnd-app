-- RYT-300: a campaign says which part of it changed, so that an open sheet stops reading everything again every
-- twenty seconds (ADR 088).
--
-- Why. The sheet, the satchel, the party and the storeroom have no signal. Each open one asked for all it shows
-- every 10 or 20 seconds: some 30 requests a minute from a phone nobody touches, the whole list of the campaign's
-- things in each round, and up to 20 seconds to see what the DM has just given.
--
-- What.
--   - public.campaign_changes: append-only (campaign, part, time). One row for each part and transaction, never
--     which row changed, who did it or what it holds. The parts are 'people', 'sheets', 'vitals', 'purses',
--     'things', 'items', 'proposals' and 'fights'.
--   - private.campaign_changed(part): the trigger that writes it, on the tables each part is read from. A
--     transaction-local setting remembers what was said: a loot of thirty things is one row. An update that changes
--     nothing says nothing. A fight speaks only when it can lock a sheet: while it runs, and of the characters in it.
--     A draft, and a creature that comes or goes, hidden or not, say nothing.
--   - public.get_campaign_stamps(target_campaign): for each part, a stamp that is another one after any change, and
--     the seconds since the last. The client reads again only the parts whose stamp moved.
--   - private.prune_stale_rows drops the rows of more than a day. The stamps move then, and each open client reads
--     once more.
--
-- The stamp counts the rows besides taking the last time: two transactions may commit in another order than they
-- began, and the time alone would hide the first.
--
-- No foreign key to campaigns, on purpose. It would take a key-share lock on the campaign's row in every change of
-- a sheet, and the operations that hold that row for update would meet them in the opposite order. The rows of a
-- deleted campaign name nobody and go with the nightly run, within two days. No sequence either: the PRE copy does not
-- take them.
--
-- Actor matrix.
--   anon: nothing. An OAuth token (MCP): no rows (restrictive mcp_first_party), and get_campaign_stamps Forbidden.
--   outsider, inactive member, member or DM of another campaign: no rows; Forbidden.
--   active member, Player or DM, also admin access: the rows of the last minute and the stamps of that campaign. A
--   Player learns that one of these parts changed and when, also from what they cannot read: an unassigned
--   character, a thing of the storeroom, the health of somebody who does not share it. Never which, who or what.
--   Nobody writes: no grant of insert, update or delete, and the trigger function is not executable.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
-- Data: none. Creating the triggers stops the writes on eleven tables for a moment, in each environment.
-- Recovery, in this order and in both environments: the statement added to private.prune_stale_rows, or the whole
-- nightly run fails; the triggers campaign_changed and campaign_changed_update; public.get_campaign_stamps,
-- private.campaign_changed and public.campaign_changes. Without them the application asks every 20 seconds, as before.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table if not exists public.campaign_changes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null,
  part text not null check (part in ('people', 'sheets', 'vitals', 'purses', 'things', 'items', 'proposals',
    'fights')),
  created_at timestamptz not null default now()
);
create index if not exists campaign_changes_part on public.campaign_changes (campaign_id, part, created_at);
create index if not exists campaign_changes_created on public.campaign_changes (created_at);
alter table public.campaign_changes enable row level security;
revoke all on public.campaign_changes from public, anon, authenticated;
grant select on public.campaign_changes to authenticated;
drop policy if exists campaign_changes_read on public.campaign_changes;
create policy campaign_changes_read on public.campaign_changes for select to authenticated
  using (campaign_id in (select private.my_campaign_ids()) and created_at > now() - interval '1 minute');
comment on table public.campaign_changes is
  'RYT-300 realtime signal: a part of this campaign changed. Neither what nor who. Written by triggers only; kept a day.';

/** Says once in each transaction that a part of a campaign changed. */
create or replace function private.campaign_changed() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare target uuid; key text; said text := coalesce(current_setting('rytta.campaign_changes', true), '');
begin
  -- What a Player cannot know: that a fight is being prepared, or that a creature is in one.
  if tg_table_name = 'encounters' then
    if not ((tg_op <> 'INSERT' and old.status in ('initiative', 'active'))
        or (tg_op <> 'DELETE' and new.status in ('initiative', 'active'))) then return null; end if;
  elsif tg_table_name = 'encounter_combatants' then
    if not exists (select 1 from public.encounters f where f.status in ('initiative', 'active')
        and ((tg_op <> 'INSERT' and old.character_id is not null and f.id = old.encounter_id)
          or (tg_op <> 'DELETE' and new.character_id is not null and f.id = new.encounter_id))) then
      return null; end if;
  end if;
  if tg_table_name = 'campaigns' then target := new.id;
  elsif tg_op = 'DELETE' then target := old.campaign_id;
  else target := new.campaign_id; end if;
  key := tg_table_schema || ':' || target::text || ':' || tg_argv[0] || ';';
  if key is null or strpos(said, key) > 0 then return null; end if;
  insert into public.campaign_changes (campaign_id, part) values (target, tg_argv[0]);
  perform set_config('rytta.campaign_changes', said || key, true);
  return null;
end;
$fn$;

/** What is known to have changed in a campaign, part by part. */
create or replace function public.get_campaign_stamps(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or target_campaign is null or mcp.oauth_client() is not null
      or not private.is_campaign_member(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_object_agg(x.part, jsonb_build_object('stamp', x.n || '@' || extract(epoch from x.last),
      'age', greatest(0, extract(epoch from now() - x.last))))
    from (select c.part, count(*) n, max(c.created_at) as last from public.campaign_changes c
      where c.campaign_id = target_campaign group by c.part) x), '{}'::jsonb);
end;
$fn$;

revoke all on function private.campaign_changed() from public, anon, authenticated;
revoke all on function public.get_campaign_stamps(uuid) from public, anon;
grant execute on function public.get_campaign_stamps(uuid) to authenticated;
$ddl$;
  watched record; env text;
begin
  execute ddl;
  if to_regclass('pre.campaigns') is not null then execute pre_admin.remap(ddl); end if;
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    for watched in select * from (values
        ('characters', 'people', ''),
        ('character_sheets', 'sheets', ''),
        ('character_vitals', 'vitals', ''),
        ('character_resources', 'purses', ''),
        ('inventory_items', 'things', ''),
        ('inventory_events', 'things', ''),
        ('item_definitions', 'items', ''),
        ('item_proposals', 'proposals', ''),
        ('encounter_combatants', 'fights', 'of encounter_id, character_id'),
        ('encounters', 'fights', 'of status'),
        -- The party's level: who may level up is shown with the sheets.
        ('campaigns', 'sheets', 'of party_level')
      ) x(relation, part, columns) loop
      if watched.relation <> 'campaigns' then
        execute format('create or replace trigger campaign_changed after insert or delete on %I.%I '
          'for each row execute function %I.campaign_changed(%L)', env, watched.relation,
          case env when 'pre' then 'pre_private' else 'private' end, watched.part);
      end if;
      execute format('create or replace trigger campaign_changed_update after update %s on %I.%I '
        'for each row when (old.* is distinct from new.*) execute function %I.campaign_changed(%L)',
        watched.columns, env, watched.relation,
        case env when 'pre' then 'pre_private' else 'private' end, watched.part);
    end loop;
  end loop;
end;
$migration$;

-- A day is enough: a client that was away longer reads everything when it comes back.
do $patches$
declare env text; helper text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    fn := to_regprocedure(helper || '.prune_stale_rows()');
    if fn is null then raise exception '%.prune_stale_rows missing', helper; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '.campaign_changes') > 0 then continue; end if;
    anchor := 'delete from ' || helper || '.account_deletion_requests r';
    if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
      raise exception '%.prune_stale_rows changed: one anchor expected', helper; end if;
    execute replace(def, anchor, format(
      'delete from %1$I.campaign_changes c where c.created_at < now() - interval ''1 day''; '
      'get diagnostics n = row_count; result := result || jsonb_build_object(''campaign_changes'', n); ', env) || anchor);
  end loop;
end;
$patches$;

-- Realtime follows the secret-free signal, and an OAuth token never reads it (both environments).
do $realtime$
declare env text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaign_changes') is null then continue; end if;
    if not exists (select 1 from pg_policies where schemaname = env
        and tablename = 'campaign_changes' and policyname = 'mcp_first_party') then
      execute format('create policy mcp_first_party on %I.campaign_changes as restrictive '
        'for select to authenticated using ((select mcp.first_party()))', env);
    end if;
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
        and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
          and schemaname = env and tablename = 'campaign_changes') then
      execute format('alter publication supabase_realtime add table %I.campaign_changes', env);
    end if;
  end loop;
end;
$realtime$;
