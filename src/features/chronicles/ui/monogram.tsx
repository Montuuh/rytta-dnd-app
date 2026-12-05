import { usePicture } from '@/shared/ui/use-picture'
import { usePictureUrl } from '../album-api'
import { factionSlot, initials, type Person } from '../domain/chronicle'

/**
 * The person's mark: their shape in their faction's colour, with two letters, or (RYT-009) their
 * portrait clipped to that shape. Decorative: the name beside it says who it is.
 */
export function Monogram({ person, large }: { person: Person; large?: boolean }) {
  const portrait = person.portrait && !person.portrait.removed ? person.portrait : null
  const url = usePictureUrl(portrait?.thumb_path ?? null)
  const { src, onError } = usePicture(url.data)
  return (
    <span
      className={`chr-mono chr-shape-${person.shape}${large ? ' is-large' : ''}${src ? ' has-portrait' : ''}`}
      data-faction={factionSlot(person.faction)}
      aria-hidden="true"
    >
      {src ? <img src={src} alt="" onError={onError} draggable={false} /> : initials(person.name)}
    </span>
  )
}
