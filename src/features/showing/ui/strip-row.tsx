import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@mantine/core'
import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Drawer } from '@/shared/ui/overlays'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import { stay, useTopLayerKeys } from '@/shared/ui/top-layer-keys'
import { usePhone } from '@/shared/ui/use-viewport'
import { useShownUrl, useStopShowing } from '../api'
import { tableMayLook } from '../domain/shared-view'
import { playerName, sharedLabel, type StripItem, type StripView } from '../domain/words'
import { Face } from './faces'
import { Thumb } from './send-sheet'
import { useTight } from './use-tight'
import './show-strip.css'

/** More than this do not fit beside the title: how many, and who behind "Ver". */
const beside = 4

function useItemName() {
  const { t, i18n } = useTranslation()
  return (item: StripItem, shared = false) => {
    const what = (shared ? sharedLabel(item) : item.label) ?? t(`showing.kind.${item.kind}`)
    if (!item.some || item.people.length === 0) return what
    const names = item.people.map(({ player }) => playerName(player, t('next.player')))
    return t('showing.onlyTo', { what, names: new Intl.ListFormat(i18n.language).format(names) })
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

function Stop({
  campaignId,
  showId,
  name,
  onStopped,
}: {
  campaignId: string
  showId: string
  /** What it stops, where there are several. */
  name?: string
  onStopped: () => void
}) {
  const { t } = useTranslation()
  const stop = useStopShowing(campaignId)
  const press = async () => {
    if (stop.isPending) return
    try {
      await stop.mutateAsync(showId)
    } catch {
      // It stays, and says so.
      return
    }
    onStopped()
  }
  return (
    <div className="show-stop">
      <span className="show-problem" role="alert">
        {stop.isError ? t('showing.error.stop') : ''}
      </span>
      <Button
        variant="default"
        aria-disabled={stop.isPending || undefined}
        aria-label={name && !stop.isError ? `${t('showing.stop')}: ${name}` : undefined}
        onClick={() => void press()}
      >
        {t(stop.isError ? 'common.retry' : 'showing.stop')}
      </Button>
    </div>
  )
}

/**
 * What is being shown and how to stop it. On the screens of a fight, which the table may be looking at,
 * what is only for some says nothing of itself.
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
  const tight = useTight()
  const nameOf = useItemName()
  const [open, setOpen] = useState(false)
  const look = useRef<HTMLButtonElement>(null)
  // It goes from under the finger that stopped it, and the page moves up.
  useLayoutEffect(() => () => ignoreSecondTap(), [])

  const one = view.kind === 'one' ? view.item : null
  const secret = one !== null && tableMayLook(pathname, one.show.for_all)
  const shared = tableMayLook(pathname, false)
  const crowd = !phone && (one?.people.length ?? 0) > beside
  const counted = one !== null && !secret && !one.tableOnly && (tight || crowd)
  const behind = one === null || secret || counted
  const seen = one?.people.filter((person) => person.open).length ?? 0
  const total = one?.people.length ?? 0

  const words = (
    <span className="show-strip-words">
      {one && !secret ? (
        <>
          <em>
            {t('showing.showing')}
            {counted && (
              <span className="show-strip-count">
                <Check size={14} strokeWidth={3.6} aria-hidden="true" />
                <span aria-hidden="true">{`${seen}/${total}`}</span>
                <span className="visually-hidden">
                  {t('showing.openCount', { opened: seen, total })}
                </span>
              </span>
            )}
          </em>
          <b className="user-copy">{nameOf(one, shared)}</b>
        </>
      ) : (
        <b>
          {one
            ? t('showing.something')
            : t('showing.showingMany', { count: view.kind === 'several' ? view.items.length : 1 })}
        </b>
      )}
    </span>
  )
  return (
    <section
      className="show-strip"
      data-tight={tight || undefined}
      aria-label={t('showing.showing')}
    >
      {one && !secret && !tight && <ItemThumb item={one} />}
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
      {one && !behind && !phone && <Seen campaignId={campaignId} item={one} />}
      {one && (
        <Stop
          key={one.show.id}
          campaignId={campaignId}
          showId={one.show.id}
          onStopped={() => onStopped(true)}
        />
      )}
      {open && (
        <StripSheet
          campaignId={campaignId}
          items={view.kind === 'one' ? [view.item] : view.items}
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
              showId={item.show.id}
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
