import { useState, type ReactNode } from 'react'
import { Button } from '@mantine/core'
import { Pin, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import type { CheatPin } from '@/shared/api/cheat-functions'
import { openSearch } from '@/features/search'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'
import type { PaperPlace } from '../data/papers'
import { pinKey, pinRows, samePin } from '../domain/pins'
import { HouseMark } from './line'
import { leaveCheatSheet, leaveWhole, readRule } from './open-sheet'
import { Waiting } from './sheet-parts'
import { sheetStore } from './store'
import { usePin } from './use-pin'
import { usePinned, type PinnedThing } from './use-pinned'

/** A link of the sheet: the sheet and what is over it give their history entries back first. */
function Away({ to, children }: { to: string; children: ReactNode }) {
  const navigate = useNavigate()
  return (
    <Link
      to={to}
      className="chs-line chs-pin-main"
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        leaveCheatSheet()
        void afterOverlayEntriesSettle().then(() => navigate(to))
      }}
    >
      {children}
    </Link>
  )
}

function PinnedRow({
  pin,
  pinned,
  thing: { label, name, line, to, state },
  onSet,
}: {
  pin: CheatPin
  pinned: boolean
  thing: PinnedThing
  onSet: (pinned: boolean) => void
}) {
  const { t } = useTranslation()
  const words = (
    <>
      <span className="chs-kind">{label}</span>{' '}
      <span className="chs-pin-text">
        <b className="user-copy">{name}</b>
        {!pinned ? null : state === 'gone' ? (
          <span>{t('cheat.mine.gone')}</span>
        ) : line === undefined ? (
          <Skeleton className="chs-pin-waiting" />
        ) : (
          (line || pin.kind === 'rule') && (
            <span className="user-copy">
              {line}
              {pin.kind === 'rule' && <HouseMark entry={pin.ref} />}
            </span>
          )
        )}
      </span>
    </>
  )
  /** Where focus comes back to from the whole rule. */
  const from = `pin:${pin.ref}`
  return (
    <li className="chs-pin" data-off={!pinned || state === 'gone' || undefined}>
      {!pinned || state === 'gone' ? (
        <div className="chs-line chs-pin-main">{words}</div>
      ) : to ? (
        <Away to={to}>{words}</Away>
      ) : (
        <button
          type="button"
          className="chs-line chs-pin-main"
          data-line={from}
          onClick={() => readRule({ entry: pin.ref, line: from })}
        >
          {words}
        </button>
      )}
      <Button
        variant="subtle"
        className="chs-pin-set"
        data-pinned={pinned ? '' : undefined}
        aria-label={t(pinned ? 'cheat.mine.unpin' : 'cheat.mine.undoNamed', { name })}
        title={pinned ? t('cheat.mine.unpin', { name }) : undefined}
        onClick={() => onSet(!pinned)}
      >
        {pinned ? <Pin size={20} aria-hidden="true" /> : t('cheat.mine.undo')}
      </Button>
    </li>
  )
}

/** What the DM has at hand (D8): each thing with its name of now and a line of what it is. */
export function Pins({
  place,
  pins,
  active,
}: {
  place: PaperPlace
  /** Undefined while they are on their way. */
  pins: readonly CheatPin[] | undefined
  active: boolean
}) {
  const { t } = useTranslation()
  const set = usePin(place)
  const [shown, setShown] = useState<readonly CheatPin[]>([])
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set())
  const rows = pinRows(shown, pins ?? [], taken)
  // Kept as drawn while the leaf is in sight; the next time it is read it starts from what is there.
  if (
    active &&
    (rows.length !== shown.length || rows.some(({ pin }, at) => !samePin(pin, shown[at]!)))
  )
    setShown(rows.map(({ pin }) => pin))
  if (!active && (shown.length > 0 || taken.size > 0)) {
    setShown([])
    setTaken(new Set())
  }
  const thingOf = usePinned(place, pins ?? [], active)
  const change = (pin: CheatPin, pinned: boolean) => {
    // Once taken off it is remembered, also when it is put back: until that is done, and if it
    // fails, its row is still there to try again.
    if (!pinned) setTaken((last) => new Set(last).add(pinKey(pin)))
    set(pin, pinned)
  }
  if (!pins) return active ? <Waiting /> : null
  return (
    <section className="chs-section chs-pins">
      <h3 className="visually-hidden">{t('cheat.mine.pins')}</h3>
      <ul>
        {rows.map(({ pin, pinned }) => (
          <PinnedRow
            key={pinKey(pin)}
            pin={pin}
            pinned={pinned}
            thing={thingOf(pin)}
            onSet={(next) => change(pin, next)}
          />
        ))}
      </ul>
      <Button
        variant="subtle"
        className="chs-pin-more"
        leftSection={<Plus size={18} aria-hidden="true" />}
        onClick={() => {
          // At the side of the fight it stays, and whole it goes back there; over the page it leaves
          // its place to the search.
          leaveWhole()
          if (sheetStore.get().shape !== 'beside') sheetStore.close()
          openSearch()
        }}
      >
        {t('cheat.mine.pinMore')}
      </Button>
    </section>
  )
}
