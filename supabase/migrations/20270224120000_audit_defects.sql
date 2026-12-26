-- RYT-260: clear defects of the December 2026 audit that need the database (F-011, RYT-253, RYT-248).
--
-- What.
--   - public.list_my_invitations gains a last column, inviter_username (text, null): the Rytta username of
--     the account that sent the invitation, only while that account is an active DM of the campaign.
--   - public.my_join_requests gains a last column, dm_name (text, null): the first name the join
--     preview shows as DM (ADR 069, decision 8): the Rytta username of the active DM who joined
--     first, passing over DMs without a username. Only while the request waits: null once it is
--     accepted, refused or lapsed.
--   - A pack item whose reference starts with a digit can enter the storeroom.
--
-- Names. Both columns read private.join_public_name: the Rytta username or null, never the Auth full
-- name, never an email. A super admin working through admin access holds no membership, so neither
-- column ever names them (20261216120000_super_admin_role.sql); a super admin with a DM seat of their
-- own is named as any DM, as the preview and the history do.
--
-- Key rule (RYT-248). item_definitions_basic_key_check is relaxed: the first character of basic_key may
-- also be a digit. The key is not prefixed. A reference is '<pack ref>--<entry key>', and a pack ref is
-- the first eight hex digits of the pack's id, so ten in sixteen packs start with a digit; the base pack
-- uses the entry key itself, which may start with one too. That same text is computed by the app
-- (itemReference) and by takeable_pack_items, count_basic_items and economy_pack_prices, and links
-- a storeroom item to its pack, its picture and its price. A prefix would have to be added in
-- all of them, would unlink clients already open, and would need either a second rule for the keys
-- stored today or rewriting them. The new check accepts every key the old one did, so no row, key or
-- link changes. Length stays 1 to 80, which the app's schemas also enforce.
--   The five functions that repeat the old pattern are patched in place from their current definitions
-- (pg_get_functiondef), so nothing earlier migrations added is lost: import_basic_items (the pack list,
-- its updates and shop stocking), bring_basic_set and count_basic_items (the basic set at creation),
-- starting_kit_ready and claim_starting_kit. take_pack_item and the undo of the basic set carry no
-- pattern of their own. The migration fails if the old pattern is left anywhere.
--
-- Actor matrix (unchanged).
--   anon: no execution.
--   signed-in account: its own pending invitations (by verified email) and its own join requests only.
--   import_basic_items: the campaign's DM. bring_basic_set, starting_kit_ready: no client grant.
--   take_pack_item, claim_starting_kit, count_basic_items: as before.
--
-- Clients already open. Columns are added at the end and the arguments do not change; their schemas
-- drop unknown keys. Adding a column needs drop and create, so the grants are given again.
--
-- PRE. The same changes are applied to pre / pre_private when PRE exists.
--
-- Recovery. No row is written. To undo: create list_my_invitations again from
-- 20261122120000_open_signup_hardening.sql and my_join_requests from 20270212120000_table_join.sql. The
-- old check can return only while no stored key starts with a digit.
--
-- The constraint swap takes an ACCESS EXCLUSIVE lock: give up quickly instead of queueing.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
alter table public.item_definitions drop constraint if exists item_definitions_basic_key_check;
alter table public.item_definitions add constraint item_definitions_basic_key_check check (basic_key is null
  or basic_key ~ '^[a-z0-9][A-Za-z0-9_-]{0,79}$');

/** The caller's pending invitations and who invites. Replaces 20261122120000_open_signup_hardening.sql. */
drop function public.list_my_invitations();
create function public.list_my_invitations()
returns table(id uuid, campaign_id uuid, campaign_name text, email text, expires_at timestamptz, character_id uuid, character_name text,
  inviter_username text)
language sql stable security definer set search_path = '' as $fn$
  select i.id, i.campaign_id, c.name, i.email, i.expires_at, ch.id, ch.name,
      case when exists (select 1 from public.campaign_members m
          where m.campaign_id = i.campaign_id and m.user_id = i.created_by and m.active and m.role = 'dm')
        then private.join_public_name(i.created_by) end
    from public.campaign_invitations i
    join public.campaigns c on c.id = i.campaign_id
    left join public.characters ch on ch.id = i.character_id and ch.campaign_id = i.campaign_id
    where i.email = private.verified_email() and i.status = 'pending' and i.expires_at > now()
    order by i.created_at desc, i.id
    limit private.quota_limit('invitations_listed');
$fn$;

/** The caller's requests: waiting ones and those decided or lapsed in the last 24 hours. A waiting one
    names the table's DM as the join preview does. Replaces 20270212120000_table_join.sql. */
drop function public.my_join_requests();
create function public.my_join_requests()
returns table(id uuid, campaign_id uuid, campaign_name text, status text, created_at timestamptz,
  expires_at timestamptz, dm_name text)
language plpgsql stable security definer set search_path = '' as $fn$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  return query select r.id, r.campaign_id, c.name,
      case when r.status = 'pending' and r.expires_at <= now() then 'lapsed' else r.status end,
      r.created_at, r.expires_at,
      case when r.status = 'pending' and r.expires_at > now() then
        (select n.name from public.campaign_members m
           cross join lateral (select private.join_public_name(m.user_id) as name) n
          where m.campaign_id = r.campaign_id and m.active and m.role = 'dm' and n.name is not null
          order by m.joined_at, m.user_id limit 1) end
    from private.campaign_join_requests r join public.campaigns c on c.id = r.campaign_id
    where r.user_id = (select auth.uid())
      and ((r.status in ('pending', 'lapsed') and r.expires_at > now() - interval '24 hours')
        or (r.status in ('accepted', 'refused') and r.decided_at > now() - interval '24 hours'))
    order by r.created_at desc, r.id limit 20;
end;
$fn$;

revoke all on function public.list_my_invitations(), public.my_join_requests() from public, anon;
grant execute on function public.list_my_invitations(), public.my_join_requests() to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.item_definitions') is null
        or to_regclass('pre.campaign_invitations') is null
        or to_regclass('pre.campaign_members') is null
        or to_regclass('pre.characters') is null
        or to_regclass('pre_private.campaign_join_requests') is null
        or to_regprocedure('pre.list_my_invitations()') is null
        or to_regprocedure('pre.my_join_requests()') is null
        or to_regprocedure('pre_private.join_public_name(uuid)') is null
        or to_regprocedure('pre_private.verified_email()') is null
        or to_regprocedure('pre_private.quota_limit(text)') is null then
      raise exception 'Incomplete PRE prerequisites for the audit defects';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- The functions that repeat the key pattern, from their current definitions (both environments).
do $keys$
declare
  old_pattern constant text := '''^[a-z][A-Za-z0-9_-]{0,79}$''';
  new_pattern constant text := '''^[a-z0-9][A-Za-z0-9_-]{0,79}$''';
  env text; helper text; signature text; fn regprocedure; def text; left_over text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.item_definitions') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    foreach signature in array array[
        env || '.import_basic_items(uuid,jsonb,uuid,boolean)',
        helper || '.bring_basic_set(uuid,text)',
        env || '.count_basic_items(jsonb)',
        helper || '.starting_kit_ready(uuid,text[])',
        env || '.claim_starting_kit(uuid,uuid,jsonb,uuid)'] loop
      fn := to_regprocedure(signature);
      if fn is null then raise exception '% missing', signature; end if;
      def := pg_get_functiondef(fn);
      if (length(def) - length(replace(def, old_pattern, ''))) / length(old_pattern) <> 1 then
        raise exception '% changed: one key pattern expected', signature; end if;
      execute replace(def, old_pattern, new_pattern);
    end loop;
  end loop;
  select string_agg(x.name, ', ') into left_over from (
    select p.oid::regprocedure::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private', 'pre', 'pre_private') and strpos(p.prosrc, old_pattern) > 0
    union all
    select n.nspname || '.' || k.conname from pg_constraint k
      join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'pre') and c.relname = 'item_definitions' and k.contype = 'c'
        and strpos(pg_get_constraintdef(k.oid), old_pattern) > 0) x;
  if left_over is not null then
    raise exception 'The old key pattern is still in %', left_over; end if;
end;
$keys$;
