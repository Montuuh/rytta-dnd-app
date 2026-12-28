import type { TabletopAction } from '../data/repository'
import type { Fog, Item, ItemPatch, Live, LivePatch, Scene } from './model'

// RYT-281: what puts the map back as it was before a write. Worked out from the view the DM was looking
// at, before the write is sent; the server stores nothing extra.

export interface UndoSource {
  scene: Pick<Scene, 'id' | 'fog'>
  items: readonly Item[]
  live: Pick<Live, 'scene_id' | 'view_x' | 'view_y' | 'ambience' | 'track_id' | 'playing'>
}

/** Everything an item was, under its own id: what brings it back after it is removed. */
export const wholeItem = (item: Item): ItemPatch => ({
  id: item.id,
  kind: item.kind,
  x: item.x,
  y: item.y,
  w: item.w,
  h: item.h,
  rotation: item.rotation,
  label: item.label,
  hidden: Boolean(item.hidden),
  locked: Boolean(item.locked),
  combatant_id: item.combatant_id,
  character_id: item.character_id,
  data: item.data as Record<string, unknown>,
  ...('secret' in item && item.secret ? { secret: item.secret } : {}),
})

/** New items get their id here, so the same write can be taken back. */
export const withIds = (items: readonly ItemPatch[]) =>
  items.map((item) => (item.id ? item : { ...item, id: crypto.randomUUID() }))

const restoreFog = (sceneId: string, fog: Fog): TabletopAction => ({
  kind: 'fog',
  sceneId,
  op: { restore: { base: fog.base, ops: fog.ops } },
})

/** What the table shows is taken back; a ping, a sound, the volume or the setup is not. */
const liveKeys = ['scene_id', 'view_x', 'view_y'] as const

function inverse(action: TabletopAction, { scene, items, live }: UndoSource): TabletopAction[] {
  switch (action.kind) {
    case 'putItems': {
      const known = new Map(items.map((item) => [item.id, item]))
      const back: ItemPatch[] = []
      const added: string[] = []
      for (const patch of action.items) {
        const was = patch.id ? known.get(patch.id) : undefined
        if (!was) {
          if (patch.id) added.push(patch.id)
          continue
        }
        const whole = wholeItem(was) as Record<string, unknown>
        const keys = Object.keys(patch).filter((key) => key !== 'id' && key !== 'kind')
        if (!keys.length) continue
        // An item without secret text goes back to none.
        const value = (key: string) => (key === 'secret' ? (whole.secret ?? {}) : whole[key])
        back.push({ id: was.id, ...Object.fromEntries(keys.map((key) => [key, value(key)])) })
      }
      return [
        ...(back.length
          ? [{ kind: 'putItems' as const, sceneId: action.sceneId, items: back }]
          : []),
        ...(added.length
          ? [{ kind: 'deleteItems' as const, sceneId: action.sceneId, ids: added }]
          : []),
      ]
    }
    case 'deleteItems': {
      const gone = new Set(action.ids)
      const back = items.filter((item) => gone.has(item.id)).map(wholeItem)
      return back.length ? [{ kind: 'putItems', sceneId: action.sceneId, items: back }] : []
    }
    case 'fog':
      return [restoreFog(action.sceneId, scene.fog)]
    case 'live': {
      const patch: Record<string, unknown> = {}
      for (const key of liveKeys) if (key in action.patch) patch[key] = live[key]
      return Object.keys(patch).length ? [{ kind: 'live', patch: patch as LivePatch }] : []
    }
    case 'fireEvent': {
      if (action.reset) return []
      const event = items.find((item) => item.id === action.itemId)
      const actions = event?.kind === 'event' ? event.secret?.actions : undefined
      // Hidden things an ambush may have shown go back out of sight, wherever they are.
      const hidden = actions?.show_hidden
        ? items.filter((i) => i.hidden && (i.kind === 'token' || i.kind === 'prop'))
        : []
      return [
        {
          kind: 'putItems',
          sceneId: scene.id,
          items: [
            { id: action.itemId, data: { fired: false } },
            ...hidden.map(({ id }) => ({ id, hidden: true })),
          ],
        },
        ...(actions?.reveal_room || actions?.reveal_radius
          ? [restoreFog(scene.id, scene.fog)]
          : []),
        ...(actions?.ambience
          ? [
              {
                kind: 'live' as const,
                patch: { ambience: live.ambience, playing: live.playing },
              },
            ]
          : []),
      ]
    }
    default:
      return []
  }
}

/**
 * The writes that take a list of writes back, last one first. Fog is put back once, whole, so several
 * reveals of one action return in one write.
 */
export function undoOf(actions: readonly TabletopAction[], source: UndoSource): TabletopAction[] {
  const back = [...actions].reverse().flatMap((action) => inverse(action, source))
  const lastFog = back.findLastIndex((action) => action.kind === 'fog')
  return back.filter((action, i) => action.kind !== 'fog' || i === lastFog)
}
