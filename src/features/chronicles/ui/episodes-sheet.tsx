import { useEffect, useRef, useState } from 'react'
import { ActionIcon, Button, Stack, Text, TextInput } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { useChronicleWrites } from '../api'
import { useAlbum } from '../album-api'
import { useBook } from '../book-api'
import { useThreadMap } from '../threads-api'
import {
  episodeInUse,
  episodeLimits,
  type Chronicle,
  type Episode,
  type EpisodeDraft,
} from '../domain/chronicle'
import { useSaveFailed, useUndoNotice } from './feedback'
import { authorName } from './words'

const today = () => new Intl.DateTimeFormat('en-CA').format(new Date())

/**
 * E1 A: every episode with its title and date, changed where they stand; a new one at the end,
 * and the DM removes one that nothing names any more. Picking a number moves the story there.
 */
export function EpisodesSheet({
  chronicle,
  opened,
  episode,
  onClose,
  onPick,
}: {
  chronicle: Chronicle
  opened: boolean
  /** The episode being read, marked in the list. */
  episode: number
  onClose: () => void
  onPick: (episode: number) => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const undoNotice = useUndoNotice()
  const book = useBook()
  const [fresh, setFresh] = useState<string | null>(null)
  const list = useRef<HTMLOListElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  // The episode being read is in view when the sheet opens, however long the story is.
  useEffect(() => {
    if (!opened) return
    const frame = requestAnimationFrame(() =>
      list.current
        ?.querySelector('[aria-current]')
        ?.scrollIntoView({ block: 'center', behavior: 'instant' }),
    )
    return () => cancelAnimationFrame(frame)
  }, [opened])
  const episodes = chronicle.episodes.slice().sort((a, b) => a.number - b.number)

  const save = async (target: Episode, patch: Partial<EpisodeDraft>) => {
    try {
      await writes.episode.mutateAsync({
        id: target.id,
        revision: target.revision,
        draft: {
          number: target.number,
          title: target.title,
          played_on: target.played_on,
          ...patch,
        },
      })
    } catch (error) {
      // D1 A: the chapter of this episode is being written; its title waits for the pen.
      const chapter = book.data?.chapters.find((c) => c.episode === target.number)
      if (error instanceof Error && error.message === 'pen' && chapter?.writer)
        notifications.show({
          color: 'red',
          message: t('chronicles.episodes.penTaken', { name: authorName(t, chapter.writer) }),
        })
      else failed(error)
      throw error
    }
  }
  // A second tap while the first new episode is on its way adds nothing.
  const adding = useRef(false)
  const [addPending, setAddPending] = useState(false)
  const add = async () => {
    if (adding.current) return
    adding.current = true
    setAddPending(true)
    const id = crypto.randomUUID()
    const number = Math.min(999, Math.max(0, ...episodes.map((e) => e.number)) + 1)
    try {
      await writes.episode.mutateAsync({
        id,
        revision: null,
        draft: { number, title: '', played_on: today() },
      })
      setFresh(id)
    } catch (error) {
      failed(error)
    } finally {
      adding.current = false
      setAddPending(false)
    }
  }
  const remove = async (target: Episode) => {
    const at = episodes.indexOf(target)
    const neighbour = episodes[at - 1] ?? episodes[at + 1]
    try {
      await writes.removeEpisode.mutateAsync(target)
      // Focus stays in the list: on the row before, or on New episode when none is left.
      focusWhenReady(() =>
        neighbour
          ? list.current?.querySelector<HTMLElement>(`[data-episode="${neighbour.id}"]`)
          : addButton.current,
      )
      undoNotice(t('chronicles.episodes.removed', { number: target.number }), async () => {
        await writes.episode
          .mutateAsync({
            id: target.id,
            revision: null,
            draft: { number: target.number, title: target.title, played_on: target.played_on },
          })
          .catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }

  const body = (
    <Stack gap="sm">
      {episodes.length === 0 ? (
        <Text c="dimmed">{t('chronicles.episodes.empty')}</Text>
      ) : (
        <ol ref={list} className="chr-episode-list">
          {episodes.map((item) => (
            <li
              key={item.id}
              className="chr-episode-row"
              aria-current={item.number === episode || undefined}
            >
              <Button
                variant={item.number === episode ? 'light' : 'subtle'}
                className="chr-episode-number"
                aria-label={t('chronicles.episodes.pick', { number: item.number })}
                onClick={() => {
                  onPick(item.number)
                  onClose()
                }}
              >
                {item.number}
              </Button>
              <EpisodeTitle
                episode={item}
                focus={fresh === item.id}
                onSave={(title) => save(item, { title })}
              />
              <EpisodeDate episode={item} onSave={(played_on) => save(item, { played_on })} />
              {chronicle.dm ? (
                <EpisodeRemove
                  chronicle={chronicle}
                  episode={item}
                  onRemove={() => void remove(item)}
                />
              ) : (
                <span className="chr-episode-spacer" aria-hidden="true" />
              )}
            </li>
          ))}
        </ol>
      )}
      <Button
        ref={addButton}
        variant="default"
        leftSection={<Plus size={18} aria-hidden="true" />}
        className="chr-episode-add"
        loading={addPending}
        onClick={() => void add()}
      >
        {t('chronicles.episodes.add')}
      </Button>
    </Stack>
  )
  const close = () => {
    setFresh(null)
    onClose()
  }
  return phone ? (
    <Drawer
      opened={opened}
      onClose={close}
      position="bottom"
      size="auto"
      title={t('chronicles.episodes.title')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ content: 'chr-sheet', title: 'chr-sheet-title' }}
    >
      {body}
    </Drawer>
  ) : (
    <Modal
      opened={opened}
      onClose={close}
      title={t('chronicles.episodes.title')}
      size="lg"
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ title: 'chr-sheet-title' }}
    >
      {body}
    </Modal>
  )
}

/**
 * The DM's remove, shown only when nothing names the episode: the cast, the Book, the album and
 * the map are read as the server reads them (until they load, it stays hidden).
 */
function EpisodeRemove({
  chronicle,
  episode,
  onRemove,
}: {
  chronicle: Chronicle
  episode: Episode
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const book = useBook()
  const album = useAlbum()
  const map = useThreadMap()
  const free =
    book.data &&
    album.data &&
    map.data &&
    !episodeInUse(
      chronicle,
      {
        chapters: book.data.chapters,
        pictures: album.data.pictures,
        threads: map.data.threads,
        plots: map.data.plots,
      },
      episode.number,
    )
  if (!free) return <span className="chr-episode-spacer" aria-hidden="true" />
  return (
    <ActionIcon
      variant="subtle"
      color="gray"
      size={44}
      aria-label={t('chronicles.episodes.remove', { number: episode.number })}
      onClick={onRemove}
    >
      <Trash2 size={18} aria-hidden="true" />
    </ActionIcon>
  )
}

/** An episode's title, saved when the field is left or with Enter; Escape puts it back. */
function EpisodeTitle({
  episode,
  focus,
  onSave,
}: {
  episode: Episode
  focus: boolean
  onSave: (title: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const field = useRef<HTMLInputElement>(null)
  // A new episode's row may be drawn before it is known to be the new one: focus it then.
  useEffect(() => {
    if (focus) field.current?.focus()
  }, [focus])
  const [draft, setDraft] = useState(episode.title)
  // A change from elsewhere (the chapter renamed in the book) replaces the field.
  const [shown, setShown] = useState(episode.title)
  // The title on its way, so Enter and then leaving the field save it once.
  const [sent, setSent] = useState<string | null>(null)
  if (episode.title !== shown) {
    setShown(episode.title)
    setDraft(episode.title)
    setSent(null)
  }
  const keep = () => {
    const next = draft.trim()
    if (next === episode.title || next === sent) return
    setSent(next)
    // A failed save leaves the draft in the field, so leaving it or Enter tries again.
    onSave(next).catch(() => setSent(null))
  }
  const changed = draft !== episode.title
  return (
    <TextInput
      ref={field}
      className="chr-episode-title"
      data-episode={episode.id}
      // Escape puts the title back here; the sheet around it stays open.
      data-mantine-stop-propagation={changed || undefined}
      aria-label={t('chronicles.episodes.name', { number: episode.number })}
      placeholder={t('chronicles.episodes.untitled')}
      value={draft}
      maxLength={episodeLimits.title}
      enterKeyHint="done"
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={keep}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          keep()
        } else if (event.key === 'Escape' && changed) {
          event.preventDefault()
          event.stopPropagation()
          setDraft(episode.title)
        }
      }}
    />
  )
}

/** An episode's date: the device's date picker, saved when it is left. */
function EpisodeDate({
  episode,
  onSave,
}: {
  episode: Episode
  onSave: (date: string | null) => Promise<void>
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(episode.played_on ?? '')
  const [shown, setShown] = useState(episode.played_on)
  if (episode.played_on !== shown) {
    setShown(episode.played_on)
    setDraft(episode.played_on ?? '')
  }
  return (
    <TextInput
      type="date"
      className={`chr-episode-date${draft ? '' : ' is-empty'}`}
      aria-label={t('chronicles.episodes.date', { number: episode.number })}
      value={draft}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => {
        const next = draft || null
        if (next !== episode.played_on) onSave(next).catch(() => undefined)
      }}
    />
  )
}
