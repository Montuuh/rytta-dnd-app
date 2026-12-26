-- RYT-240: several chronicle writes as one step, ADR 068 decision 7.
--
-- What.
--   public.apply_chronicle_batch(campaign, operations) runs a list of thread, membership and person
--   writes in one transaction: all of them, or none. Each operation is
--   {element: 'thread' | 'membership' | 'person', action: 'save' | 'delete', id, revision, payload}
--   and is handed to the RPC that already does that write (save_chronicle_thread,
--   delete_chronicle_thread, save_chronicle_membership, delete_chronicle_membership,
--   save_chronicle_person; a person is never deleted here). So every check, revision, quota, log entry
--   and hiding rule of those RPCs holds as it does one write at a time. The answer lists what each
--   RPC answered, in order.
--   The conversion assistant uses it to replace a bundle of identical threads by one faction thread
--   and to set the memberships it deduced, and to turn a group entry into a faction; its undo is the
--   inverse batch, built by the client from those answers.
--
-- Actor matrix: the same as each RPC it calls (the RYT-213 gate).
--   anon: no execution.
--   outsider, inactive member, DM of another campaign: Forbidden before any operation.
--   Player: what the Player could do one write at a time; a hidden thread, membership or entry
--     raises Unavailable or Forbidden and nothing of the batch is written. Changing the kind of an
--     existing entry stays DM only, and a Player's batch only creates people (at most two), so a
--     rolled-back batch cannot probe many entries at once.
--   DM (also through admin access): everything.
--
-- Limits: 1 to 400 operations for the DM, 1 to 100 for a Player; an element named once per batch;
-- a Player's batch saves at most two people and only new ones (New person with its new faction).
-- Not idempotent as a whole: a batch applied twice fails on the second run at its first revision
-- check (saves of new elements and deletes of gone ones are idempotent on their own), and nothing
-- of that second run is written.
--
-- Realtime. private.chronicle_signal is replaced: inside a batch (the transaction-local setting
-- rytta.chronicle_batch) it only notes that a signal is due, and the batch signals once at its end,
-- so a conversion reaches each reader as one change, not one per write.
--
-- PRE. The same DDL is applied to pre / pre_private with pre_admin.remap when PRE exists.
--
-- Recovery. To undo: drop public.apply_chronicle_batch(uuid, jsonb) and apply again
-- private.chronicle_signal from 20270110120000_chronicles_cast.sql.
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
/** Signals a Player-visible change; inside a batch it notes one is due, sent at the batch's end.
    Replaces 20270110120000_chronicles_cast.sql. */
create or replace function private.chronicle_signal(target_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if current_setting('rytta.chronicle_batch', true) = '1' then
    perform set_config('rytta.chronicle_batch_signal', '1', true);
    return;
  end if;
  insert into public.chronicle_signals (campaign_id) values (target_campaign)
    on conflict (campaign_id) do update
      set revision = public.chronicle_signals.revision + 1, updated_at = now();
end;
$fn$;

/** Runs thread, membership and person writes in one transaction through their own RPCs. */
create or replace function public.apply_chronicle_batch(target_campaign uuid, operations jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  dm boolean := private.chronicle_gate(target_campaign);
  op jsonb;
  element text; action text; target uuid; revision bigint;
  seen uuid[] := '{}';
  people integer := 0;
  most integer := 100;
  answers jsonb := '[]'::jsonb;
  answer jsonb;
begin
  if dm then most := 400; end if;
  if jsonb_typeof(operations) is distinct from 'array' or jsonb_array_length(operations) = 0
      or jsonb_array_length(operations) > most then
    raise exception 'Invalid request' using errcode = '22023'; end if;
  perform set_config('rytta.chronicle_batch', '1', true);
  perform set_config('rytta.chronicle_batch_signal', '', true);
  for op in select value from jsonb_array_elements(operations) loop
    if jsonb_typeof(op) is distinct from 'object'
        or (op ? 'revision' and jsonb_typeof(op->'revision') <> 'null'
          and coalesce(op->>'revision', '') !~ '^[0-9]{1,15}$') then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    element := op->>'element';
    action := op->>'action';
    target := private.chronicle_uuid(op->'id');
    revision := (op->>'revision')::bigint;
    -- One write per element: a batch never replays an element's history away.
    if target = any(seen) then raise exception 'Invalid request' using errcode = '22023'; end if;
    seen := seen || target;
    if action = 'save' and jsonb_typeof(op->'payload') is distinct from 'object' then
      raise exception 'Invalid request' using errcode = '22023'; end if;
    if element = 'thread' and action = 'save' then
      answer := public.save_chronicle_thread(target_campaign, target, revision, op->'payload');
    elsif element = 'thread' and action = 'delete' then
      answer := public.delete_chronicle_thread(target_campaign, target, revision);
    elsif element = 'membership' and action = 'save' then
      answer := public.save_chronicle_membership(target_campaign, target, revision, op->'payload');
    elsif element = 'membership' and action = 'delete' then
      answer := public.delete_chronicle_membership(target_campaign, target, revision);
    elsif element = 'person' and action = 'save' then
      people := people + 1;
      if not dm and (people > 2 or revision is not null
          or exists (select 1 from public.chronicle_people p where p.id = target)) then
        raise exception 'Forbidden' using errcode = '42501'; end if;
      answer := public.save_chronicle_person(target_campaign, target, revision, op->'payload');
    else
      raise exception 'Invalid request' using errcode = '22023';
    end if;
    answers := answers || jsonb_build_array(answer);
  end loop;
  perform set_config('rytta.chronicle_batch', '', true);
  if current_setting('rytta.chronicle_batch_signal', true) = '1' then
    perform private.chronicle_signal(target_campaign); end if;
  return answers;
end;
$fn$;

revoke all on function private.chronicle_signal(uuid) from public, anon, authenticated;
revoke all on function public.apply_chronicle_batch(uuid, jsonb) from public, anon;
grant execute on function public.apply_chronicle_batch(uuid, jsonb) to authenticated;
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null
        or to_regprocedure('pre_private.chronicle_signal(uuid)') is null
        or to_regprocedure('pre.save_chronicle_membership(uuid,uuid,bigint,jsonb)') is null
        or to_regprocedure('pre.delete_chronicle_membership(uuid,uuid,bigint)') is null
        or to_regprocedure('pre.save_chronicle_thread(uuid,uuid,bigint,jsonb)') is null
        or to_regprocedure('pre.delete_chronicle_thread(uuid,uuid,bigint)') is null
        or to_regprocedure('pre.save_chronicle_person(uuid,uuid,bigint,jsonb)') is null then
      raise exception 'Incomplete PRE chronicle prerequisites';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;
