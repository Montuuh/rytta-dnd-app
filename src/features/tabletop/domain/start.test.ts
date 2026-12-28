import { describe, expect, it } from 'vitest'
import type { Item, Scene, TabletopView } from './model'
import { startOnTable } from './start'

const id = (n: number) => `a0000000-0000-4000-8000-00000000000${n}`
const scene = {
  id: id(1),
  cols: 40,
  rows: 30,
  recipe: null,
  rooms: [
    { id: 'pass-1', rects: [[0, 5, 6, 1]] },
    { id: 'r1', rects: [[6, 3, 6, 6]] },
    { id: 'r2', rects: [[20, 3, 6, 6]] },
  ],
  fog: { base: 'hidden', ops: [] },
} as unknown as Scene
const token = (n: number, extra: Partial<Item>) =>
  ({
    id: id(n),
    kind: 'token',
    x: 7,
    y: 4,
    w: 1,
    h: 1,
    combatant_id: null,
    character_id: null,
    data: {},
    ...extra,
  }) as Item
const view = (items: Item[], live = {}) =>
  ({
    scene,
    items,
    live: { scene_id: null, view_x: null, view_y: null, screen: {}, ...live },
  }) as unknown as TabletopView & { scene: Scene }
const arin = {
  id: id(5),
  name: 'Arin',
  kind: 'character',
  side: 'party',
  character_id: id(6),
} as const
const goblin = { id: id(7), name: 'Goblin', kind: 'npc', side: 'enemy' } as const

describe('starting a fight with its map', () => {
  it('brings the scene, puts the party at the way in and counts who is not placed', () => {
    const { acts, undo, unplaced } = startOnTable(view([]), [arin, goblin])
    expect(unplaced).toBe(1)
    expect(acts.map((a) => a.kind)).toEqual(['putItems', 'live'])
    const put = acts[0] as Extract<(typeof acts)[number], { kind: 'putItems' }>
    expect(put.items).toHaveLength(1)
    expect(put.items[0]).toMatchObject({ combatant_id: arin.id, character_id: arin.character_id })
    expect(put.items[0]!.y).toBe(5)
    expect(undo).toEqual([
      { kind: 'live', patch: { scene_id: null, view_x: null, view_y: null } },
      { kind: 'deleteItems', sceneId: scene.id, ids: [put.items[0]!.id] },
    ])
  })

  it('joins the token that already stands there instead of adding another', () => {
    const { acts, unplaced } = startOnTable(
      view([token(2, { character_id: id(6) }), token(3, { combatant_id: goblin.id })], {
        scene_id: scene.id,
      }),
      [arin, goblin],
    )
    expect(unplaced).toBe(0)
    expect(acts).toEqual([
      { kind: 'putItems', sceneId: scene.id, items: [{ id: id(2), combatant_id: arin.id }] },
    ])
  })

  it('changes nothing when everything is already in place', () => {
    const items = [token(2, { combatant_id: arin.id }), token(3, { combatant_id: goblin.id })]
    const { acts, undo } = startOnTable(view(items, { scene_id: scene.id }), [arin, goblin])
    expect(acts).toEqual([])
    expect(undo).toEqual([])
  })

  it('frames what the DM prepared, inside the map', () => {
    const screen = { diagonal_in: 43, px_w: 1920, px_h: 1080, base_mm: 25.4 }
    const { acts } = startOnTable(view([], { screen }), [], [39, 29])
    expect(acts).toEqual([
      { kind: 'live', patch: { scene_id: scene.id, view_x: 21.5, view_y: 19.5 } },
    ])
  })
})
