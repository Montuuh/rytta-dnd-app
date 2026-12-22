-- RYT-262 (B11) and RYT-251: the DM changes the campaign's cover after creating it.
--
-- What.
--   - public.set_campaign_cover(campaign, cover or null, request id) returns jsonb
--     {"cover": text|null, "previous": text|null}. It stores one of the eight painted covers that
--     campaigns_cover_valid already allows (20270211120000_campaign_ready_to_play.sql), or null: a campaign
--     without a stored cover, for which the app derives a painting from its id. "previous" is the
--     value the row held just before, read under the lock, so undo is the same call with exactly
--     that value (null included), whatever painting the caller had on screen.
--   - campaign_events_kind_check gains 'cover'. A change writes one event with the value before and
--     after; asking for the cover the campaign already has writes none.
--
-- Actor matrix.
--   anon: no execution.
--   outsider, player, removed member, DM of another campaign: 'Forbidden' (42501), the same answer as
--     for a campaign that does not exist, so the call tells nobody whether an id is real.
--   DM of the campaign: sets it. A super admin inside through admin access acts as a DM and the event
--     names nobody (campaign_events_admin_actor, 20261216120000_super_admin_role.sql).
--   Direct update of campaigns.cover stays refused: authenticated may update only name and description.
--
-- Idempotency and races. The campaign row is locked first, so two changes run one after the other and
-- each reads the other's result as its "previous". A request id is stored in private.campaign_requests: the
-- same request again returns the stored answer and changes nothing; the same id with another actor,
-- campaign or cover is 'Request mismatch'.
--
-- Nothing new to read. Players already receive the cover through list_my_campaigns_with_modules.
-- campaign_events stays readable by the campaign's DM only, and the account export and the nightly
-- retention cover the new kind without changes. No trigger on campaigns watches this column.
--
-- Clients already open keep working: no existing function, argument or column changes, and none of
-- them reads campaign_events by a closed list of kinds.
--
-- PRE. The same changes are applied to pre / pre_private when PRE exists.
--
-- Recovery. No row is written or changed. To undo: drop public.set_campaign_cover(uuid, text, uuid). The
-- former check can return only while no event of kind 'cover' is stored.
--
-- The constraint swap takes an ACCESS EXCLUSIVE lock: give up quickly instead of queueing.
set local lock_timeout = '5s';

-- The new check below lists every kind known today. Stop if a stored check allows one more.
do $guard$
declare env text; def text; extra text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaign_events') is null then continue; end if;
    select pg_get_constraintdef(k.oid) into def from pg_constraint k
      where k.conrelid = to_regclass(env || '.campaign_events') and k.conname = 'campaign_events_kind_check';
    if def is null then raise exception '%.campaign_events_kind_check missing', env; end if;
    select string_agg(m.found[1], ', ') into extra
      from regexp_matches(def, '''([^'']+)''', 'g') m(found)
      where m.found[1] not in ('party_level', 'dice_settings', 'hit_dice_reset', 'cover');
    if extra is not null then
      raise exception '%.campaign_events_kind_check also allows %', env, extra; end if;
  end loop;
end;
$guard$;

do $migration$
declare ddl text := $ddl$
alter table public.campaign_events drop constraint if exists campaign_events_kind_check;
alter table public.campaign_events add constraint campaign_events_kind_check
  check (kind in ('party_level', 'dice_settings', 'hit_dice_reset', 'cover'));

/** The DM sets the campaign's painted cover; null gives back the one derived from the campaign.
    Answers the stored cover and the one it replaces, for undo. */
create or replace function public.set_campaign_cover(target_campaign uuid, new_cover text, request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare viewer uuid := auth.uid(); prior private.campaign_requests; old_cover text; result jsonb;
  payload jsonb := jsonb_build_array('cover', target_campaign, new_cover);
begin
  select c.cover into old_cover from public.campaigns c where c.id = target_campaign for update;
  if viewer is null or not private.is_campaign_dm(target_campaign) then
    raise exception 'Forbidden' using errcode = '42501'; end if;
  if request_id is null then raise exception 'Invalid request' using errcode = '22023'; end if;
  select * into prior from private.campaign_requests r where r.request_id = set_campaign_cover.request_id;
  if prior.request_id is not null then
    if prior.actor_id <> viewer or prior.payload <> payload then
      raise exception 'Request mismatch' using errcode = '22023'; end if;
    return prior.result;
  end if;
  if new_cover is not null and new_cover not in
      ('city', 'coast', 'desert', 'forest', 'frost', 'mountains', 'swamp', 'underdark') then
    raise exception 'Invalid cover' using errcode = '22023'; end if;
  result := jsonb_build_object('cover', new_cover, 'previous', old_cover);
  if old_cover is distinct from new_cover then
    update public.campaigns c set cover = new_cover where c.id = target_campaign;
    insert into public.campaign_events(campaign_id, actor_id, kind, before_value, after_value)
      values (target_campaign, viewer, 'cover', jsonb_build_object('cover', old_cover),
        jsonb_build_object('cover', new_cover));
  end if;
  insert into private.campaign_requests(request_id, campaign_id, actor_id, payload, result)
    values (request_id, target_campaign, viewer, payload, result);
  return result;
end;
$fn$;

revoke all on function public.set_campaign_cover(uuid, text, uuid) from public, anon;
grant execute on function public.set_campaign_cover(uuid, text, uuid) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regclass('pre.campaign_events') is null
        or to_regclass('pre_private.campaign_requests') is null
        or to_regprocedure('pre_private.is_campaign_dm(uuid)') is null
        or not exists (select 1 from pg_attribute a where a.attrelid = to_regclass('pre.campaigns')
          and a.attname = 'cover' and not a.attisdropped) then
      raise exception 'Incomplete PRE prerequisites for the campaign cover';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
