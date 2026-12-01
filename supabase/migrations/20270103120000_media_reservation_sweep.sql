-- RYT-202: the media Worker sweeps reservations whose file never reached R2 (ADR 063, decision 8).
--
-- Why. media_record reserves a file's record before the Worker streams the bytes to R2. When the
-- Worker dies between the two (a crash, a timeout, a dropped connection after the reservation),
-- the record stays: it holds its path, counts against the per-campaign, per-owner and 8 GB
-- quotas, and nothing removes it.
--
-- What.
--   - media.objects.stored_at: when the Worker saw the file in R2. The upload route sets it right
--     after R2 accepts the bytes; the sweep sets it for older records it finds in R2 (records made
--     before this column, or an upload whose confirmation failed). Additive and nullable.
--   - public.media_unsettled(max_rows): the oldest records not yet seen in R2 and reserved more
--     than an hour ago (at most 100 per call), as [{bucket, name}].
--     Names outside the shape the Worker accepts are left out, so they cannot block the queue.
--   - public.media_settle(entries): for each {bucket, name, stored} the Worker reports, stored
--     true marks the record seen in R2 (and counts it whether or not it was marked before, so the
--     upload can tell "record gone" from "already marked"); stored false forgets it, but only while
--     it is still unseen and older than an hour. A record seen in R2 once is never forgotten by the
--     sweep, and a fresh upload (under an hour) is never touched. Returns {stored, forgotten}.
--   The Worker key alone (no person's session) is enough for both: it can list unmarked paths of
--   every campaign, mark records and forget unmarked old ones, never touch bytes. The key lives
--   only in the Worker's secrets, as for media_record and media_forget.
--   The Worker's cron trigger lists, heads each object in R2 and settles. A real file is never
--   forgotten: the sweep only forgets what R2 answered it does not hold, and an upload that lands
--   after that answer finds its record gone when it confirms and deletes its own bytes. When most
--   of a large batch looks missing (a wrong bucket binding, say), the Worker forgets nothing and
--   logs the batch as held.
--
-- Actor matrix (both functions).
--   - anon / authenticated / outsider / Player / any DM calling the RPC directly: refused
--     ('Forbidden'), because the request does not carry the Worker key whose SHA-256 sits in
--     media.worker_keys (header x-media-worker, checked by media.from_worker()).
--   - The media Worker: calls them with the project's publishable key (role anon) and its key; the
--     cron trigger has no person's session. Execute is granted to anon only, like
--     media_copy_ticket_ok; PUBLIC and authenticated have none.
--   - No client reads or writes media.objects directly (RLS on, no grants, unchanged).
--
-- PRE. Global like the rest of schema media: one sweep covers public/ and pre/ paths, whose first
-- segment picks the R2 bucket in the Worker.
--
-- Recovery. Nothing existing is deleted by this migration. To undo: drop the two functions, the
-- index and the column (the Worker then ignores the missing RPCs and keeps every record).

alter table media.objects add column if not exists stored_at timestamptz;
create index if not exists objects_unsettled on media.objects (created_at) where stored_at is null;

/** The oldest reservations the Worker has not seen in R2, older than an hour. */
create or replace function public.media_unsettled(max_rows integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not media.from_worker() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('bucket', u.bucket_id, 'name', u.name)
      order by u.created_at), '[]'::jsonb)
    into result
    from (select m.bucket_id, m.name, m.created_at from media.objects m
           where m.stored_at is null and m.created_at < now() - interval '1 hour'
             -- Only names the Worker can look up (its environmentOf shape), so a record it must
             -- skip never blocks the head of the queue.
             and char_length(m.name) <= 300 and position('..' in m.name) = 0
             and m.name ~ '^(public|pre)/[0-9a-z-]+(/[0-9a-z.-]+){1,3}$'
           order by m.created_at
           limit least(greatest(coalesce(max_rows, 100), 1), 100)) u;
  return result;
end;
$$;
revoke all on function public.media_unsettled(integer) from public, anon, authenticated;
grant execute on function public.media_unsettled(integer) to anon;

/** Marks the records the Worker found in R2 and forgets old reservations it did not find. */
create or replace function public.media_settle(entries jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare entry jsonb; stored integer := 0; changed integer; forgotten jsonb := '[]'::jsonb;
  target_bucket text; object_name text;
begin
  if not media.from_worker() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if entries is null or jsonb_typeof(entries) <> 'array' or jsonb_array_length(entries) > 100 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  for entry in select value from jsonb_array_elements(entries) loop
    -- jsonb_typeof of a missing key is null: coalesce, so an entry without `stored` is refused
    -- instead of being read as "not in R2".
    if jsonb_typeof(entry) <> 'object'
        or coalesce(jsonb_typeof(entry -> 'stored'), '') <> 'boolean'
        or coalesce(jsonb_typeof(entry -> 'bucket'), '') <> 'string'
        or coalesce(jsonb_typeof(entry -> 'name'), '') <> 'string' then
      raise exception 'Invalid request' using errcode = '22023';
    end if;
    target_bucket := entry ->> 'bucket';
    object_name := entry ->> 'name';
    if (entry ->> 'stored')::boolean then
      -- Counts every existing record, marked before or not: for the upload, 0 means the record
      -- is gone (and its bytes must go), never "the sweep marked it first".
      update media.objects m set stored_at = coalesce(m.stored_at, now())
       where m.bucket_id = target_bucket and m.name = object_name;
      get diagnostics changed = row_count;
      stored := stored + changed;
    else
      delete from media.objects m
       where m.bucket_id = target_bucket and m.name = object_name and m.stored_at is null
         and m.created_at < now() - interval '1 hour';
      get diagnostics changed = row_count;
      if changed > 0 then
        forgotten := forgotten || jsonb_build_object('bucket', target_bucket, 'name', object_name);
      end if;
    end if;
  end loop;
  return jsonb_build_object('stored', stored, 'forgotten', forgotten);
end;
$$;
revoke all on function public.media_settle(jsonb) from public, anon, authenticated;
grant execute on function public.media_settle(jsonb) to anon;
