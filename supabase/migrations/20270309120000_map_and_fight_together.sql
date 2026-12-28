-- RYT-280, RYT-281: the map and the fight agree.
--
-- 1. A creature under the DM's fog is not in the answer that Players and the table read. The fog was only drawn
--    over it: its name and place travelled to every phone (and the name was painted over the fog). A token goes
--    out once the middle of one of its squares is uncovered. The caller's own character always goes out, as it
--    does with vision. With vision or lighting nothing changes: get_tabletop already filters those.
-- 2. One hidden state for a creature. tabletop_items.hidden and encounter_combatants.hidden were two switches
--    and Players needed both off, so an ambush fired on the map stayed invisible, and so did a creature revealed
--    in the fight. Triggers now carry a change on either side to the other, whoever makes it (the map, the fight,
--    an event, a connected assistant).
-- 3. change_tabletop_fog accepts {"restore": {base, ops}}: the fog as it was, for the DM's undo.
-- 4. The table setup accepts "minis" (none, party, all): which tokens stand on the table as real miniatures.
--
-- 5. A door goes out with "sits": how far into the wall it stands, worked out from the rooms at its sides,
--    which Players do not get. It says nothing that the picture of the map does not show.
--
-- Data: tokens of a creature that the fight hides are marked hidden. Players and the table already did not get
-- them, so nobody sees more or less than before. A token hidden on the map whose creature the fight shows stays
-- as it is until the DM changes either one.
--
-- Actor matrix: no new function is callable from outside (revoked from public, anon and authenticated).
-- Signatures and grants of get_tabletop, change_tabletop_fog and set_tabletop_live do not change: anon cannot
-- execute; outsiders and DMs of other campaigns raise Forbidden; Players raise Forbidden on every write.
-- The triggers run inside writes that already checked the campaign's DM, touch only rows of the same campaign,
-- and both sides already hold the campaign row lock.
-- Realtime: tabletop_live and encounters only move their revision, as before.
-- Recovery: drop the three triggers (token_starts_hidden, hidden_to_fight, hidden_to_tabletop) and run this file's
-- replacements the other way round. The web that sends "restore" and "minis" must go back first. Which tokens the
-- backfill hid is not kept: list them before applying (tokens shown whose combatant is hidden).
set local lock_timeout = '5s';

do $migration$
declare ddl text := $ddl$
-- The tokens of a scene that the DM's fog leaves in sight: the middle of any of their squares is uncovered. The
-- fog is read once for all of them (a stroke of the brush has a point every third of a square), and an operation
-- far from a token costs one comparison. Numbers are rounded first: float8 refuses 1e-400, which jsonb keeps.
create or replace function private.tabletop_uncovered_tokens(s public.tabletop_scenes)
returns uuid[] language plpgsql stable security definer set search_path = '' as $fn$
begin
  if not s.fog_enabled or coalesce((s.visibility->>'vision')::boolean, false) then
    return coalesce((select array_agg(i.id) from public.tabletop_items i
      where i.campaign_id = s.campaign_id and i.scene_id = s.id and i.kind = 'token'), '{}');
  end if;
  return coalesce((
    with ops as materialized (
      select o.n, o.value op, o.value->>'mode' mode, o.value->>'shape' shape,
          round(coalesce((o.value->>'r')::numeric, 0), 4)::float8 r
        from jsonb_array_elements(coalesce(s.fog->'ops', '[]'::jsonb)) with ordinality o(value, n)),
    -- Boxes hold their first edge and not the last; a circle is a line of one point.
    parts as materialized (
      select o.n, true box, b.x::float8 ax, b.y::float8 ay, (b.x + b.w)::float8 bx, (b.y + b.h)::float8 by_, 0::float8 r
        from ops o cross join lateral (
          select round((o.op->>'x')::numeric, 4) x, round((o.op->>'y')::numeric, 4) y,
              round((o.op->>'w')::numeric, 4) w, round((o.op->>'h')::numeric, 4) h where o.shape = 'rect'
          union all select round((q->>0)::numeric, 4), round((q->>1)::numeric, 4), round((q->>2)::numeric, 4),
              round((q->>3)::numeric, 4)
            from jsonb_array_elements(case when o.shape = 'rects' then o.op->'rects' else '[]'::jsonb end) q) b
      union all
      select o.n, false, c.x, c.y, c.x, c.y, o.r from ops o cross join lateral (
        select round((o.op->>'x')::numeric, 4)::float8 x, round((o.op->>'y')::numeric, 4)::float8 y) c
        where o.shape = 'circle'
      union all
      select g.n, false, g.x, g.y, g.nx, g.ny, g.r from (
        select o.n, o.r, d.x, d.y, coalesce(lead(d.x) over w, d.x) nx, coalesce(lead(d.y) over w, d.y) ny
          from ops o cross join lateral jsonb_array_elements(
              case when o.shape = 'brush' then o.op->'points' else '[]'::jsonb end) with ordinality p(value, k)
            cross join lateral (select round((p.value->>0)::numeric, 4)::float8 x,
              round((p.value->>1)::numeric, 4)::float8 y) d
          window w as (partition by o.n order by p.k)) g),
    bounds as materialized (
      select n, min(least(ax, bx) - r) x0, max(greatest(ax, bx) + r) x1,
          min(least(ay, by_) - r) y0, max(greatest(ay, by_) + r) y1 from parts group by n),
    spots as materialized (
      select i.id, (i.x + (gx + 0.5) * i.w / m.across)::float8 px, (i.y + (gy + 0.5) * i.h / m.down)::float8 py
        from public.tabletop_items i
          cross join lateral (select greatest(1, ceil(i.w)::integer) across, greatest(1, ceil(i.h)::integer) down) m
          cross join lateral generate_series(0, m.across - 1) gx cross join lateral generate_series(0, m.down - 1) gy
        where i.campaign_id = s.campaign_id and i.scene_id = s.id and i.kind = 'token'),
    -- The last change that touches a spot decides.
    decided as (
      select p.id, p.px, p.py, max(q.n) n from spots p
        join bounds b on p.px >= b.x0 and p.px <= b.x1 and p.py >= b.y0 and p.py <= b.y1
        join parts q on q.n = b.n
        cross join lateral (select (q.bx - q.ax) ^ 2 + (q.by_ - q.ay) ^ 2 len) l
        cross join lateral (select case when q.box or l.len = 0 then 0 else least(1, greatest(0,
          ((p.px - q.ax) * (q.bx - q.ax) + (p.py - q.ay) * (q.by_ - q.ay)) / l.len)) end t) k
        where case when q.box then p.px >= q.ax and p.px < q.bx and p.py >= q.ay and p.py < q.by_
          else (p.px - q.ax - k.t * (q.bx - q.ax)) ^ 2 + (p.py - q.ay - k.t * (q.by_ - q.ay)) ^ 2 <= q.r ^ 2 end
        group by p.id, p.px, p.py)
    select array_agg(distinct p.id) from spots p
      left join decided d on d.id = p.id and d.px = p.px and d.py = p.py
      left join ops o on o.n = d.n
      where coalesce(o.mode, case when s.fog->>'base' = 'revealed' then 'reveal' else 'hide' end) = 'reveal'
        -- With lighting, what the party has already seen is uncovered too.
        or (coalesce((s.visibility->>'lighting')::boolean, false) and coalesce(s.visibility->'explored', '[]'::jsonb)
          @> to_jsonb((floor(p.py) * s.cols + floor(p.px))::integer))), '{}');
end;
$fn$;

-- How far from its line a door is drawn, towards the wall it closes (squares; down or right is positive). The
-- same rule as doorSits in src/features/tabletop/domain/geometry.ts.
create or replace function private.tabletop_door_sits(s public.tabletop_scenes, i public.tabletop_items)
returns numeric language plpgsql immutable set search_path = '' as $fn$
declare flat boolean := i.rotation % 180 = 0; near_side text; far_side text; passages boolean;
begin
  if s.map_kind <> 'generated' then return 0; end if;
  select r->>'id' into near_side from jsonb_array_elements(s.rooms) r, jsonb_array_elements(r->'rects') q
    where i.x - case when flat then 0 else 0.5 end >= (q->>0)::numeric
      and i.x - case when flat then 0 else 0.5 end < (q->>0)::numeric + (q->>2)::numeric
      and i.y - case when flat then 0.5 else 0 end >= (q->>1)::numeric
      and i.y - case when flat then 0.5 else 0 end < (q->>1)::numeric + (q->>3)::numeric limit 1;
  select r->>'id' into far_side from jsonb_array_elements(s.rooms) r, jsonb_array_elements(r->'rects') q
    where i.x + case when flat then 0 else 0.5 end >= (q->>0)::numeric
      and i.x + case when flat then 0 else 0.5 end < (q->>0)::numeric + (q->>2)::numeric
      and i.y + case when flat then 0.5 else 0 end >= (q->>1)::numeric
      and i.y + case when flat then 0.5 else 0 end < (q->>1)::numeric + (q->>3)::numeric limit 1;
  passages := exists (select 1 from jsonb_array_elements(s.rooms) r where r->>'id' like 'pass-%');
  if (near_side is null) <> (far_side is null) then
    return case when passages then 0.17 else 0.5 end * case when far_side is null then 1 else -1 end; end if;
  if (near_side like 'pass-%') <> (far_side like 'pass-%') then
    return 0.17 * case when far_side like 'pass-%' then 1 else -1 end; end if;
  return 0;
end;
$fn$;

-- A token that is given a creature the fight hides is hidden, new or not: the hidden side wins.
create or replace function private.tabletop_token_hidden() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if tg_op = 'UPDATE' and new.combatant_id is not distinct from old.combatant_id then return new; end if;
  if not new.hidden and exists (select 1 from public.encounter_combatants c
      where c.campaign_id = new.campaign_id and c.id = new.combatant_id and c.hidden) then
    new.hidden := true;
  end if;
  return new;
end;
$fn$;

-- What the map hides or shows, the fight does too, until it ends: tidying the map does not rewrite its summary.
-- Every move writes the whole token, so only a change of the switch or of the creature counts.
create or replace function private.tabletop_hidden_to_fight() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare c public.encounter_combatants; e public.encounters;
begin
  if tg_op = 'UPDATE' and new.hidden is not distinct from old.hidden
      and new.combatant_id is not distinct from old.combatant_id then return null; end if;
  update public.encounter_combatants x set hidden = new.hidden, revision = x.revision + 1
    where x.campaign_id = new.campaign_id and x.id = new.combatant_id and x.hidden is distinct from new.hidden
      and exists (select 1 from public.encounters r where r.campaign_id = x.campaign_id and r.id = x.encounter_id
        and r.status <> 'ended')
    returning * into c;
  if c.id is null then return null; end if;
  select * into e from public.encounters where campaign_id = c.campaign_id and id = c.encounter_id;
  if not c.hidden then
    perform private.combat_log(e, 'reveal', c, null, '{}'::jsonb, null, null, true);
  end if;
  perform private.combat_bump(e.id);
  return null;
end;
$fn$;

-- What the fight hides or shows, the map does too.
create or replace function private.fight_hidden_to_tabletop() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare touched uuid;
begin
  for touched in
    with changed as (
      update public.tabletop_items i set hidden = new.hidden, revision = i.revision + 1, updated_at = now()
        where i.campaign_id = new.campaign_id and i.combatant_id = new.id and i.hidden is distinct from new.hidden
        returning i.scene_id)
    select distinct scene_id from changed loop
    perform private.tabletop_bump(new.campaign_id, touched);
  end loop;
  return null;
end;
$fn$;

revoke all on function private.tabletop_uncovered_tokens(public.tabletop_scenes),
  private.tabletop_door_sits(public.tabletop_scenes, public.tabletop_items),
  private.tabletop_token_hidden(), private.tabletop_hidden_to_fight(), private.fight_hidden_to_tabletop()
  from public, anon, authenticated;

-- Before the triggers: nobody sees more or less than they did. Nothing is hidden or shown in between.
lock table public.encounter_combatants, public.tabletop_items in share row exclusive mode;
update public.tabletop_items i set hidden = true, revision = i.revision + 1, updated_at = now()
  from public.encounter_combatants c
  where c.campaign_id = i.campaign_id and c.id = i.combatant_id and c.hidden and not i.hidden;

drop trigger if exists token_starts_hidden on public.tabletop_items;
create trigger token_starts_hidden before insert or update of combatant_id on public.tabletop_items
  for each row when (new.combatant_id is not null) execute function private.tabletop_token_hidden();
drop trigger if exists hidden_to_fight on public.tabletop_items;
create trigger hidden_to_fight after insert or update of hidden, combatant_id on public.tabletop_items
  for each row when (new.combatant_id is not null) execute function private.tabletop_hidden_to_fight();
drop trigger if exists hidden_to_tabletop on public.encounter_combatants;
create trigger hidden_to_tabletop after update of hidden on public.encounter_combatants
  for each row when (old.hidden is distinct from new.hidden) execute function private.fight_hidden_to_tabletop();
$ddl$;
begin
  if to_regclass('pre.campaigns') is not null then
    if to_regprocedure('pre_admin.remap(text)') is null or to_regclass('pre.tabletop_items') is null
        or to_regprocedure('pre_private.tabletop_bump(uuid,uuid)') is null
        or to_regprocedure('pre_private.combat_bump(uuid)') is null then
      raise exception 'Incomplete PRE prerequisites for the map and the fight';
    end if;
    execute pre_admin.remap(ddl);
  end if;
  execute ddl;
end;
$migration$;

-- Changed from their current text: a patch already there is skipped, and a changed text raises.
do $patches$
declare env text; helper text; patch record; fn regprocedure; def text;
begin
  foreach env in array array['public', 'pre'] loop
    if to_regclass(env || '.campaigns') is null then continue; end if;
    helper := case env when 'pre' then 'pre_private' else 'private' end;
    for patch in select * from (values
      (env || '.get_tabletop(uuid,uuid,boolean)', '.tabletop_uncovered_tokens(',
        'and (i.combatant_id is null or (not c.hidden and e.status <> ''draft''))',
        'and (i.combatant_id is null or (not c.hidden and e.status <> ''draft''))' || chr(10)
          || '          -- RYT-280: a creature under the fog is not in the answer.' || chr(10)
          || '          and (i.kind <> ''token'' or ' || 'i.id = any((select ' || helper || '.tabletop_uncovered_tokens(s))::uuid[])' || chr(10)
          || '            or exists(select 1 from ' || env || '.characters own where own.id=k.cid' || chr(10)
          || '              and own.campaign_id=target_campaign and own.user_id=auth.uid() and own.is_active'
          || ' and not own.absent and own.archived_at is null))'),
      (env || '.get_tabletop(uuid,uuid,boolean)', '.tabletop_door_sits(',
        '''data'', case when i.kind = ''door'' then i.data - ''secret'' - ''rooms''',
        '''data'', case when i.kind = ''door'' then (i.data - ''secret'' - ''rooms'')' || chr(10)
          || '              || jsonb_build_object(''sits'', ' || helper || '.tabletop_door_sits(s, i))'),
      (env || '.change_tabletop_fog(uuid,uuid,jsonb,uuid)', '''restore''',
        'if jsonb_typeof(op) = ''object'' and op ? ''reset'' then',
        'if jsonb_typeof(op) = ''object'' and op ? ''restore'' then' || chr(10)
          || '    -- RYT-281: the fog as it was, for the DM''s undo.' || chr(10)
          || '    if not ' || helper || '.tabletop_keys_ok(op, array[''restore''])' || chr(10)
          || '        or not ' || helper || '.tabletop_keys_ok(op->''restore'', array[''base'', ''ops''])' || chr(10)
          || '        or coalesce(op->''restore''->>''base'', '''') not in (''hidden'', ''revealed'')' || chr(10)
          || '        or jsonb_typeof(op->''restore''->''ops'') is distinct from ''array'' then' || chr(10)
          || '      raise exception ''Invalid request'' using errcode = ''22023''; end if;' || chr(10)
          || '    if jsonb_array_length(op->''restore''->''ops'') > 500 then' || chr(10)
          || '      raise exception ''Fog is full'' using errcode = ''22023''; end if;' || chr(10)
          || '    select jsonb_build_object(''base'', op->''restore''->>''base'', ''ops'', coalesce(jsonb_agg(' || chr(10)
          || '        case when o.value->>''shape'' = ''rects'' and o.value->>''mode'' in (''reveal'', ''hide'')' || chr(10)
          || '            and ' || helper || '.tabletop_keys_ok(o.value, array[''mode'', ''shape'', ''rects''])' || chr(10)
          || '            and ' || helper || '.tabletop_rects_ok(o.value->''rects'', 400) then o.value' || chr(10)
          || '          else ' || helper || '.tabletop_fog_op(s, o.value) end order by o.n), ''[]''::jsonb))' || chr(10)
          || '      into new_fog from jsonb_array_elements(op->''restore''->''ops'') with ordinality o(value, n);' || chr(10)
          || '    update ' || env || '.tabletop_scenes set fog = new_fog, revision = revision + 1, updated_at = now()'
          || ' where id = s.id;' || chr(10)
          || '  elsif jsonb_typeof(op) = ''object'' and op ? ''reset'' then'),
      (env || '.set_tabletop_live(uuid,jsonb,uuid)', '''minis''',
        '''base_mm'', ''fine'', ''flip''])',
        '''base_mm'', ''fine'', ''flip'', ''minis''])' || chr(10)
          || '          or (screen ? ''minis'' and coalesce(screen->>''minis'', '''') not in (''none'', ''party'', ''all''))')
      ) x(signature, done, anchor, replacement) loop
      fn := to_regprocedure(patch.signature);
      if fn is null then raise exception '% missing', patch.signature; end if;
      def := pg_get_functiondef(fn);
      if strpos(def, patch.done) > 0 then continue; end if;
      if (length(def) - length(replace(def, patch.anchor, ''))) / length(patch.anchor) <> 1 then
        raise exception '% changed: one anchor expected', patch.signature; end if;
      -- The text that goes in reads the token's character as k.cid.
      if strpos(patch.replacement, 'k.cid') > 0 and strpos(def, ' cid) k') = 0 then
        raise exception '% changed: k.cid expected', patch.signature; end if;
      execute replace(def, patch.anchor, patch.replacement);
    end loop;
  end loop;
end;
$patches$;
