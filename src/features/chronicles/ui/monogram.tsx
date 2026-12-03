import { factionSlot, initials, type Person } from '../domain/chronicle'

/** The person's mark: their shape in their faction's colour, with two letters. Decorative. */
export function Monogram({ person, large }: { person: Person; large?: boolean }) {
  return (
    <span
      className={`chr-mono chr-shape-${person.shape}${large ? ' is-large' : ''}`}
      data-faction={factionSlot(person.faction)}
      aria-hidden="true"
    >
      {initials(person.name)}
    </span>
  )
}
