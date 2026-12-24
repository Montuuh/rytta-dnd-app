import type { Combatant, CombatState } from '@/features/combat'

export type NowPerson = {
  id: string
  name: string
  turn: 'now' | 'next' | null
  /** Only the DM knows it is there. */
  hidden: boolean
  conditions: readonly NonNullable<Combatant['conditions']>[number][]
  exhaustion: number
  /** The spell they hold. */
  concentration: string | null
  face: Pick<Combatant, 'kind' | 'side' | 'image_path' | 'srd_id' | 'class_key' | 'defeated'>
}

/**
 * What is going on in the fight: whoever has the turn, with or without anything on them, and then
 * everybody who has something, in the order they will act. While the fight shows its table view the
 * tablet may be in sight of the Players: hidden creatures are left out, and whoever goes by another
 * name goes by it here, without the face that would give them away. A character has nothing on them
 * unless their Player shares it, as the server answers a table.
 */
export function goingOn(
  state: Pick<CombatState, 'encounter' | 'combatants'> | undefined,
  { tableView }: { tableView: boolean },
): NowPerson[] {
  if (state?.encounter?.status !== 'active') return []
  const all = state.combatants.filter((one) => !(tableView && one.hidden))
  const acting = all.findIndex((one) => one.is_active)
  const order = acting < 0 ? all : [...all.slice(acting), ...all.slice(0, acting)]
  const next = acting < 0 ? undefined : order.slice(1).find((one) => one.in_turn_order)
  return order
    .map((one): NowPerson => {
      const masked = tableView && Boolean(one.public_name)
      const kept = tableView && one.kind === 'character' && (masked || one.shares_live !== true)
      return {
        id: one.id,
        name: masked ? one.public_name! : one.name,
        turn: one.is_active ? 'now' : one === next ? 'next' : null,
        hidden: one.hidden === true,
        conditions: kept ? [] : (one.conditions ?? []),
        exhaustion: kept ? 0 : (one.exhaustion ?? 0),
        concentration: (!kept && one.concentration?.trim()) || null,
        face: {
          kind: one.kind,
          side: one.side,
          defeated: one.defeated,
          image_path: masked ? undefined : one.image_path,
          srd_id: tableView ? undefined : one.srd_id,
          class_key: masked ? undefined : one.class_key,
        },
      }
    })
    .filter(
      ({ turn, face, conditions, exhaustion, concentration }) =>
        turn === 'now' ||
        (!face.defeated && (conditions.length > 0 || exhaustion > 0 || concentration !== null)),
    )
}
