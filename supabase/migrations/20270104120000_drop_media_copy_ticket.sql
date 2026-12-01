-- RYT-198 (ADR 063): the one-off copy of the Supabase Storage buckets to R2 is over and Storage was
-- emptied on 1 December 2026; the Worker's copy route is gone and the media-copy function answers
-- 410. The owner asked on 1 December 2026 to drop what only that copy used:
--   - public.media_copy_ticket_ok(ticket, bucket, name), executable by anon (the Worker) and the
--     service role; with Storage empty it could only answer false;
--   - media.copy_tickets, empty, read only by that function.
-- Nothing else depends on either (pg_depend lists only the table's own constraints). No grant is
-- added; anon keeps execute only on the Worker-key-gated sweep RPCs (media_unsettled,
-- media_settle). There is no PRE copy of the function: it lives once in public, as every media
-- RPC. Rolling back means re-running its definition from 20270102120000_media_on_cloudflare.sql.
drop function if exists public.media_copy_ticket_ok(text, text, text);
drop table if exists media.copy_tickets;
