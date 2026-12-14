import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, Group, Loader, Spoiler, Stack, Text, VisuallyHidden } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { Flag, GitBranchPlus, History, ListOrdered, RefreshCw, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { Drawer } from '@/shared/ui/overlays'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { openerOf } from '@/shared/ui/opener'
import { usePhone } from '@/shared/ui/use-viewport'
import { useChronicleAccess, useChronicleWrites } from '../api'
import {
  useBook,
  useBookWrites,
  useChapter,
  useChapterSnapshot,
  useVersion,
  useVersions,
} from '../book-api'
import {
  bookEntries,
  chapterWord,
  compareDocs,
  draftOf,
  emptyDoc,
  nextEpisode,
  penState,
  pictureMap,
  type Book,
  type BookDoc,
  type BookErrorCode,
  type Chapter,
  type ChapterPage,
  type PenState,
} from '../domain/book'
import { episodeLimits, type Chronicle, type Person } from '../domain/chronicle'
import { useOpenEpisodes } from './episodes-context'
import { BookIndex } from './book-index'
import { useLiveTools, useProseAvailable } from './live-context'
import { ChapterProse, ProseButton } from './live-prose'
import { SessionNotes } from './live-session-notes'
import { SessionSlip } from './live-slip'
import { NotesToggle } from './book-notes'
import { useChapterNotes, useNotesShown } from './book-note-rows'
import { WorldChangesList, WorldDialogs, type WorldAction } from './book-world'
import { useFactUndo, useFulfil } from './use-world-writes'
import { useBookWorld } from './use-book-world'
import { BookBody, BookCompare, type BookContext } from './book-render'
import { useBookFailed, useUndoNotice } from './feedback'
import { PersonCard } from './person-card'
import { PictureImage } from './picture-thumb'
import { RedactButton } from './redact-button'
import { authorName } from './words'
import '@fontsource-variable/literata/wght.css'
import '@fontsource-variable/literata/wght-italic.css'
import './book.css'
import { useMissingLink } from './missing-link'

const BookEditor = lazy(() => import('./book-editor'))

const today = () => new Intl.DateTimeFormat('en-CA').format(new Date())

/** RYT-216: the Libro. The latest chapter opens, with the index beside it (L1 A). */
export function BookPlace({
  chronicle,
  latest,
  onThreads,
}: {
  chronicle: Chronicle
  latest: number
  /** RYT-217 B6: "Open in Hilos" at an episode. */
  onThreads?: (episode: number) => void
}) {
  const { t } = useTranslation()
  const { userId } = useChronicleAccess()
  const phone = usePhone()
  const book = useBook()
  const writes = useBookWrites()
  const failed = useBookFailed()
  const [params, setParams] = useSearchParams()
  const [contents, setContents] = useState(false)
  const [creating, setCreating] = useState(false)
  const [fresh, setFresh] = useState<string | null>(null)
  // L1 A: on the tablet the index stays at the left; the notes wait behind "Notas (n)".
  const [notesShown, toggleNotes] = useNotesShown()
  const folded = phone
  // RYT-218: the open session's sheet sits before the chapters; it opens first while play goes on.
  const liveTools = useLiveTools()
  const sessionOpen = liveTools?.live.data?.session != null
  const askedChapter = params.get('c')
  useMissingLink(
    'c',
    book.data !== undefined &&
      askedChapter !== null &&
      askedChapter !== 'session' &&
      !book.data.chapters.some((chapter) => chapter.id === askedChapter),
    t('chronicles.link.chapter'),
  )

  if (book.isPending) return <Loader aria-label={t('common.loading')} />
  if (!book.data)
    return (
      <Alert color="red" role="alert">
        <Stack gap="xs" align="flex-start">
          <Text size="sm">{t('book.error')}</Text>
          <Button size="sm" variant="default" onClick={() => void book.refetch()}>
            {t('common.retry')}
          </Button>
        </Stack>
      </Alert>
    )
  const data = book.data
  const entries = bookEntries(data)
  const chapters = entries.flatMap((e) => (e.kind === 'chapter' ? [e] : []))
  const asked = params.get('c')
  const slip = liveTools !== null && (asked === 'session' || (asked === null && sessionOpen))
  const current = slip
    ? null
    : (chapters.find((e) => e.chapter.id === asked) ?? chapters.at(-1) ?? null)
  // The server's clock minus this device's, for the pen's two minutes.
  const skew = Date.parse(data.now) - book.dataUpdatedAt

  const open = (id: string) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('c', id)
        return next
      },
      { replace: false },
    )
    setContents(false)
  }
  // L12 A: the next episode, dated today; the writer lands in the title.
  const create = async () => {
    const id = crypto.randomUUID()
    setCreating(true)
    try {
      await writes.create.mutateAsync({
        id,
        episode: nextEpisode(data, chronicle.episodes),
        played_on: today(),
        title: '',
      })
      setFresh(id)
      open(id)
    } catch (error) {
      failed(error)
    } finally {
      setCreating(false)
    }
  }

  const index = (
    <BookIndex
      book={data}
      current={current?.chapter.id ?? null}
      onOpen={open}
      onCreate={() => void create()}
      creating={creating}
      today={liveTools ? { current: slip, onOpen: () => open('session') } : null}
    />
  )
  const contentsButton = folded ? (
    <button
      type="button"
      className="chr-book-tool"
      aria-label={
        current ? t('book.openContentsAt', { n: current.number }) : t('book.openContents')
      }
      onClick={() => setContents(true)}
    >
      <ListOrdered aria-hidden="true" />
      {current?.number}
    </button>
  ) : null

  return (
    <div
      className={`chr-book${phone ? ' is-phone' : ''}${(entries.length || liveTools) && !folded ? '' : ' no-rail'}${
        notesShown ? ' has-notes' : ''
      }`}
    >
      {!folded && (entries.length > 0 || liveTools) && index}
      <div className="chr-book-desk">
        {slip ? (
          <SessionSlip bar={contentsButton} />
        ) : current ? (
          <ChapterView
            key={current.chapter.id}
            book={data}
            chapter={current.chapter}
            number={current.number}
            chronicle={chronicle}
            latest={latest}
            me={userId}
            skew={skew}
            phone={phone}
            bar={contentsButton}
            notesShown={notesShown}
            onToggleNotes={toggleNotes}
            onThreads={onThreads}
            focusTitle={fresh === current.chapter.id}
            onWritten={() => setFresh(null)}
            onReload={() => void book.refetch()}
          />
        ) : (
          <div className="chr-book-page">
            <div className="chr-book-empty">
              <p>{t('book.empty')}</p>
              <Button loading={creating} onClick={() => void create()}>
                {t('book.writeFirst')}
              </Button>
              {liveTools && (
                <Button variant="subtle" color="gray" onClick={() => open('session')}>
                  {t('live.today')}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      {folded && (
        <Drawer
          opened={contents}
          onClose={() => setContents(false)}
          position="left"
          // Folded beside the notes on a wide screen, the index keeps the width of a rail.
          size={phone ? '85%' : 360}
          title={t('book.contents')}
          closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
          classNames={{ body: 'chr-book-drawer', content: 'chr-book-index-sheet' }}
        >
          {index}
        </Drawer>
      )}
    </div>
  )
}

function useTick(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [active])
  return now
}

function ChapterView({
  book,
  chapter,
  number,
  chronicle,
  latest,
  me,
  skew,
  phone,
  bar,
  notesShown,
  onToggleNotes,
  onThreads,
  focusTitle,
  onWritten,
  onReload,
}: {
  book: Book
  chapter: Chapter
  number: number
  chronicle: Chronicle
  latest: number
  me: string
  skew: number
  phone: boolean
  bar: ReactNode
  notesShown: boolean
  onToggleNotes: () => void
  onThreads?: (episode: number) => void
  focusTitle: boolean
  onWritten: () => void
  onReload: () => void
}) {
  const { t, i18n } = useTranslation()
  const writes = useBookWrites()
  const failed = useBookFailed()
  const now = useTick(chapter.writer !== null && chapter.writer.id !== me)
  const pen = penState(chapter, me, now, skew)
  const writing = pen.holder === 'me'
  const page = useChapter(chapter.id, writing)
  const [person, setPerson] = useState<string | null>(null)
  const [versions, setVersions] = useState(false)
  const [compare, setCompare] = useState<number | null>(null)
  const [epoch, setEpoch] = useState(0)
  // RYT-218: the Forge's prose for the pen holder, and whether its proposal covers the page.
  const proseAvailable = useProseAvailable()
  const [prose, setProse] = useState(false)
  const [proposing, setProposing] = useState(false)
  const snapshot = useChapterSnapshot(chapter.id)
  const leaving = useRef(false)
  const wasWriting = useRef(writing)
  // Where the keyboard goes once the page under it changes (Listo, Pedir el turno, a restore).
  const focusNext = useRef<string | null>(null)
  useEffect(() => {
    const id = focusNext.current
    if (!id) return
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(id)
      if (!target) return
      focusNext.current = null
      target.focus()
    })
    return () => cancelAnimationFrame(frame)
  })

  // The pen taken away mid-writing: say who has it; the text stays on this device.
  useEffect(() => {
    if (wasWriting.current && !writing && !leaving.current)
      notifications.show({
        message: t('book.penLost', { name: authorName(t, chapter.writer) }),
      })
    if (!writing) leaving.current = false
    wasWriting.current = writing
  }, [writing, chapter.writer, t])

  const people = useMemo(() => new Map(chronicle.people.map((p) => [p.id, p])), [chronicle.people])
  // RYT-217: the world as the chapter's episode sees it, and what the book may change in it.
  const episode = chapter.episode ?? latest
  const world = useBookWorld(chronicle, chapter.episode)
  const [action, setAction] = useState<WorldAction>(null)
  // RYT-217 M3: a status or a milestone is written in the person card's own composer.
  const [compose, setCompose] = useState<{ kind: 'status' | 'milestone'; at: number } | null>(null)
  const actionOpener = useRef<HTMLElement | null>(null)
  const fulfil = useFulfil()
  const fulfilRef = useRef(fulfil)
  useEffect(() => {
    fulfilRef.current = fulfil
  })
  const factUndo = useFactUndo()
  const cardOf = (plotId: string) =>
    document.querySelector<HTMLElement>(`.chr-book-card[data-plot="${CSS.escape(plotId)}"] button`)
  const mentionOf = (personId: string) =>
    document.querySelector<HTMLElement>(
      `.chr-book-page [data-person="${CSS.escape(personId)}"], .chr-book-text .tiptap`,
    )
  const openAction = (next: NonNullable<WorldAction>) => {
    actionOpener.current = openerOf()
    setAction(next)
  }
  const closeAction = () => {
    const back = actionOpener.current
    const was = action
    actionOpener.current = null
    setAction(null)
    focusWhenReady(() => {
      if (back?.isConnected) return back
      if (was?.kind === 'fulfil') return cardOf(was.plot.id)
      if (was?.kind === 'thread') return mentionOf(was.person.id)
      return null
    })
  }
  const showCard = (id: string | null, kind?: 'status' | 'milestone') => {
    setPerson(id)
    setCompose(kind ? { kind, at: Date.now() } : null)
  }
  const notes = useChapterNotes({
    chapterId: chapter.id,
    body: page.data?.body ?? emptyDoc(),
    notes: page.data?.notes ?? [],
    dmNotes: page.data?.dm_notes ?? [],
    dm: book.dm,
    phone,
    shown: notesShown,
    names: (id) => people.get(id)?.name ?? t('book.someone'),
    caption: (pictureId) =>
      page.data?.pictures.find((picture) => picture.id === pictureId)?.caption ?? null,
    milestone: (factId) => {
      const found = world.world.facts.get(factId)
      return found
        ? t('book.world.milestone', { name: found.person.name, text: found.fact.body })
        : null
    },
  })
  const context: BookContext = useMemo(
    () => ({
      people,
      pictures: pictureMap(page.data?.pictures ?? []),
      onMention: (id) => showCard(id),
      world: {
        ...world.world,
        onFulfil: (plot) => openAction({ kind: 'fulfil', plot }),
        onReopen: (plot) =>
          void fulfilRef.current(plot, null).then(() => focusWhenReady(() => cardOf(plot.id))),
        onThreads,
      },
    }),
    [people, page.data?.pictures, world.world, onThreads],
  )
  const readContext: BookContext = useMemo(
    () => ({ ...context, row: notes.row }),
    [context, notes.row],
  )
  const word = chapterWord(number, i18n.language)
  const numeral = t('book.chapterLine', { word })

  const act = async (action: 'take' | 'request' | 'release' | 'keep') => {
    try {
      await writes.pen.mutateAsync({ id: chapter.id, action })
    } catch (error) {
      failed(error)
      onReload()
    }
  }
  const lost = (code: BookErrorCode) => {
    if (code === 'stale') {
      notifications.show({ color: 'red', message: t('book.saveError.stale') })
      void page.refetch().then(() => setEpoch((n) => n + 1))
    } else if (code !== 'pen')
      notifications.show({ color: 'red', message: t(`book.saveError.${code}`) })
    onReload()
  }

  const shown = page.data
  const canProse = proseAvailable && (shown?.body.content?.length ?? 0) > 0
  // "Use this version" saves the proposal as the next version and reopens the editor on it.
  const applyProse = async (doc: BookDoc, revision: number) => {
    const current = snapshot()
    if (!current || current.revision !== revision) return false
    try {
      await writes.save.mutateAsync({
        id: chapter.id,
        revision,
        draft: { ...draftOf(current), body: doc },
      })
    } catch (error) {
      failed(error)
      return false
    }
    setEpoch((n) => n + 1)
    notifications.show({ message: t('live.prose.used') })
    return true
  }
  const card = person ? people.get(person) : undefined
  const personCard = card ? (
    <PersonCard
      key={card.id}
      person={card}
      episode={episode}
      dm={chronicle.dm}
      onClose={phone ? () => showCard(null) : undefined}
      compose={compose}
      onFactSaved={(fact) => factUndo(card, fact)}
      lead={
        <MentionActions
          person={card}
          onAction={(kind, who) => {
            if (kind === 'thread') {
              openAction({ kind, person: who })
              showCard(null)
            } else setCompose({ kind, at: Date.now() })
          }}
        />
      }
    />
  ) : null

  return (
    <>
      {!shown ? (
        page.isPending ? (
          <Loader aria-label={t('common.loading')} />
        ) : (
          <Alert color="red" role="alert">
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{t('book.error')}</Text>
              <Button size="sm" variant="default" onClick={() => void page.refetch()}>
                {t('common.retry')}
              </Button>
            </Stack>
          </Alert>
        )
      ) : writing ? (
        <Suspense fallback={<Loader aria-label={t('common.loading')} />}>
          <BookEditor
            key={`${shown.id}:${epoch}`}
            page={shown}
            me={me}
            people={chronicle.people}
            phone={phone}
            world={context.world}
            episode={episode}
            dm={book.dm}
            onMention={(id) => showCard(id)}
            onWorld={(kind, who) =>
              kind === 'thread' ? openAction({ kind, person: who }) : showCard(who.id, kind)
            }
            focusTitle={focusTitle}
            numeral={numeral}
            bar={
              <>
                {bar}
                {canProse && !prose && <ProseButton onClick={() => setProse(true)} />}
              </>
            }
            proposing={prose && proposing}
            notice={(flush) => (
              <>
                {prose && (
                  <ChapterProse
                    chapterId={chapter.id}
                    flush={flush}
                    snapshot={snapshot}
                    context={context}
                    onUse={applyProse}
                    onProposing={setProposing}
                    onClose={() => {
                      setProse(false)
                      setProposing(false)
                    }}
                  />
                )}
                {pen.askedBy ? (
                  <div className="chr-book-pen" role="status">
                    <span className="chr-book-pen-who user-copy">
                      {t('book.askedYou', { name: authorName(t, pen.askedBy) })}
                    </span>
                    <span className="chr-book-pen-actions">
                      <Button
                        variant="default"
                        size="compact-md"
                        mih={44}
                        onClick={async () => {
                          if (!(await flush())) return
                          leaving.current = true
                          await act('release')
                        }}
                      >
                        {t('book.give')}
                      </Button>
                      <Button
                        variant="subtle"
                        size="compact-md"
                        mih={44}
                        onClick={() => void act('keep')}
                      >
                        {t('book.keep')}
                      </Button>
                    </span>
                  </div>
                ) : null}
              </>
            )}
            onDone={() => {
              leaving.current = true
              focusNext.current = `chr-book-write-${chapter.id}`
              onWritten()
            }}
            onLost={lost}
          />
        </Suspense>
      ) : (
        <ReadPage
          page={shown}
          chapter={chapter}
          book={book}
          chronicle={chronicle}
          pen={pen}
          word={word}
          context={readContext}
          bar={
            <>
              {bar}
              <NotesToggle
                shown={notesShown}
                count={(page.data?.notes.length ?? 0) + (page.data?.dm_notes.length ?? 0)}
                onToggle={onToggleNotes}
              />
              {canProse && pen.holder !== 'other' && (
                <ProseButton
                  onClick={() => {
                    setProse(true)
                    setVersions(false)
                    setCompare(null)
                    void act('take')
                  }}
                />
              )}
            </>
          }
          sessionNotes={<SessionNotes chapterId={chapter.id} people={people} dm={book.dm} />}
          changes={<WorldChangesList changes={world.changes} people={people} kinds={world.kinds} />}
          versions={versions}
          compare={compare}
          compareBar={
            phone && compare !== null ? (
              <CompareBar
                page={shown}
                version={compare}
                busy={pen.holder === 'other' ? authorName(t, chapter.writer) : null}
                onBack={() => {
                  setCompare(null)
                  focusNext.current = `chr-book-versions-${chapter.id}`
                }}
              />
            ) : null
          }
          onVersions={() => setVersions((open) => !open)}
          onWrite={() => {
            setVersions(false)
            setCompare(null)
            void act('take')
          }}
          onAsk={async () => {
            await act('request')
            focusNext.current = `chr-book-pen-${chapter.id}`
          }}
        />
      )}

      {(() => {
        const close = () => {
          setVersions(false)
          setCompare(null)
          document.getElementById(`chr-book-versions-${chapter.id}`)?.focus()
        }
        const panel = shown && (
          <VersionsPanel
            page={shown}
            busy={pen.holder === 'other' ? authorName(t, chapter.writer) : null}
            selected={compare}
            onSelect={(id) => {
              setCompare(id)
              // The phone sheet would cover the page: the comparison takes the page instead.
              if (phone && id !== null) setVersions(false)
            }}
            onRestored={() => setCompare(null)}
          />
        )
        const opened = versions && !writing && shown !== undefined
        // L7 A: beside the page on tablet, so the marks stay in view; a sheet on the phone.
        if (!phone)
          return opened ? (
            <VersionsSide
              onClose={close}
              label={t('book.versions')}
              closeLabel={t('book.versionsClose')}
            >
              {panel}
            </VersionsSide>
          ) : null
        return (
          <Drawer
            opened={opened}
            onClose={close}
            position="bottom"
            size="auto"
            title={t('book.versions')}
            closeButtonProps={{ 'aria-label': t('book.versionsClose'), size: 44 }}
            classNames={{ content: 'chr-sheet' }}
          >
            {panel}
          </Drawer>
        )
      })()}

      {notes.dialogs}
      <WorldDialogs
        action={action}
        chronicle={chronicle}
        episode={episode}
        kinds={world.kinds}
        onClose={closeAction}
      />
      {phone ? (
        <Drawer
          opened={personCard !== null}
          onClose={() => showCard(null)}
          position="bottom"
          size="auto"
          aria-label={card?.name ?? ''}
          withCloseButton={false}
          classNames={{ content: 'chr-sheet', body: 'chr-sheet-body' }}
        >
          {personCard}
        </Drawer>
      ) : (
        <Drawer
          opened={personCard !== null}
          onClose={() => showCard(null)}
          position="right"
          size={420}
          title={card?.name}
          closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        >
          {personCard}
        </Drawer>
      )}
    </>
  )
}

/** The chapter's summary. On the phone it reads upright and stops at three lines, so the chapter
 * starts on the first screen (round ten, L3 A); a tap shows the rest. */
function ChapterSummary({ text }: { text: string }) {
  const { t } = useTranslation()
  const phone = usePhone()
  const still = useReducedMotion()
  if (!phone) return <p className="chr-book-summary user-copy">{text}</p>
  return (
    <Spoiler
      className="chr-book-summary-fold"
      maxHeight={76}
      transitionDuration={still ? 0 : undefined}
      showLabel={t('book.summary.more')}
      hideLabel={t('book.summary.less')}
    >
      <p className="chr-book-summary is-folded user-copy">{text}</p>
    </Spoiler>
  )
}

/**
 * E1 A: the chapter's date opens the episodes sheet on its episode, where it is set or changed.
 * A chapter whose episode has no row yet gets one first, so its date can be set there too.
 */
function ChapterDate({
  chapter,
  number,
  book,
  chronicle,
  date,
}: {
  chapter: Chapter
  number: number
  book: Book
  chronicle: Chronicle
  date: string | null
}) {
  const { t } = useTranslation()
  const openEpisodes = useOpenEpisodes()
  const writes = useChronicleWrites()
  const failed = useBookFailed()
  const making = useRef(false)
  const [, setParams] = useSearchParams()
  if (!openEpisodes) return date
  const open = async (opener: HTMLButtonElement) => {
    // A second tap while the episode is being made waits for the first.
    if (making.current) return
    if (!chronicle.episodes.some((e) => e.number === number)) {
      making.current = true
      try {
        await writes.episode.mutateAsync({
          id: crypto.randomUUID(),
          revision: null,
          draft: {
            number,
            title: chapter.title.length <= episodeLimits.title ? chapter.title : '',
            played_on: null,
          },
        })
      } catch (error) {
        failed(error)
        return
      } finally {
        making.current = false
      }
    }
    openEpisodes({
      episode: number,
      // Picking another number turns to that episode's chapter, when it has one, and its date
      // takes the focus the closing sheet hands back.
      onPick: (picked) => {
        const target = book.chapters.find((c) => c.episode === picked)
        if (!target) return
        setParams((prev) => {
          const next = new URLSearchParams(prev)
          next.set('c', target.id)
          return next
        })
        // The sheet hands focus back to this date, which leaves with its chapter: from it, focus
        // goes on to the new chapter's date.
        focusWhenReady(`[data-chapter-date="${target.id}"]`, {
          from: opener,
          leaving: '[role="dialog"]',
        })
      },
    })
  }
  return (
    <button
      type="button"
      className={`chr-book-date${date ? '' : ' is-empty'}`}
      data-chapter-date={chapter.id}
      aria-label={date ? t('book.date.change', { date }) : t('book.date.add', { episode: number })}
      aria-busy={writes.episode.isPending || undefined}
      onClick={(event) => void open(event.currentTarget)}
    >
      {date ?? t('book.date.none')}
    </button>
  )
}

function ReadPage({
  page,
  chapter,
  book,
  chronicle,
  pen,
  word,
  context,
  bar,
  changes,
  versions,
  compare,
  compareBar,
  onVersions,
  onWrite,
  onAsk,
  sessionNotes,
}: {
  page: ChapterPage
  chapter: Chapter
  book: Book
  chronicle: Chronicle
  pen: PenState
  word: string
  context: BookContext
  bar: ReactNode
  changes: ReactNode
  versions: boolean
  compare: number | null
  compareBar: ReactNode
  onVersions: () => void
  onWrite: () => void
  onAsk: () => void
  /** RYT-218 (S10 A): the notes the chapter was drafted from, folded under it. */
  sessionNotes?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const played = chronicle.episodes.find((e) => e.number === chapter.episode)?.played_on
  const date = played
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long' }).format(
        new Date(`${played}T12:00:00`),
      )
    : null
  const names = chapter.authors.flatMap((a) => (a?.name ? [a.name] : []))
  const by = names.length
    ? t('book.by', { names: new Intl.ListFormat(i18n.language).format(names) })
    : null
  const when =
    chapter.episode !== null ? (
      <ChapterDate
        chapter={chapter}
        number={chapter.episode}
        book={book}
        chronicle={chronicle}
        date={date}
      />
    ) : (
      date
    )
  const writer = authorName(t, chapter.writer)
  const cover = page.cover
  return (
    <article className="chr-book-page" aria-labelledby={`chr-book-title-${page.id}`}>
      <div className="chr-book-pagebar">
        {bar}
        <span className="chr-book-status" />
        <button
          id={`chr-book-versions-${chapter.id}`}
          type="button"
          className="chr-book-tool"
          aria-pressed={versions}
          onClick={onVersions}
        >
          <History aria-hidden="true" />
          <span className="chr-book-tool-label">{t('book.versions')}</span>
        </button>
        <Button
          id={`chr-book-write-${chapter.id}`}
          variant="default"
          size="compact-md"
          mih={44}
          disabled={pen.holder === 'other'}
          onClick={onWrite}
        >
          {t('book.write')}
        </Button>
      </div>
      {chapter.writer && <div className="chr-book-ribbon" aria-hidden="true" />}
      {pen.holder === 'other' && (
        <PenNotice
          id={`chr-book-pen-${chapter.id}`}
          pen={pen}
          chapter={chapter}
          dm={book.dm}
          writer={writer}
          onTake={onWrite}
          onAsk={onAsk}
        />
      )}
      {cover && (
        <div className="chr-book-cover">
          <PictureImage path={cover.full_path} alt={cover.alt} eager />
        </div>
      )}
      <header className="chr-book-head">
        <span className="chr-book-numeral">
          {chapter.episode
            ? t('book.chapterLineEpisode', { word, episode: chapter.episode })
            : t('book.chapterLine', { word })}
        </span>
        <h2
          id={`chr-book-title-${page.id}`}
          className={`user-copy${page.title.trim() ? '' : ' is-untitled'}`}
        >
          {page.title.trim() || t('book.untitled')}
        </h2>
        {(when || by) && (
          <span className="chr-book-meta user-copy">
            {when}
            {when && by && ' · '}
            {by}
          </span>
        )}
        {page.summary.trim() && <ChapterSummary text={page.summary} />}
      </header>
      <div className="chr-book-rule" aria-hidden="true" />
      {compare !== null ? (
        <>
          <Compare page={page} version={compare} context={context} />
          {compareBar}
        </>
      ) : (
        <>
          <BookBody doc={page.body} context={context} />
          {changes}
          {sessionNotes}
        </>
      )}
    </article>
  )
}

/** Someone else holds the pen (L6 A): ask for the turn, or take it after two minutes. */
function PenNotice({
  id,
  pen,
  chapter,
  dm,
  writer,
  onTake,
  onAsk,
}: {
  id: string
  pen: PenState
  chapter: Chapter
  dm: boolean
  writer: string
  onTake: () => void
  onAsk: () => void
}) {
  const { t } = useTranslation()
  const seconds = Math.ceil(pen.takeIn / 1000)
  const wait = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  const free = pen.idle || (pen.asked && pen.takeIn === 0)
  const line = pen.asked
    ? pen.takeIn > 0
      ? t('book.askedWait', { time: wait })
      : t('book.askedReady')
    : chapter.request
      ? t('book.otherAsked', { name: authorName(t, chapter.request.by) })
      : null
  const who = t(pen.idle ? 'book.writingIdle' : 'book.writing', { name: writer })
  // The live region says what changed; the clock ticks outside it so it is not read every second.
  const spoken = [
    who,
    pen.asked
      ? t(pen.takeIn > 0 ? 'book.askedPending' : 'book.askedReady')
      : chapter.request
        ? t('book.otherAsked', { name: authorName(t, chapter.request.by) })
        : null,
  ]
    .filter(Boolean)
    .join('. ')
  return (
    <div className="chr-book-pen" id={id} tabIndex={-1}>
      <VisuallyHidden role="status">{spoken}</VisuallyHidden>
      <span className="chr-book-pen-who user-copy" aria-hidden="true">
        {who}
        {line && <small>{line}</small>}
      </span>
      <span className="chr-book-pen-actions">
        {!pen.asked && !pen.idle && (
          <Button variant="default" size="compact-md" mih={44} onClick={onAsk}>
            {t('book.ask')}
          </Button>
        )}
        {(free || dm) && (
          <Button variant="default" size="compact-md" mih={44} onClick={onTake}>
            {t('book.takeNow')}
          </Button>
        )}
      </span>
    </div>
  )
}

/** The page with an older version's changes marked in place (L7 A). */
function Compare({
  page,
  version,
  context,
}: {
  page: ChapterPage
  version: number
  context: BookContext
}) {
  const { t, i18n } = useTranslation()
  const older = useVersion(page.id, version)
  const loaded = older.data !== undefined
  // The first change comes into view, so a long chapter does not hide what the version changed.
  useEffect(() => {
    if (!loaded) return
    document
      .querySelector('.chr-book-text.chr-book-compare :is(ins, del)')
      ?.scrollIntoView({ block: 'center' })
  }, [loaded, version])
  if (!older.data) return <Loader aria-label={t('common.loading')} />
  const name = (id: string) => context.people.get(id)?.name ?? t('book.mentionUnknown')
  const blocks = compareDocs(older.data.body, page.body, name)
  const time = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(Date.parse(older.data.updated_at))
  return (
    <>
      <p className="chr-book-compare-note chr-book-compare">
        <span>{t('book.versionCompare', { time })}</span>
        <ins>{t('book.versionLegend.ins')}</ins>
        <del>{t('book.versionLegend.del')}</del>
      </p>
      <BookCompare blocks={blocks} />
    </>
  )
}

const useWhen = () => {
  const { i18n } = useTranslation()
  return (at: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
      Date.parse(at),
    )
}

/** Restores a version as a new one, with Undo back to what the chapter said before. */
function useRestore(page: ChapterPage) {
  const { t } = useTranslation()
  const list = useVersions(page.id)
  const writes = useBookWrites()
  const failed = useBookFailed()
  const undoNotice = useUndoNotice()
  const when = useWhen()
  const restore = (id: number, revision: number) =>
    writes.restore.mutateAsync({ id: page.id, version: id, revision })
  return {
    pending: writes.restore.isPending,
    run: async (id: number) => {
      const newest = list.data?.[0]
      const chosen = list.data?.find((v) => v.id === id)
      if (!newest || !chosen) return false
      try {
        const saved = await restore(chosen.id, page.revision)
        undoNotice(
          t('book.versionRestoredNotice', { time: when(chosen.updated_at) }),
          async () => {
            try {
              await restore(newest.id, saved.revision)
            } catch (error) {
              failed(error)
            }
          },
          false,
          // The phone's comparison closes on restore: the keyboard goes back to Versions.
          () =>
            document.getElementById(`chr-book-versions-${page.id}`)?.focus({ preventScroll: true }),
        )
        return true
      } catch (error) {
        failed(error)
        return false
      }
    },
  }
}

/** The phone's way out of a comparison: restore it, or go back to the chapter as it is. */
function CompareBar({
  page,
  version,
  busy,
  onBack,
}: {
  page: ChapterPage
  version: number
  busy: string | null
  onBack: () => void
}) {
  const { t } = useTranslation()
  const restore = useRestore(page)
  return (
    <div className="chr-book-comparebar">
      {busy ? (
        <Text size="sm" c="dimmed" mr="auto">
          {t('book.versionBusy', { name: busy })}
        </Text>
      ) : (
        <Button
          loading={restore.pending}
          mih={44}
          onClick={async () => {
            if (await restore.run(version)) onBack()
          }}
        >
          {t('book.versionRestore')}
        </Button>
      )}
      <Button variant="default" mih={44} onClick={onBack}>
        {t('book.versionBack')}
      </Button>
    </div>
  )
}

function VersionsPanel({
  page,
  busy,
  selected,
  onSelect,
  onRestored,
}: {
  page: ChapterPage
  busy: string | null
  selected: number | null
  onSelect: (id: number | null) => void
  onRestored: () => void
}) {
  const { t } = useTranslation()
  const list = useVersions(page.id)
  const restore = useRestore(page)
  const writes = useBookWrites()
  const failed = useBookFailed()
  const dm = useChronicleAccess().campaign.role === 'dm'
  const when = useWhen()
  const listRef = useRef<HTMLOListElement>(null)
  const [focusNow, setFocusNow] = useState(false)
  // After a restore the new version heads the list: the keyboard lands on it.
  useEffect(() => {
    if (!focusNow) return
    const first = listRef.current?.querySelector('button')
    if (first && first.dataset.version === String(list.data?.[0]?.id)) {
      first.focus()
      setFocusNow(false)
    }
  }, [focusNow, list.data])
  if (list.isPending) return <Loader aria-label={t('common.loading')} />
  const versions = list.data ?? []
  if (versions.length === 0) return <Text c="dimmed">{t('book.versionsEmpty')}</Text>
  const newest = versions[0]!
  const chosen = versions.find((v) => v.id === selected)
  const source = (id: number | null) => {
    const found = versions.find((v) => v.id === id)
    return found
      ? t('book.versionRestored', { time: when(found.updated_at) })
      : t('book.versionRestoredOld')
  }
  return (
    <Stack gap="md">
      <ol className="chr-book-versions" ref={listRef}>
        {versions.map((version) => (
          <li key={version.id}>
            <button
              type="button"
              data-version={version.id}
              aria-pressed={
                version.id === selected || (selected === null && version.id === newest.id)
              }
              disabled={version.redacted}
              onClick={() => onSelect(version.id === newest.id ? null : version.id)}
            >
              <span>
                {version.id === newest.id ? t('book.versionNow') : when(version.updated_at)}
              </span>
              <small className="user-copy">
                {version.redacted
                  ? t('chronicles.redacted')
                  : authorName(t, version.author) +
                    (version.action === 'restore' ? ` · ${source(version.restored_from)}` : '')}
              </small>
            </button>
          </li>
        ))}
      </ol>
      {busy ? (
        <Text size="sm" c="dimmed">
          {t('book.versionBusy', { name: busy })}
        </Text>
      ) : (
        chosen &&
        !chosen.redacted && (
          <Group gap="xs">
            <Button
              loading={restore.pending}
              onClick={async () => {
                if (!(await restore.run(chosen.id))) return
                onRestored()
                setFocusNow(true)
              }}
            >
              {t('book.versionRestore')}
            </Button>
            {dm && (
              <RedactButton
                pending={writes.redact.isPending}
                onRedact={() =>
                  writes.redact
                    .mutateAsync({ id: page.id, version: chosen.id })
                    .then(() => onSelect(null))
                    .catch(failed)
                }
              />
            )}
          </Group>
        )
      )}
    </Stack>
  )
}

function VersionsSide({
  label,
  closeLabel,
  onClose,
  children,
}: {
  label: string
  closeLabel: string
  onClose: () => void
  children: ReactNode
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  // Escape closes the panel wherever the keyboard is, unless a menu, sheet or dialog is open.
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (
        document.querySelector(
          '.mantine-Modal-content, .mantine-Drawer-content, [data-menu-dropdown], .chr-book-menu',
        )
      )
        return
      event.preventDefault()
      close.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <aside className="chr-book-side" aria-label={label}>
      <header>
        <h3 ref={heading} tabIndex={-1}>
          {label}
        </h3>
        <button type="button" className="chr-book-tool" aria-label={closeLabel} onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </header>
      {children}
    </aside>
  )
}

/** B12 A: from a mention, change the person's world at the chapter's episode. */
function MentionActions({
  person,
  onAction,
}: {
  person: Person
  onAction: (kind: 'status' | 'milestone' | 'thread', person: Person) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="chr-book-mention-acts" role="group" aria-label={t('book.world.actions')}>
      <button type="button" className="chr-book-link" onClick={() => onAction('status', person)}>
        <RefreshCw aria-hidden="true" />
        {t('book.world.changeStatus')}
      </button>
      <button type="button" className="chr-book-link" onClick={() => onAction('milestone', person)}>
        <Flag aria-hidden="true" />
        {t('book.world.addMilestone')}
      </button>
      <button type="button" className="chr-book-link" onClick={() => onAction('thread', person)}>
        <GitBranchPlus aria-hidden="true" />
        {t('book.world.newThread')}
      </button>
    </div>
  )
}
