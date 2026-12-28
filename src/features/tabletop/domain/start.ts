import type { TabletopAction } from '../data/repository'
import { fromSetup, squaresThatFit } from './calibration'
import { placeFrame, type Point } from './geometry'
import type { ItemPatch, Scene, TabletopView } from './model'
import { entrancePoint, placeTokens } from './placement'
import { undoOf, withIds } from './undo'

/** What the map needs to know of whoever fights. */
interface Fighter {
  id: string
  name: string
  kind: 'character' | 'npc' | 'lair'
  side: 'party' | 'ally' | 'enemy'
  character_id?: string
  hidden?: boolean
}

/**
 * RYT-282: starting a fight brings its map. The party's tokens join the fight where they stand, those
 * without one come in together by the entrance, and the scene goes to the table. Enemies are never placed
 * by themselves: where they wait is the DM's to say, so the ones missing are only counted.
 */
export function startOnTable(
  view: Pick<TabletopView, 'items' | 'live'> & { scene: Scene },
  fighters: readonly Fighter[],
  prepared: Point | null = null,
) {
  const { scene, items, live } = view
  const tokens = items.filter((item) => item.kind === 'token')
  const placed = new Set(tokens.map((item) => item.combatant_id))
  const patches: ItemPatch[] = []
  const coming: Fighter[] = []
  let unplaced = 0
  for (const fighter of fighters) {
    if (fighter.kind === 'lair' || placed.has(fighter.id)) continue
    const stands = fighter.character_id
      ? tokens.find((item) => item.character_id === fighter.character_id)
      : undefined
    if (stands) patches.push({ id: stands.id, combatant_id: fighter.id })
    else if (fighter.kind === 'character') coming.push(fighter)
    else unplaced++
  }
  // Beside those of the party already there, or at the way in.
  const friends = tokens.filter((item) => item.character_id)
  const at: Point = friends.length
    ? [
        friends.reduce((sum, item) => sum + item.x + item.w / 2, 0) / friends.length,
        friends.reduce((sum, item) => sum + item.y + item.h / 2, 0) / friends.length,
      ]
    : entrancePoint(scene, items)
  const spots = placeTokens({ scene, items, at, sizes: coming.map(() => 1) })
  coming.forEach((fighter, i) => {
    const spot = spots[i]
    if (!spot) return void unplaced++
    patches.push({
      kind: 'token',
      x: spot[0],
      y: spot[1],
      w: 1,
      h: 1,
      label: fighter.name.slice(0, 80),
      hidden: Boolean(fighter.hidden),
      combatant_id: fighter.id,
      character_id: fighter.character_id,
      data: { size: 'medium' },
    })
  })
  const acts: TabletopAction[] = []
  if (patches.length) acts.push({ kind: 'putItems', sceneId: scene.id, items: withIds(patches) })
  if (live.scene_id !== scene.id) {
    const setup = fromSetup(live.screen)
    const middle = prepared ?? at
    const [x, y] = setup
      ? placeFrame(middle, squaresThatFit(setup), scene)
      : [scene.cols / 2, scene.rows / 2]
    acts.push({ kind: 'live', patch: { scene_id: scene.id, view_x: x, view_y: y } })
  }
  return { acts, undo: undoOf(acts, view), unplaced }
}
