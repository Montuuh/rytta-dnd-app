import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, Group, Modal as MantineModal, Stack, Text } from '@mantine/core'
import { ImageOff, SmartphoneNfc } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { useShow } from '@/shared/ui/show-context'
import { useTopLayerKeys } from '@/shared/ui/top-layer-keys'
import { useBackToClose } from '@/shared/ui/use-back-to-close'
import { useRemoveShown, useShown, useShownUrl } from '../api'
import type { ShownItem, ShownPicture } from '../domain/shows'
import { dayHere, shownTo, wallGroups, type WallGroup } from '../domain/wall'
import { Paper } from './paper'
import { ShownViewer } from './shown-viewer'
import './shown-wall.css'

export type ShownWallProps = {
  campaignId: string
  /** In the Player view, whose; null for whoever is signed in. */
  asPlayer: string | null
}

const titleOf = ({ content }: ShownItem) => ('title' in content ? content.title.trim() : '')
/** The start of a paper, which tells one letter from another without seeing it. */
const startOf = ({ content }: ShownItem) => {
  if (content.kind === 'picture' || content.kind === 'card') return ''
  const words =
    content.kind === 'letter'
      ? `${content.greeting} ${content.body}`
      : content.kind === 'poster'
        ? `${content.title} ${content.who}`
        : content.body
  return words.trim().replace(/\s+/g, ' ').slice(0, 60)
}
const tileOf = (id: string) => document.querySelector<HTMLElement>(`[data-shown="${id}"]`)

/** The small picture of a tile. Its link lives five minutes: one that fails is asked for once more. */
function useThumb(picture: ShownPicture | null) {
  const link = useShownUrl(picture ? (picture.thumb_path ?? picture.full_path) : null)
  const [tries, setTries] = useState(0)
  return {
    src: tries < 2 ? (link.data ?? null) : null,
    waiting: picture !== null && link.isFetching && !link.data,
    failed: picture !== null && !link.isFetching && (link.isError || tries > 1),
    onError: () => {
      setTries(tries + 1)
      if (tries === 0) void link.refetch()
    },
  }
}

function Thumb({ item }: { item: ShownItem }) {
  const { picture, content } = item
  const thumb = useThumb(picture)
  if (content.kind !== 'picture')
    return (
      <Paper
        content={content}
        size="thumb"
        src={thumb.src}
        ratio={picture ? picture.width / picture.height : undefined}
        waiting={thumb.waiting}
        onPictureError={thumb.onError}
      />
    )
  return (
    <span className="shown-wall-picture">
      {thumb.src ? (
        <img src={thumb.src} alt="" draggable={false} onError={thumb.onError} />
      ) : (
        thumb.failed && <ImageOff size={24} aria-hidden="true" />
      )}
    </span>
  )
}

/**
 * RYT-266 (M6): "Mostrado". A Player sees what they were shown and keep; the DM, everything, with whom,
 * and from there shows it again or takes it away. In the Player view it is that Player's, out of the
 * DM's own list: nothing else is asked of the server.
 */
export function ShownWall({ campaignId, asPlayer }: ShownWallProps): ReactNode {
  const { t, i18n } = useTranslation()
  const dm = useCampaign().role === 'dm' && asPlayer === null
  const tools = useShow()
  const query = useShown(campaignId)
  const removal = useRemoveShown(campaignId)
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const [openId, setOpenId] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)

  const read = query.data?.items
  const theirs = useCallback(
    (all: readonly ShownItem[] = []) => (asPlayer === null ? all : shownTo(all, asPlayer)),
    [asPlayer],
  )
  const items = useMemo(() => theirs(read), [read, theirs])
  const groups = useMemo(
    () => wallGroups(items, dayHere(query.dataUpdatedAt)),
    [items, query.dataUpdatedAt],
  )
  const list = groups.flatMap((group) => group.items)
  const index = list.findIndex(({ id }) => id === openId)
  const open = list[index]
  // What was open stays drawn while the curtain fades, also when somebody has just taken it away.
  const [last, setLast] = useState(open)
  if (open && open !== last) setLast(open)

  // With nothing left the tab goes too, and the keyboard goes to the one that takes its place.
  const wayBack = (id?: string) =>
    (id && tileOf(id)) ||
    heading.current ||
    document.querySelector<HTMLElement>('.chr-album-tabs [role="tab"][aria-selected="true"]')

  const stopAsking = () => {
    if (removal.isPending) return
    setAsking(false)
    removal.reset()
  }
  const confirming = asking && open !== undefined
  useBackToClose(confirming, stopAsking)
  useTopLayerKeys(confirming, stopAsking)

  if (query.isPending)
    return (
      <div className="shown-wall-row" role="status" aria-label={t('common.loading')}>
        {[0, 1, 2].map((tile) => (
          <Skeleton key={tile} className="shown-wall-waiting" />
        ))}
      </div>
    )
  if (!query.data)
    return (
      <Alert color="red" role="alert">
        <Stack gap="xs" align="flex-start">
          <Text size="sm">{t('showing.error.wall')}</Text>
          <Button
            variant="default"
            loading={query.isFetching}
            onClick={() =>
              void query.refetch().then(({ isSuccess }) => {
                if (isSuccess) focusWhenReady(() => wayBack())
              })
            }
          >
            {t('common.retry')}
          </Button>
        </Stack>
      </Alert>
    )

  const names = (words: readonly string[]) => new Intl.ListFormat(i18n.language).format(words)
  const kindOf = ({ content }: ShownItem) => t(`showing.kind.${content.kind}`)
  /** The DM's own name for it, on their list alone, else its title; '' without either. */
  const wordsOf = (item: ShownItem) => {
    const label = dm ? item.label.trim() : ''
    // A photo is noted as "Foto", which names nothing.
    const generic = label === kindOf(item) || label === t('showing.kind.photo')
    const pictured = item.content.kind === 'picture' || item.content.kind === 'card'
    return (generic ? '' : label) || (pictured ? titleOf(item) : '')
  }
  const timeOf = (item: ShownItem) => {
    const today = dayHere(item.shown_at) === dayHere(query.dataUpdatedAt)
    const time = new Intl.DateTimeFormat(i18n.language, {
      ...(!today && { day: 'numeric', month: 'short' }),
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(item.shown_at))
    return today ? `${t('showing.today')}, ${time}` : time
  }
  // A wall of things called "Imagen" says nothing: without a title, when it was.
  const nameOf = (item: ShownItem) =>
    wordsOf(item) || (item.content.kind === 'picture' ? timeOf(item) : kindOf(item))
  /** A Player reads who else has it, as when it was shown: only them, or them and Bruna. */
  const nameFor = (item: ShownItem) => {
    const what = nameOf(item)
    if (dm || item.for_all) return what
    const others = item.more
      ? [...item.others, t('showing.more', { count: item.more })]
      : item.others
    return others.length === 0
      ? t('showing.onlyToYou', { what })
      : t('showing.onlyToYouAnd', { what, names: names(others) })
  }
  const withWhom = ({ for_all, people }: ShownItem) => {
    if (for_all) return t('showing.toAll')
    const known = people.map(({ name }) => name ?? t('next.player'))
    const rest = known.length - 3
    return t('showing.toOnly', {
      names: names(rest > 0 ? [...known.slice(0, 3), t('showing.more', { count: rest })] : known),
    })
  }
  const when = (item: ShownItem) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(item.shown_at),
    )
  const day = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long' }).format(
      new Date(`${iso}T12:00:00`),
    )
  const head = (group: WallGroup) =>
    group.kind === 'today' ? (
      <b>{t('showing.today')}</b>
    ) : group.kind === 'day' ? (
      <b>{day(group.day)}</b>
    ) : (
      <>
        <b>{t('chronicles.ep', { number: group.episode.number })}</b>
        <span className="user-copy">{group.episode.title}</span>
      </>
    )

  const remove = async (item: ShownItem) => {
    try {
      await removal.mutateAsync(item.id)
    } catch {
      // The question stays, with what happened.
      return
    }
    setAsking(false)
    setOpenId(null)
    focusWhenReady(() => wayBack(), {
      preventScroll: true,
      leaving: Array.from(document.querySelectorAll('.shown-wall-ask, .shown-viewer')),
    })
  }
  const older = async () => {
    const seen = new Set(list.map(({ id }) => id))
    const { data, isError, hasNextPage } = await query.fetchNextPage()
    if (isError || hasNextPage) return
    // The button has gone with the last page: on to the first of what it brought.
    const came = theirs(data?.items).find(({ id }) => !seen.has(id))
    focusWhenReady(() => (came ? tileOf(came.id) : wayBack()), { preventScroll: true })
  }

  const by = last?.by
  return (
    <section className="shown-wall" aria-labelledby={headingId}>
      <h2 className="shown-wall-title" id={headingId} ref={heading} tabIndex={-1}>
        {t(dm ? 'showing.wallDm' : 'showing.wallPlayer')}
      </h2>
      {groups.map((group, at) => (
        <section key={group.key} aria-labelledby={`${headingId}-${group.key}`}>
          <h3 className="shown-wall-head" id={`${headingId}-${group.key}`}>
            {head(group)}
            {/* The last one may go on in what has not been read yet. */}
            {!(query.hasNextPage && at === groups.length - 1) && <i>{group.items.length}</i>}
          </h3>
          <ul className="shown-wall-row">
            {group.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="shown-wall-tile"
                  data-shown={item.id}
                  aria-haspopup="dialog"
                  onClick={() => setOpenId(item.id)}
                >
                  <Thumb item={item} />
                  <span className="shown-wall-name user-copy">
                    {nameFor(item)}
                    {startOf(item) && (
                      <span className="visually-hidden">{`: ${startOf(item)}`}</span>
                    )}
                  </span>
                  {dm && (
                    <span className="shown-wall-who user-copy">
                      {withWhom(item)}
                      {!item.keep && <span>{t('showing.notKept')}</span>}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {query.hasNextPage && (
        <div className="shown-wall-older">
          {query.isFetchNextPageError && (
            <Text size="sm" role="alert">
              {t('showing.error.wall')}
            </Text>
          )}
          <Button
            variant="default"
            aria-disabled={query.isFetchingNextPage || undefined}
            onClick={() => {
              if (!query.isFetchingNextPage) void older()
            }}
          >
            {t(query.isFetchNextPageError ? 'common.retry' : 'showing.older')}
          </Button>
        </div>
      )}

      {last && (
        <ShownViewer
          opened={open !== undefined}
          onClose={() => {
            setAsking(false)
            setOpenId(null)
          }}
          title={when(last)}
          content={last.content}
          picture={last.picture}
          alt={
            dm
              ? wordsOf(last) || kindOf(last)
              : by
                ? t('showing.pictureAlt', { name: by })
                : t('showing.pictureAltDm')
          }
          onPrevious={index > 0 ? () => setOpenId(list[index - 1]!.id) : undefined}
          onNext={
            index >= 0 && index < list.length - 1 ? () => setOpenId(list[index + 1]!.id) : undefined
          }
          returnFocus={() => wayBack(last.id)}
          actions={
            dm && (
              <>
                {tools && (
                  <Button
                    leftSection={<SmartphoneNfc size={18} aria-hidden="true" />}
                    onClick={() => tools.again({ id: last.id, label: nameOf(last) })}
                  >
                    {t('showing.again')}
                  </Button>
                )}
                <Button variant="default" onClick={() => setAsking(true)}>
                  {t('showing.remove')}
                </Button>
              </>
            )
          }
        />
      )}
      {/* Over the curtain, which holds the keyboard: Back and Escape are taken above. */}
      <MantineModal
        opened={confirming}
        onClose={stopAsking}
        title={t('showing.remove')}
        zIndex={475}
        centered
        closeOnEscape={false}
        className="shown-wall-ask"
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      >
        <Stack gap="md">
          <Text>{t('showing.removeAsk')}</Text>
          {removal.isError && (
            <Text role="alert" className="shown-wall-failed">
              {t('showing.error.stop')}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" data-autofocus onClick={stopAsking}>
              {t('common.cancel')}
            </Button>
            <Button
              color="red"
              variant="light"
              loading={removal.isPending}
              onClick={() => open && void remove(open)}
            >
              {t(removal.isError ? 'common.retry' : 'showing.remove')}
            </Button>
          </Group>
        </Stack>
      </MantineModal>
    </section>
  )
}
