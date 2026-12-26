-- RYT-268, part 1 of 2: "Lo tuyo", the DM's own leaf of the cheat sheet (owner's decisions D8 and D10,
-- 24 December 2026; ADR 082). Account deletion, export and retention are in
-- 20270304130000_cheat_sheet_account_data.sql.
--
-- What.
--   - private.cheat_sheets: one row for each DM and campaign, with their paper and what they pinned. A pin keeps
--     the kind, the reference and the name it had: the name is all that is left when the thing is deleted.
--   - get_cheat_sheet(target_campaign) -> {note, note_revision, pins: [{kind, ref, name}]}
--   - save_cheat_note(target_campaign, note, seen_revision) -> {note_revision}
--   - set_cheat_pin(target_campaign, kind, ref, name, pinned) -> {pins}
--
-- Whose it is. An active member whose role in that campaign is dm, read from campaign_members. Never through
-- is_campaign_dm, which also lets admin access in: these are somebody's own notes. A second DM of the campaign has
-- a sheet of their own and learns nothing of the other's.
--
-- Actor matrix.
--   anon: no execution. No role, service_role included, has any privilege on the table.
--   Outsider, removed member, Player, DM of another campaign, a campaign that does not exist, OAuth token:
--     'Forbidden' (42501) everywhere, before any value is looked at.
--   DM: their own sheet; an empty one before the first write.
--   Admin access, for whoever is not a DM of the campaign: null from the read, 'Forbidden' from the writes.
--
-- Two devices. Each write holds the row, so of two pins at once none is lost. A paper is saved over the
-- revision that was read, or 'Stale revision'; the text that is already there is no conflict, so a save whose
-- answer was lost can be sent again.
--
-- Locks. Campaign and membership (key share), then the sheet: the order of delete_my_account.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists. The table joins
-- pre_admin.etl_schema_only: a DM's own notes are personal.
--
-- Nothing that exists changes, and the released web does not know these functions.
-- Recovery, in public and pre, after that of part 2. To stop using it: revoke execute on the three RPCs from
-- authenticated. To undo: drop the three RPCs, private.cheat_owner, private.cheat_gate, private.cheat_sheets (what
-- the DMs wrote goes with it) and its row of etl_schema_only.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
create table if not exists private.cheat_sheets (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  note text not null default '' check (char_length(note) <= 4000),
  note_revision integer not null default 0 check (note_revision >= 0),
  pins jsonb not null default '[]'::jsonb check (
    case when jsonb_typeof(pins) = 'array' then jsonb_array_length(pins) <= 40 else false end),
  updated_at timestamptz not null default now(),
  -- When the retention first found that this person is no longer a DM here.
  unused_since timestamptz,
  primary key (campaign_id, user_id)
);
create index if not exists cheat_sheets_user on private.cheat_sheets (user_id);
alter table private.cheat_sheets enable row level security;
revoke all on private.cheat_sheets from public, anon, authenticated;
comment on table private.cheat_sheets is
  'RYT-268: a DM''s own paper and pins, for that DM alone: admin access never reads them. RPC access only.';

/** Whether the caller is a DM of the campaign by their own membership. Admin access is not enough. */
create or replace function private.cheat_owner(target_campaign uuid) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from public.campaign_members m where m.campaign_id = target_campaign
    and m.user_id = (select auth.uid()) and m.active and m.role = 'dm');
$fn$;

/** The same for a write, or 'Forbidden'. It holds the membership, so that nothing is written behind an account
    that is being deleted. */
create or replace function private.cheat_gate(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or target_campaign is null or mcp.oauth_client() is not null
      or not private.cheat_owner(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.campaigns c where c.id = target_campaign for key share;
  perform 1 from public.campaign_members m where m.campaign_id = target_campaign and m.user_id = auth.uid()
    and m.active and m.role = 'dm' for key share;
  if not found then raise exception 'Forbidden' using errcode = '42501'; end if;
end;
$fn$;

create or replace function public.get_cheat_sheet(target_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or target_campaign is null or mcp.oauth_client() is not null then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if not private.cheat_owner(target_campaign) then
    if target_campaign in (select private.admin_access_campaign_ids()) then return null; end if;
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return coalesce((select jsonb_build_object('note', s.note, 'note_revision', s.note_revision, 'pins', s.pins)
      from private.cheat_sheets s where s.campaign_id = target_campaign and s.user_id = auth.uid()),
    '{"note": "", "note_revision": 0, "pins": []}'::jsonb);
end;
$fn$;

create or replace function public.save_cheat_note(target_campaign uuid, note text, seen_revision integer)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare sheet private.cheat_sheets;
begin
  perform private.cheat_gate(target_campaign);
  -- Before the constraint, whose error would print the words in the log.
  if save_cheat_note.note is null or char_length(save_cheat_note.note) > 4000 or seen_revision is null then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  insert into private.cheat_sheets (campaign_id, user_id) values (target_campaign, auth.uid())
    on conflict (campaign_id, user_id) do nothing;
  select * into sheet from private.cheat_sheets s
    where s.campaign_id = target_campaign and s.user_id = auth.uid() for update;
  -- The nightly run was taking it away: asked again, the sheet is made anew.
  if not found then raise exception 'Stale revision' using errcode = 'P0001'; end if;
  if sheet.note is distinct from save_cheat_note.note then
    if sheet.note_revision <> seen_revision then
      raise exception 'Stale revision' using errcode = 'P0001'; end if;
    update private.cheat_sheets s set note = save_cheat_note.note, note_revision = s.note_revision + 1,
        updated_at = now()
      where s.campaign_id = target_campaign and s.user_id = auth.uid()
      returning s.* into sheet;
  end if;
  return jsonb_build_object('note_revision', sheet.note_revision);
end;
$fn$;

create or replace function public.set_cheat_pin(target_campaign uuid, kind text, ref text, name text,
  pinned boolean) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare current_pins jsonb; next_pins jsonb;
  uuid_shape constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
  perform private.cheat_gate(target_campaign);
  if pinned is null or coalesce(set_cheat_pin.ref !~ case set_cheat_pin.kind
      -- A glossary entry (rule, spell, condition) or a house rule: homebrew.<uuid>.
      when 'rule' then '^[a-z]+[.][a-z0-9-]{1,100}$'
      when 'creature' then '^(srd:[a-z0-9-]{1,100}|hb:' || uuid_shape || ')$'
      when 'item' then '^' || uuid_shape || '$' end, true) then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  if pinned then
    if coalesce(char_length(set_cheat_pin.name) > 120 or set_cheat_pin.name !~ '[^[:space:]]'
        or set_cheat_pin.name ~ '[[:cntrl:]]', true) then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    insert into private.cheat_sheets (campaign_id, user_id) values (target_campaign, auth.uid())
      on conflict (campaign_id, user_id) do nothing;
  end if;
  select s.pins into current_pins from private.cheat_sheets s
    where s.campaign_id = target_campaign and s.user_id = auth.uid() for update;
  if current_pins is null then
    if pinned then raise exception 'Stale revision' using errcode = 'P0001'; end if;
    return '{"pins": []}'::jsonb;
  end if;

  if not pinned then
    select coalesce(jsonb_agg(p.pin order by p.place), '[]'::jsonb) into next_pins
      from jsonb_array_elements(current_pins) with ordinality p(pin, place)
      where (p.pin ->> 'kind', p.pin ->> 'ref') is distinct from (set_cheat_pin.kind, set_cheat_pin.ref);
  elsif current_pins @> jsonb_build_array(jsonb_build_object('kind', set_cheat_pin.kind, 'ref', set_cheat_pin.ref)) then
    next_pins := current_pins;
  elsif jsonb_array_length(current_pins) >= 40 then
    raise exception 'Too many pins' using errcode = 'P0001';
  else
    next_pins := current_pins || jsonb_build_array(jsonb_build_object('kind', set_cheat_pin.kind,
      'ref', set_cheat_pin.ref, 'name', set_cheat_pin.name));
  end if;
  if next_pins is distinct from current_pins then
    update private.cheat_sheets s set pins = next_pins, updated_at = now()
      where s.campaign_id = target_campaign and s.user_id = auth.uid(); end if;
  return jsonb_build_object('pins', next_pins);
end;
$fn$;

revoke all on function private.cheat_owner(uuid), private.cheat_gate(uuid) from public, anon, authenticated;
revoke all on function public.get_cheat_sheet(uuid), public.save_cheat_note(uuid, text, integer),
  public.set_cheat_pin(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.get_cheat_sheet(uuid), public.save_cheat_note(uuid, text, integer),
  public.set_cheat_pin(uuid, text, text, text, boolean) to authenticated;
$ddl$;
begin
  if to_regprocedure('mcp.oauth_client()') is null
      or to_regprocedure('private.admin_access_campaign_ids()') is null then
    raise exception 'Incomplete prerequisites for the cheat sheet'; end if;
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre_admin.etl_schema_only') is null
        or to_regclass('pre.campaign_members') is null
        or to_regprocedure('pre_private.admin_access_campaign_ids()') is null then
      raise exception 'Incomplete PRE prerequisites for the cheat sheet';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

do $owner_only$
declare tbl text;
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then return; end if;
  foreach tbl in array array['private.cheat_sheets', 'pre_private.cheat_sheets'] loop
    if to_regclass(tbl) is not null then execute format('revoke all on %s from service_role', tbl); end if;
  end loop;
end;
$owner_only$;

do $etl$
begin
  if to_regclass('pre_admin.etl_schema_only') is null then return; end if;
  insert into pre_admin.etl_schema_only (source_schema, source_table, reason) values
    ('private', 'cheat_sheets', 'RYT-268: a DM''s own notes are personal')
    on conflict (source_schema, source_table) do nothing;
end;
$etl$;
