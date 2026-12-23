-- RYT-264: a device that has just turned notices on is not taken for one that is gone.
--
-- What.
--   - public.push_settle, patched in place in both schemas: an address the push service answers as gone is
--     tried again, like any other failure, while the device was added less than two minutes ago. After
--     that it is gone for good and the device is deleted with its rows, as before.
--
-- Why. Google's push service can answer 410 to a brand-new address for some seconds (up to 4.5 s seen on
-- 23 December 2026 against the real service). "Avisarme cuando me toque" is pressed in the middle of a
-- fight, so the first turn may come right then: the device would be deleted and nothing would ever arrive.
--
-- Actor matrix. Unchanged: service_role with the wake token only. "create or replace" keeps the grants.
-- PRE. The same patch on pre.push_settle when it exists.
-- Recovery. Apply the former definition from 20270227120000_notices.sql.
-- Each patch is skipped when already applied, and raises when its anchor is not there exactly once.
do $migration$
declare env text; def text; step text[]; steps text[][] := array[
  array['elsif outcome = ''gone'' or (outcome = ''refused''',
    'elsif (outcome = ''gone'' and d.created_at <= now() - interval ''2 minutes'') or (outcome = ''refused'''],
  array['elsif outcome = ''retry'' then', 'elsif outcome in (''retry'', ''gone'') then']];
begin
  foreach env in array array['public', 'pre'] loop
    if to_regprocedure(env || '.push_settle(text,jsonb)') is null then
      if env = 'pre' and to_regclass('pre.campaigns') is null then continue; end if;
      raise exception '%.push_settle missing', env;
    end if;
    def := pg_get_functiondef((env || '.push_settle(text,jsonb)')::regprocedure);
    foreach step slice 1 in array steps loop
      if position(step[2] in def) > 0 then continue; end if;
      if (length(def) - length(replace(def, step[1], ''))) / length(step[1]) <> 1 then
        raise exception 'push_settle of % is not the one this file patches', env; end if;
      def := replace(def, step[1], step[2]);
    end loop;
    execute def;
  end loop;
end;
$migration$;
