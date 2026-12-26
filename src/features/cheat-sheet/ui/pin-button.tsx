import { Button } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Pin } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Pinnable, PinLook } from '@/shared/ui/pin-slot-context'
import { ownSheetQuery } from '../api'
import type { PaperPlace } from '../data/papers'
import { pinOf, samePin } from '../domain/pins'
import { usePin } from './use-pin'
import './pin.css'

/** "Fijar", the same wherever something can be pinned, and "Fijado" when it already is. */
export function PinButton({
  place,
  what: { kind, id, name, also },
  look,
}: {
  place: PaperPlace
  what: Pinnable
  look: PinLook
}) {
  const { t } = useTranslation()
  const { data } = useQuery(ownSheetQuery(place))
  const set = usePin(place)
  const pin = pinOf(kind, id, name)
  if (!pin || data === null) return null
  // Until it is known, pinning what is already there changes nothing.
  const pinned = data?.pins.find(
    (one) => samePin(one, pin) || (also !== undefined && samePin(one, { kind, ref: also })),
  )
  return (
    <Button
      variant="subtle"
      className="pin-button"
      data-look={look}
      data-pinned={pinned ? '' : undefined}
      aria-label={t(pinned ? 'cheat.pin.removeNamed' : 'cheat.pin.addNamed', { name })}
      title={look === 'mark' ? t(pinned ? 'cheat.pin.added' : 'cheat.pin.add') : undefined}
      onClick={() => set(pinned ?? pin, !pinned)}
    >
      <Pin size={18} aria-hidden="true" />
      {look === 'word' && (
        <span className="pin-word">{t(pinned ? 'cheat.pin.added' : 'cheat.pin.add')}</span>
      )}
    </Button>
  )
}
