-- RYT-284: the table and Players know a generated map's kind and theme, so its doors are drawn in the material
-- of the place on every screen.
--
-- What. private.tabletop_scene_json gains 'setting': {kind, theme} of a generated map, and null for any other
-- map. It goes to everyone, as 'look' does since 20261111140000_tabletop_look.sql: it names what the picture of
-- the map already shows. The seed, the secrets switch and the rest of the recipe stay in the DM's full view. Only
-- the generator's own kinds and themes go out (mapThemes in src/features/tabletop/domain/generator/core.ts): a
-- recipe is not checked when it is saved, so any other text in it stays with the DM. A theme added to the
-- generator needs its word here too; until then its doors are the default ones for its kind on the table.
--
-- How. The function is changed in place from its current definition (pg_get_functiondef), as
-- 20270309120000_map_and_fight_together.sql did: skipped when already applied, and it raises when the function
-- or its anchor is missing. Production and PRE alike.
--
-- Actor matrix. Unchanged: the helper is not callable by anon or authenticated; get_tabletop keeps its checks
-- (anon cannot execute; outsiders and DMs of other campaigns raise Forbidden).
--
-- Data: none. Recovery: create or replace the function without 'setting'.
set local lock_timeout = '5s';

do $patches$
declare env text; helper text; fn regprocedure; def text;
  anchor constant text := '''look'', case when';
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    fn := to_regprocedure(format('%s.tabletop_scene_json(%s.tabletop_scenes,boolean)', helper, env));
    if fn is null then raise exception '%.tabletop_scene_json missing', helper; end if;
    def := pg_get_functiondef(fn);
    if strpos(def, '''setting'', case when') > 0 then continue; end if;
    if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
      raise exception '%.tabletop_scene_json changed: one anchor expected', helper; end if;
    execute replace(def, anchor,
      '''setting'', case when s.map_kind = ''generated'' and s.recipe ->> ''kind'' in' || chr(10)
      || '        (''dungeon'', ''crypt'', ''cave'', ''forest'', ''tavern'') then' || chr(10)
      || '      jsonb_build_object(''kind'', s.recipe ->> ''kind'', ''theme'', case when s.recipe ->> ''theme'' in' || chr(10)
      || '        (''stone'', ''ruins'', ''temple'', ''sandstone'', ''dwarven'', ''ice'', ''volcanic'', ''crypt'', ''mossy'','
      || ' ''marble'',' || chr(10)
      || '         ''rock'', ''damp'', ''crystal'', ''forest'', ''autumn'', ''meadow'', ''swamp'', ''winter'', ''oak'','
      || ' ''walnut'')' || chr(10)
      || '        then s.recipe ->> ''theme'' end) end,' || chr(10)
      || '    ' || anchor);
  end loop;
end;
$patches$;
