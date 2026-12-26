-- RYT-239: every campaign's faction texts become factions (ADR 068 decision 7, P11 A), with the
-- release that draws factions on the map of threads.
--
-- What. For each campaign with chronicle people, private.chronicle_convert_faction_texts (from
-- 20270202120000_chronicle_factions.sql) turns each person's faction text into a faction entry and
-- a main membership from the person's first episode (or 1); an entry named like its own faction
-- text becomes that faction. The faction text column is left as it is. Running it again changes
-- nothing, so a campaign converted by hand before this migration is left alone.
--
-- Actor matrix: unchanged; no function or grant is added. Every change is logged in
-- private.chronicle_revisions without an author, as a maintenance change.
--
-- PRE. Runs for the pre schemas too when PRE exists.
--
-- Recovery. Nothing is deleted. To undo for one campaign: delete its memberships, set kind back to
-- 'person' for the entries this changed (their history names the change), and delete the faction
-- entries it created (created_by is null and their history starts with this change).
set local lock_timeout = '5s';

do $convert$
declare target record; total integer := 0;
begin
  for target in select distinct p.campaign_id from public.chronicle_people p order by 1 loop
    total := total + private.chronicle_convert_faction_texts(target.campaign_id);
  end loop;
  raise notice 'chronicle factions: % memberships created in public', total;
  if to_regprocedure('pre_private.chronicle_convert_faction_texts(uuid)') is not null then
    total := 0;
    for target in select distinct p.campaign_id from pre.chronicle_people p order by 1 loop
      total := total + pre_private.chronicle_convert_faction_texts(target.campaign_id);
    end loop;
    raise notice 'chronicle factions: % memberships created in pre', total;
  end if;
end;
$convert$;
