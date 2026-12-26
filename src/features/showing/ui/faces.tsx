import { PersonFace } from '@/features/next-session'
import type { ShowPlayer } from '../domain/shows'
import './faces.css'

/** A Player's face with a mark: a tick, or an empty ring. The word beside it says what it means. */
export function Face({
  campaignId,
  player: { character, name },
  mark,
}: {
  campaignId: string
  player: ShowPlayer
  mark: 'chosen' | 'left' | 'absent' | 'open' | 'waiting'
}) {
  const ticked = mark === 'chosen' || mark === 'open'
  return (
    <span className="show-face" data-mark={mark} aria-hidden="true">
      <PersonFace
        campaignId={campaignId}
        person={{ character, name, answer: ticked ? 'yes' : null }}
      />
    </span>
  )
}
