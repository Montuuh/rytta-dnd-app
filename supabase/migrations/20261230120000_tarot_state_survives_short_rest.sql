-- RYT-188: the tarot hand of a Tarot Master survives a short rest.
-- The sheet keeps the hand, the drawn major arcana and the class counters in
-- character_vitals.tracker_uses under keys that start with `tarot-` (not trackers of the build).
-- private.rest_effect keeps only uses of the sheet's trackers, so any rest cleared them. Now a
-- short rest keeps `tarot-` uses except the Slow Burn reservoir (`tarot-reservoir`) and the Scry
-- uses (`tarot-scry`), which the class resets on a short rest; a long rest still clears all of
-- them (the class reshuffles and draws a new hand and new major arcana). Same pattern as the
-- Font of Magic slots (20261209120000). Nothing else in the rest changes.
-- Security: patches the body of the existing private security-definer helper in place (same
-- signature, privileges and owner); execute stays revoked from public, anon and authenticated.
-- The patch is applied only when the exact expected text is found, otherwise the migration
-- fails, so a drifted function is never rewritten blindly. No table, policy or data change.
do $migration$
declare
  fn text;
  src text;
  old_filter text := $old$    where not can_rest or (rest_kind <> 'long' and u.key like 'font-slot-%')$old$;
  new_filter text := $new$    where not can_rest or (rest_kind <> 'long' and (u.key like 'font-slot-%'
      or (u.key like 'tarot-%' and u.key not in ('tarot-reservoir', 'tarot-scry'))))$new$;
begin
  old_filter := replace(old_filter, chr(13), '');
  new_filter := replace(new_filter, chr(13), '');
  foreach fn in array array['private.rest_effect(uuid,uuid,text,integer,integer)',
      'pre_private.rest_effect(uuid,uuid,text,integer,integer)'] loop
    if to_regprocedure(fn) is null then continue; end if;
    -- Line endings depend on how the defining migration was sent; compare without carriage returns.
    src := replace(pg_get_functiondef(fn::regprocedure), chr(13), '');
    if position(old_filter in src) = 0 then
      raise exception 'Unexpected body of %; not patched', fn;
    end if;
    execute replace(src, old_filter, new_filter);
    execute format('revoke all on function %s from public, anon, authenticated', fn);
  end loop;
end;
$migration$;
