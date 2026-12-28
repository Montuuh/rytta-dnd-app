import { describe, expect, it } from 'vitest'
import type { TabletopAction } from '../data/repository'
import type { Item } from './model'
import { undoOf, withIds, type UndoSource } from './undo'

const scene = 'a0000000-0000-4000-8000-000000000001'
const item = (id: string, extra: Partial<Item> = {}): Item =>
  ({
    id,
    kind: 'token',
    x: 2,
    y: 3,
    w: 1,
    h: 1,
    rotation: 0,
    label: 'Goblin',
    combatant_id: null,
    character_id: null,
    hidden: false,
    locked: false,
    data: { size: 'small' },
    ...extra,
  }) as Item
const source = (items: Item[] = []): UndoSource => ({
  scene: { id: scene, fog: { base: 'hidden', ops: [] } },
  items,
  live: {
    scene_id: null,
    view_x: null,
    view_y: 4,
    ambience: 'cave',
    track_id: null,
    playing: true,
  },
})

describe('taking a write back', () => {
  it('puts back only what a change touched', () => {
    const act: TabletopAction = {
      kind: 'putItems',
      sceneId: scene,
      items: [{ id: 'a', x: 9, y: 9 }],
    }
    expect(undoOf([act], source([item('a')]))).toEqual([
      { kind: 'putItems', sceneId: scene, items: [{ id: 'a', x: 2, y: 3 }] },
    ])
  })

  it('removes what was placed and brings back what was removed, under its own id', () => {
    const [placed] = withIds([{ kind: 'token', x: 1, y: 1 }])
    expect(
      undoOf([{ kind: 'putItems', sceneId: scene, items: [placed!] }], source([item('a')])),
    ).toEqual([{ kind: 'deleteItems', sceneId: scene, ids: [placed!.id] }])
    const note = item('n', { kind: 'note', data: {}, secret: { text: 'Trap' } } as Partial<Item>)
    const [back] = undoOf(
      [{ kind: 'deleteItems', sceneId: scene, ids: ['n'] }],
      source([item('a'), note]),
    )
    expect(back).toMatchObject({
      kind: 'putItems',
      items: [{ id: 'n', kind: 'note', x: 2, secret: { text: 'Trap' } }],
    })
  })

  it('closes the door and covers both rooms again in one fog write', () => {
    const door = item('d', {
      kind: 'door',
      data: { state: 'closed', secret: true },
    } as Partial<Item>)
    const reveal = (room: string): TabletopAction => ({
      kind: 'fog',
      sceneId: scene,
      op: { mode: 'reveal', shape: 'room', room },
    })
    const back = undoOf(
      [
        {
          kind: 'putItems',
          sceneId: scene,
          items: [{ id: 'd', data: { state: 'open', secret: false } }],
        },
        reveal('r1'),
        reveal('r2'),
      ],
      source([door]),
    )
    expect(back).toEqual([
      { kind: 'fog', sceneId: scene, op: { restore: { base: 'hidden', ops: [] } } },
      {
        kind: 'putItems',
        sceneId: scene,
        items: [{ id: 'd', data: { state: 'closed', secret: true } }],
      },
    ])
  })

  it('puts back what the table showed, and leaves sounds and pings alone', () => {
    expect(
      undoOf([{ kind: 'live', patch: { scene_id: scene, view_x: 5, view_y: 5 } }], source()),
    ).toEqual([{ kind: 'live', patch: { scene_id: null, view_x: null, view_y: 4 } }])
    expect(undoOf([{ kind: 'live', patch: { ping: { x: 1, y: 1 } } }], source())).toEqual([])
    expect(undoOf([{ kind: 'live', patch: { sound: 'gong' } }], source())).toEqual([])
  })

  it('rearms an ambush: its creatures hide, the room closes and the sound returns', () => {
    const event = item('e', {
      kind: 'event',
      data: { fired: false },
      secret: { actions: { reveal_room: 'r1', show_hidden: true, ambience: 'storm' } },
    } as Partial<Item>)
    const back = undoOf(
      [{ kind: 'fireEvent', itemId: 'e', reset: false, withCard: true }],
      source([event, item('w', { hidden: true }), item('a')]),
    )
    expect(back).toEqual([
      {
        kind: 'putItems',
        sceneId: scene,
        items: [
          { id: 'e', data: { fired: false } },
          { id: 'w', hidden: true },
        ],
      },
      { kind: 'fog', sceneId: scene, op: { restore: { base: 'hidden', ops: [] } } },
      { kind: 'live', patch: { ambience: 'cave', playing: true } },
    ])
  })
})
