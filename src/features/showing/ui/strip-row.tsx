import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Drawer } from '@/shared/ui/overlays'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import { stay, useTopLayerKeys } from '@/shared/ui/top-layer-keys'
import { usePhone, useWide } from '@/shared/ui/use-viewport'
import { useShownUrl } from '../api'
import { stripSays } from '../domain/shared-view'
import { playerName, type StripItem, type StripView } from '../domain/words'
import { Face } from './faces'
import { Thumb } from './send-sheet'
import { OpenCount, Stop } from './stop'
import { useStill } from './use-still'
import { useTight } from './use-tight'
import './show-strip.css'

function useItemName() {
  const { t } = useTranslation()
  return (item: StripItem) => {
    const what = item.label ?? t(`showing.kind.${item.kind}`)
    const [first, ...rest] = item.people
    if (!item.some || !first) return what
    // The faces have the names; twice they leave no room for what it is.
    return rest.length > 0
      ? t('showing.onlySome', { what, count: item.people.length })
      : t('showing.onlyTo', { what, names: playerName(first.player, t('next.player')) })
  }
}

function ItemThumb({ item: { show } }: { item: StripItem }) {
  const { picture, content } = show
  const link = useShownUrl(picture ? (picture.thumb_path ?? picture.full_path) : null)
  return <Thumb content={content} src={link.data ?? null} />
}

/** A name, and whether they have opened it. */
function Seen({ campaignId, item }: { campaignId: string; item: StripItem }) {
  const { t } = useTranslation()
  if (item.tableOnly) return <p className="show-on-table">{t('showing.onTable')}</p>
  return (
    <ul className="show-seen">
      {item.people.map(({ player, open }) => (
        <li key={player.user_id} data-open={open || undefined}>
          <Face campaignId={campaignId} player={player} mark={open ? 'open' : 'waiting'} />
          <span className="show-seen-words">
            <b className="user-copy">{playerName(player, t('next.player'))}</b>
            <span>{t(open ? 'showing.opened' : 'showing.waiting')}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * What is being shown and how to stop it. On the screens of a fight, which the table may be looking at,
 * it says that something is, and nothing that changes with what it is (`stripSays`).
 */
export function StripRow({
  campaignId,
  view,
  onStopped,
}: {
  campaignId: string
  view: Exclude<StripView, { kind: 'none' }>
  /** `last`: nothing else is being shown. */
  onStopped: (last: boolean) => void
}) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const phone = usePhone()
  const wide = useWide()
  const tight = useTight()
  const nameOf = useItemName()
  const [open, setOpen] = useState(false)
  const look = useRef<HTMLButtonElement>(null)
  // It goes from under the finger that stopped it, and the page moves up.
  useLayoutEffect(() => () => ignoreSecondTap(), [])

  const items = view.kind === 'one' ? [view.item] : view.items
  const says = stripSays(pathname, view)
  const one = says.kind === 'one' ? says.item : null
  const still = useStill(items.map(({ show }) => show.id).join())
  // Beside the title where they fit; on a phone they are under this row and leave with the page, so
  // what stays says how many, and who is behind "Ver".
  const beside = !phone && !tight && (one?.people.length ?? 0) <= (wide ? 4 : 3)
  const counted = one !== null && !one.tableOnly && !beside
  const behind = one === null || counted

  const words = (
    <span className="show-strip-words">
      {one ? (
        <>
          <em>
            {t('showing.showing')}
            {counted && <OpenCount people={one.people} />}
          </em>
          <b className="user-copy">{nameOf(one)}</b>
        </>
      ) : (
        <b>
          {says.kind === 'several'
            ? t('showing.showingMany', { count: says.items.length })
            : t('showing.something')}
        </b>
      )}
    </span>
  )
  const [only, ...rest] = items
  return (
    <section
      className="show-strip"
      data-tight={tight || undefined}
      aria-label={t('showing.showing')}
    >
      {one && !counted && <ItemThumb item={one} />}
      {behind ? (
        <button
          ref={look}
          type="button"
          className="show-strip-look"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          {words}
          <span className="show-strip-see">{t('showing.look')}</span>
        </button>
      ) : (
        words
      )}
      {one && !behind && !phone && !tight && <Seen campaignId={campaignId} item={one} />}
      {only && rest.length === 0 ? (
        <Stop
          key={only.show.id}
          campaignId={campaignId}
          show={only.show}
          still={still}
          onStopped={() => onStopped(true)}
        />
      ) : (
        // With several, the same button as with one: which of them is asked behind it.
        says.kind === 'something' && (
          <div className="show-stop">
            <span className="show-problem" role="alert" />
            <Button variant="default" onClick={() => !still() && setOpen(true)}>
              {t('showing.stop')}
            </Button>
          </div>
        )
      )}
      {open && (
        <StripSheet
          campaignId={campaignId}
          items={items}
          onClose={() => {
            setOpen(false)
            focusWhenReady(() => look.current, { preventScroll: true })
          }}
          onStopped={onStopped}
        />
      )}
    </section>
  )
}

function StripSheet({
  campaignId,
  items,
  onClose,
  onStopped,
}: {
  campaignId: string
  items: StripItem[]
  onClose: () => void
  onStopped: (last: boolean) => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const nameOf = useItemName()
  const list = useRef<HTMLUListElement>(null)
  const still = useStill(items.map(({ show }) => show.id).join())
  useTopLayerKeys(true, onClose, stay)
  useLayoutEffect(() => {
    ignoreSecondTap()
    return () => ignoreSecondTap()
  }, [])
  return (
    <Drawer
      opened
      onClose={onClose}
      closeOnEscape={false}
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 440}
      zIndex={460}
      title={t('showing.showing')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ content: 'show-sheet', title: 'show-sheet-title', body: 'show-sheet-body' }}
    >
      <ul className="show-live" ref={list}>
        {items.map((item) => (
          <li key={item.show.id}>
            <div className="show-live-what">
              <ItemThumb item={item} />
              <b className="user-copy">{nameOf(item)}</b>
            </div>
            <Seen campaignId={campaignId} item={item} />
            <Stop
              campaignId={campaignId}
              show={item.show}
              still={still}
              name={items.length > 1 ? nameOf(item) : undefined}
              onStopped={() => {
                const last = items.length === 1
                onStopped(last)
                if (!last)
                  focusWhenReady(() => list.current?.querySelector<HTMLElement>('button'), {
                    preventScroll: true,
                    leaving: null,
                  })
              }}
            />
          </li>
        ))}
      </ul>
    </Drawer>
  )
}

/** The faces of a phone, under the row and away with the page. */
export function StripFaces({ campaignId, item }: { campaignId: string; item: StripItem }) {
  return (
    <div className="show-strip-faces">
      <Seen campaignId={campaignId} item={item} />
    </div>
  )
}
