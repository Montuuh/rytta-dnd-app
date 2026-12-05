-- RYT-218: whoever holds a chapter's pen may ask the Forge for a prose proposal of that chapter
-- (ADR 065, section "Live notes and the session draft", S12 B; ADR 062).
--
-- What. public.ai_reserve lets an active Player of a campaign whose AI access includes the Forge
-- reserve a streamed Forge request of kind 'chapter-prose', as it already does for kind
-- 'proposal' (RYT-221). The server function names a request so only when it turns a chapter into
-- prose, after reading that chapter with the caller's own session and finding the caller holds its
-- pen. The request counts against the monthly cap of the campaign and of the environment like the
-- DM's; the ledger keeps the kind, so the spend shows under the Forge with that kind.
--
-- Actor matrix (unchanged otherwise).
--   anon, authenticated: no execute on ai_reserve (service_role only).
--   ai_reserve, forge: DM as before; Player only streamed with p_kind 'proposal' or
--     'chapter-prose'; outsider, inactive member and DM of another campaign Forbidden.
--
-- How. The current definition is read back and its one Player condition widened, in production
-- and, when it has the ledger, in PRE; a definition that no longer holds that condition stops the
-- migration instead of guessing.
--
-- Recovery. Apply the RYT-221 definition (20270115120000_player_item_forge.sql) again.
set local lock_timeout = '5s';

do $ledger$
declare env text; fn regprocedure; def text; anchor text;
begin
  foreach env in array array['public', 'pre'] loop
    fn := to_regprocedure(env || '.ai_reserve(uuid,uuid,uuid,text,text,integer,integer,boolean,text)');
    if fn is null then continue; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '''chapter-prose''') > 0 then continue; end if;
    anchor := 'p_kind is not distinct from ''proposal''';
    if strpos(def, anchor) = 0 then
      raise exception 'ai_reserve changed: % not found', anchor; end if;
        -- coalesce keeps a request without a kind refused, as the null-safe test did.
    execute replace(def, anchor, 'coalesce(p_kind, '''') in (''proposal'', ''chapter-prose'')');
  end loop;
end;
$ledger$;
