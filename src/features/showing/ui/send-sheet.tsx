import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Switch, TextInput } from '@mantine/core'
import { ImageOff, SmartphoneNfc } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { HoldBack } from '@/shared/ui/hold-back'
import { Drawer } from '@/shared/ui/overlays'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import type { Showable } from '@/shared/ui/show-context'
import { stay, useTopLayerKeys } from '@/shared/ui/top-layer-keys'
import { usePhone } from '@/shared/ui/use-viewport'
import { useDmShows, usePrepared, useSendShow, useShown, useShownUrl } from '../api'
import type { PrepareReason } from '../data/preparing'
import { newShow } from '../domain/content'
import { tableMayLook } from '../domain/shared-view'
import {
  contentLimits,
  type ShowContent,
  type ShownItem,
  type ShowPlayer,
  type ShowReason,
} from '../domain/shows'
import { chosenAfter, playerName, sendWords } from '../domain/words'
import { Face } from './faces'
import { Paper } from './paper'
import { useLocalPicture } from './use-local-picture'
import './send-sheet.css'

/** What is about to be shown: something new, with its picture if it has one, or a former one. */
export type Sending =
  | { content: ShowContent; picture: Showable | File | null; label: string }
  | { again: string; label: string }

export type SendSheetProps = {
  campaignId: string
  /** null: closed. */
  what: Sending | null
  onClose: () => void
  /** It has been shown, with the words that say to whom. */
  onSent?: (said: string) => void
  /** Closed before it left, after asking for it. */
  onGivenUp?: () => void
}

/** What was on the sheet when it was sent: it stays so while there is no answer. */
type Screen = { players: readonly ShowPlayer[]; chosen: string[]; title: string; keep: boolean }

const files = new WeakMap<File, number>()
let fileCount = 0
function fileId(file: File) {
  const known = files.get(file)
  if (known !== undefined) return known
  files.set(file, ++fileCount)
  return fileCount
}
/** The same thing opened again is the same: what was left without an answer goes on from there. */
function placeOf(what: Sending) {
  if ('again' in what) return `again:${what.again}`
  const { content, picture } = what
  const source =
    picture instanceof File
      ? fileId(picture)
      : picture && [picture.source.bucket, picture.source.full]
  return JSON.stringify([content, source])
}

/**
 * RYT-266 (M3): "Mostrar a". What goes, with the words that go with it, and to whom: the action always
 * says it. Its picture is made ready from the moment it opens.
 */
export function SendSheet({ what, ...props }: SendSheetProps): ReactNode {
  return what && <OpenSheet key={placeOf(what)} what={what} {...props} />
}

function OpenSheet({
  campaignId,
  what,
  onClose,
  onSent,
  onGivenUp,
}: SendSheetProps & { what: Sending }) {
  const { t, i18n } = useTranslation()
  const { pathname } = useLocation()
  const phone = usePhone()
  const unnamed = t('next.player')
  const again = 'again' in what
  // A former one is read from "Mostrado", where it was opened; nothing is asked of the server.
  const wall = useShown(campaignId, false)
  const former = again ? wall.data?.items.find(({ id }) => id === what.again) : undefined
  const content = again ? former?.content : what.content
  const sender = useSendShow<Screen>(campaignId, placeOf(what))
  const { held, phase } = sender
  const locked = phase !== 'idle' || held !== null

  // Opened again with something without an answer: that one has its file.
  const [kept] = useState(held !== null)
  const prepared = usePrepared(campaignId, again || (kept && held) ? null : what.picture)
  const failedFile = !locked && prepared.state === 'failed' ? prepared.reason : null

  const canKeep = (useCampaign().player_modules ?? []).includes('chronicles')
  const [wanted, setWanted] = useState(held?.keep ?? former?.keep ?? true)
  const keep = canKeep && wanted
  const [title, setTitle] = useState(
    held?.title ?? (content && 'title' in content ? content.title : ''),
  )

  const list = useDmShows(campaignId)
  const read = list.data?.players
  const [faces, setFaces] = useState<{
    players: readonly ShowPlayer[]
    chosen: ReadonlySet<string>
  } | null>(held && { players: held.players, chosen: new Set(held.chosen) })
  // Read again while it is open; what has been sent keeps the faces it was sent with.
  if (!locked && read && faces?.players !== read)
    setFaces({ players: read, chosen: chosenAfter(faces, read) })
  const players = faces?.players ?? []
  const words = sendWords(players, faces?.chosen ?? new Set(), unnamed)
  const nobody = words.people !== null && words.people.length === 0
  const tableOnly = faces !== null && players.every(({ absent }) => absent)
  const [asked, setAsked] = useState(false)
  /** Pressed once already: "Reintentar" goes on to show it. */
  const pressed = useRef(false)

  // The second tap of whoever opened it never lands on what shows it, nor on what is behind.
  useLayoutEffect(() => {
    ignoreSecondTap()
    return () => ignoreSecondTap()
  }, [])
  const close = () => {
    if (sender.leaving()) return
    if (sender.cancel()) onGivenUp?.()
    onClose()
  }
  useTopLayerKeys(true, close, stay)

  const edited = () => {
    sender.edited()
    pressed.current = false
  }
  const toggle = (id: string) => {
    if (locked || !faces) return
    edited()
    const chosen = new Set(faces.chosen)
    if (!chosen.delete(id)) chosen.add(id)
    setFaces({ ...faces, chosen })
    setAsked(false)
  }
  const stuck = failedFile === 'photo' || faces === null
  const press = async () => {
    if (phase !== 'idle' || stuck) return
    if (nobody && !held) return setAsked(true)
    if (failedFile) {
      prepared.retry()
      if (!pressed.current) return
    }
    pressed.current = true
    const { people, names } = words
    const shown = await sender.send(
      prepared.ready,
      (file) => ({
        what: again
          ? { again: what.again }
          : newShow(
              what.content.kind === 'picture' ? { ...what.content, title } : what.content,
              // A letter and a note are called by their kind, in the language of whoever reads it.
              what.content.kind === 'letter' || what.content.kind === 'note' ? '' : what.label,
              file,
            ),
        people,
        keep,
      }),
      { players, chosen: [...(faces?.chosen ?? [])], title, keep },
    )
    if (!shown) return
    onSent?.(
      names.length === 0 || tableMayLook(pathname, people === null)
        ? t('showing.done')
        : t('showing.sent', { names: new Intl.ListFormat(i18n.language).format(names) }),
    )
  }

  const failure = sender.failure ?? (failedFile && fileReason[failedFile])
  const problem = failure
    ? t(`showing.error.${failure}`)
    : asked && nobody
      ? t('showing.chooseSome')
      : null
  const action =
    phase !== 'idle'
      ? t('showing.sending')
      : held || (failedFile && failedFile !== 'photo')
        ? t('common.retry')
        : t(`showing.${words.key}`, { count: words.names.length, name: words.names[0] ?? '' })

  return (
    <Drawer
      opened
      onClose={close}
      closeOnEscape={false}
      closeOnClickOutside={phase !== 'sent'}
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 440}
      zIndex={476}
      title={t('showing.to')}
      closeButtonProps={{
        'aria-label': t('common.close'),
        'aria-disabled': phase === 'sent' || undefined,
        size: 44,
      }}
      classNames={{ content: 'show-sheet', title: 'show-sheet-title', body: 'show-sheet-body' }}
    >
      {phase === 'sent' && <HoldBack />}
      <div className="show-what">
        {again ? (
          <FormerThumb item={former} />
        ) : (
          <NewThumb
            content={what.content}
            picture={what.picture}
            working={prepared.state === 'working'}
            progress={prepared.progress}
          />
        )}
        {!again && what.content.kind === 'picture' ? (
          <TextInput
            className="show-what-title"
            label={t('showing.title')}
            placeholder={t('showing.noTitle')}
            value={title}
            maxLength={contentLimits.picture.title}
            readOnly={locked}
            onChange={(event) => {
              edited()
              setTitle(event.currentTarget.value)
            }}
          />
        ) : (
          <div className="show-what-words user-copy">
            <Words content={content} label={what.label} />
          </div>
        )}
      </div>

      {faces === null ? (
        list.isError ? (
          <div className="show-faces-failed" role="alert">
            <p>{t('showing.error.faces')}</p>
            <Button variant="default" onClick={() => void list.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <p role="status">{t('common.loading')}</p>
        )
      ) : (
        <>
          {players.length > 0 && (
            <ul className="show-faces" aria-label={t('showing.to')}>
              {players.map((player) => {
                const id = player.user_id
                const name = playerName(player, unnamed)
                const on = faces.chosen.has(id)
                const word = player.absent
                  ? t('showing.absent')
                  : t(on ? 'showing.willSee' : 'showing.wontSee')
                const inside = (
                  <>
                    <Face
                      campaignId={campaignId}
                      player={player}
                      mark={player.absent ? 'absent' : on ? 'chosen' : 'left'}
                    />
                    <span className="show-face-name user-copy">{name}</span>
                    <span className="show-face-word" aria-hidden={!player.absent || undefined}>
                      {word}
                    </span>
                  </>
                )
                return (
                  <li key={id}>
                    {player.absent ? (
                      <span className="show-face-cell" data-absent="">
                        {inside}
                      </span>
                    ) : (
                      <label className="show-face-cell" data-locked={locked || undefined}>
                        <input
                          type="checkbox"
                          className="visually-hidden"
                          data-autofocus={
                            player === players.find((one) => !one.absent) || undefined
                          }
                          checked={on}
                          aria-disabled={locked || undefined}
                          onChange={() => toggle(id)}
                        />
                        {inside}
                      </label>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {tableOnly && <p className="show-table-only">{t('showing.tableOnly')}</p>}
        </>
      )}

      <Switch
        className="show-keep"
        labelPosition="left"
        size="md"
        label={t('showing.keep')}
        description={t(canKeep ? 'showing.keepHint' : 'showing.keepOff')}
        checked={keep}
        disabled={!canKeep}
        aria-disabled={locked || undefined}
        onChange={(event) => {
          if (locked) return
          edited()
          setWanted(event.currentTarget.checked)
        }}
      />

      <div className="show-dock">
        <p className="show-problem" role="alert" key={sender.failures}>
          {problem}
        </p>
        <Button
          fullWidth
          size="md"
          leftSection={<SmartphoneNfc size={20} aria-hidden="true" />}
          aria-disabled={phase !== 'idle' || stuck || (nobody && !held) || undefined}
          onClick={() => void press()}
        >
          {action}
        </Button>
      </div>
    </Drawer>
  )
}

/** Why the file is not ready, in the words of the sheet. */
const fileReason: Record<PrepareReason, ShowReason | 'photo' | 'prepare'> = {
  photo: 'photo',
  quota: 'quota',
  offline: 'offline',
  unavailable: 'prepare',
}

/** What a former one or a paper says, for the DM to know it before it goes. */
function Words({ content, label }: { content: ShowContent | undefined; label: string }) {
  const { t } = useTranslation()
  if (!content) return <b>{label}</b>
  if (content.kind === 'picture')
    return (
      <>
        <span>{t('showing.title')}</span>
        <b>{content.title.trim() || t('showing.noTitle')}</b>
      </>
    )
  const name = 'title' in content ? content.title : t(`showing.kind.${content.kind}`)
  return (
    <>
      <b>{name}</b>
      {content.body.trim() && <p>{content.body}</p>}
    </>
  )
}

function NewThumb({
  content,
  picture,
  working,
  progress,
}: {
  content: ShowContent
  picture: Showable | File | null
  /** Its file is on its way. */
  working: boolean
  progress: number | null
}) {
  const { t } = useTranslation()
  const src = useLocalPicture(picture)
  // Something from the app is copied in a moment: only what goes up from here is worth counting.
  const counted = working && picture instanceof File
  return (
    <Thumb content={content} src={src}>
      {counted && (
        <span
          className="show-progress"
          role="progressbar"
          aria-label={t('showing.preparing')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress === null ? undefined : Math.round(progress * 100)}
        >
          <i style={{ inlineSize: `${Math.round((progress ?? 0.04) * 100)}%` }} />
        </span>
      )}
    </Thumb>
  )
}

function FormerThumb({ item }: { item: ShownItem | undefined }) {
  const picture = item?.picture
  const link = useShownUrl(picture ? (picture.thumb_path ?? picture.full_path) : null)
  return item ? <Thumb content={item.content} src={link.data ?? null} /> : null
}

/** The small picture, or the small paper. */
export function Thumb({
  content,
  src,
  children,
}: {
  content: ShowContent
  src: string | null
  children?: ReactNode
}) {
  const [broken, setBroken] = useState<string | null>(null)
  const good = src !== broken ? src : null
  const paper = content.kind !== 'picture'
  return (
    <span className="show-thumb" data-paper={paper || undefined}>
      {paper ? (
        <Paper content={content} size="thumb" src={good} onPictureError={() => setBroken(src)} />
      ) : good ? (
        <img src={good} alt="" draggable={false} onError={() => setBroken(src)} />
      ) : (
        broken && <ImageOff size={22} aria-hidden="true" />
      )}
      {children}
    </span>
  )
}
