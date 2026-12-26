import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, Stack, Text, VisuallyHidden } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { UnsavedDialog } from '@/shared/ui/unsaved-dialog'
import { useKeptNotice, useWaysOut } from '@/shared/ui/use-ways-out'
import { chroniclesQuery, useChronicleAccess } from '../api'
import { useBook, useBookWrites } from '../book-api'
import { bookCode, nextEpisode, penState, type Book, type Chapter } from '../domain/book'
import type { Episode } from '../domain/chronicle'
import { chroniclesPath, episodePath, placePath, type WriteTarget } from '../domain/episode-route'
import { cleanSummary, summaryCount } from '../domain/summary'
import {
  baseOf,
  chapterOfEpisode,
  clearSummaryCopy,
  mineOver,
  openSummary,
  readSummaryCopy,
  sameText,
  textOf,
  writeSummaryCopy,
  type SummaryBase,
  type SummaryText,
} from '../domain/summary-draft'
import {
  canSend,
  losesOnLeaving,
  mustAsk,
  startSummary,
  summaryFlow,
  summaryLine,
  type SummaryAsk,
  type SummaryFocus,
} from '../domain/summary-flow'
import { useBookFailed } from './feedback'
import { PenAsked, PenNotice } from './pen-notice'
import { SummaryBox } from './summary-box'
import { SummaryConflict } from './summary-conflict'
import { chapterIn, useSendSummary } from './use-send-summary'
import { useTick } from './use-tick'
import { authorName } from './words'
import './book.css'
import './summary-editor.css'

/**
 * RYT-258 (H7 A): writes an episode's title, summary and picture. The whole screen on a phone, a
 * column of the page from a tablet up. `ui/episode-write.tsx` mounts it.
 */
export function SummaryEditor({ target }: { target: WriteTarget }) {
  // Another episode is another page: nothing of the one before may be saved into it.
  return <Loaded key={JSON.stringify(target)} target={target} />
}

type Start = { chapter: Chapter | undefined; episode: number | null }

function Loaded({ target }: { target: WriteTarget }) {
  const { t } = useTranslation()
  const { campaign, userId, open } = useChronicleAccess()
  const navigate = useNavigate()
  const book = useBook()
  const { data: chronicle } = useQuery({
    ...chroniclesQuery(userId, campaign.id),
    enabled: open,
  })
  // What it opened on: a chapter deleted while its summary is being written does not take the box
  // away, and "the next episode" does not move on when someone else tells one.
  const [start, setStart] = useState<Start | null>(null)
  if (!start && book.data && chronicle) {
    if ('chapterId' in target) {
      const chapter = book.data.chapters.find((c) => c.id === target.chapterId)
      if (chapter) setStart({ chapter, episode: chapter.episode })
    } else {
      const episode = target.episode ?? nextEpisode(book.data, chronicle.episodes)
      setStart({ chapter: chapterOfEpisode(book.data.chapters, episode), episode })
    }
  }
  if (start && book.data && chronicle)
    return (
      <Writer
        start={start}
        book={book.data}
        skew={Date.parse(book.data.now) - book.dataUpdatedAt}
        reload={async () => {
          const { data, isError } = await book.refetch()
          return isError ? undefined : data
        }}
        episodes={chronicle.episodes}
      />
    )
  const number = 'chapterId' in target ? null : target.episode
  return (
    <Frame
      title={number === null ? t('cover.write.text') : t('cover.episode', { number })}
      onCancel={() => void navigate(chroniclesPath(campaign.id), { replace: true })}
    >
      {book.data && chronicle ? (
        <Text>{t('cover.gone')}</Text>
      ) : book.isError ? (
        <Alert color="red" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t('chronicles.loadError.book')}</Text>
            <Button size="sm" mih={44} variant="default" onClick={() => void book.refetch()}>
              {t('common.retry')}
            </Button>
          </Stack>
        </Alert>
      ) : (
        <div className="sum-loading" role="status" aria-label={t('common.loading')}>
          <Skeleton className="sum-loading-title" />
          <Skeleton className="sum-loading-text" />
        </div>
      )}
    </Frame>
  )
}

/** The page: Cancelar, the episode and Guardar over what is being read, written or chosen. */
function Frame({
  title,
  onCancel,
  save,
  line,
  quiet = false,
  choosing = false,
  children,
}: {
  title: string
  onCancel: () => void
  save?: ReactNode
  line?: ReactNode
  /** The line is only seen: it changes with every letter. */
  quiet?: boolean
  choosing?: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className={`sum-editor${choosing ? ' is-choosing' : ''}`}>
      <div className="sum-sheet">
        <div className="sum-top">
          <div className="sum-bar">
            <Button variant="subtle" color="gray" px={8} mih={44} onClick={onCancel}>
              {t('cover.write.cancel')}
            </Button>
            <h1>{title}</h1>
            {save}
          </div>
          <div role="status">{line && !quiet && <p className="sum-line">{line}</p>}</div>
          {line && quiet && (
            <p className="sum-line is-over" aria-hidden="true">
              {line}
            </p>
          )}
        </div>
        <div className="sum-body">{children}</div>
      </div>
    </div>
  )
}

function Writer({
  start,
  book,
  skew,
  reload,
  episodes,
}: {
  start: Start
  book: Book
  skew: number
  reload: () => Promise<Book | undefined>
  episodes: Episode[]
}) {
  const { t, i18n } = useTranslation()
  const { campaign, userId: me } = useChronicleAccess()
  const navigate = useNavigate()
  const { pen: penWrite } = useBookWrites()
  const penFailed = useBookFailed()
  const { episode } = start
  // T3: with Crónicas on, the table reads every summary and there is nothing to choose.
  const boxed = campaign.role === 'dm' && !(campaign.player_modules ?? []).includes('chronicles')
  const place = {
    userId: me,
    campaignId: campaign.id,
    chapterId: start.chapter?.id ?? null,
    episode,
  }

  const openOn = (chapter: Chapter | undefined) =>
    openSummary(
      chapter
        ? baseOf(chapter, boxed)
        : {
            id: crypto.randomUUID(),
            revision: null,
            text: {
              title: episodes.find((e) => e.number === episode)?.title ?? '',
              summary: '',
              cover: null,
              share: boxed ? false : null,
            },
          },
      chapter,
      readSummaryCopy(place),
    )
  const [first] = useState(() => openOn(start.chapter))
  const [base, setBase] = useState<SummaryBase>(first.base)
  const [mine, setMine] = useState<SummaryText>(first.mine)
  const [restored, setRestored] = useState(first.restored)
  /** Whether this device keeps what is typed: a full or blocked storage does not. */
  const [safe, setSafe] = useState(true)
  /** The share box as ticked beside both texts; until then it says what their text has. */
  const [shareMine, setShareMine] = useState<boolean | null>(null)

  const current = chapterIn(book.chapters, base, episode)
  const now = useTick(!!current?.writer && current.writer.id !== me)
  const pen = current ? penState(current, me, now, skew) : null
  const other = pen?.holder === 'other'

  const [flow, dispatch] = useReducer(summaryFlow, null, () =>
    startSummary({
      held: other && !pen.idle,
      clash: first.clash,
      titled: first.mine.title.trim() !== '',
      online: navigator.onLine,
    }),
  )
  const changed = !sameText(mine, base.text)
  const { level, excess } = summaryCount(mine.summary)
  const empty = base.revision === null && cleanSummary(mine.summary) === ''
  const ready = canSend(flow) && level !== 'over'

  // ---------- Where the keyboard goes ----------
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const choiceRef = useRef<HTMLHeadingElement>(null)
  const { focus } = flow
  useEffect(() => {
    if (!focus) return
    const at: Record<SummaryFocus, () => HTMLElement | null> = {
      title: () => titleRef.current,
      text: () => {
        const field = textRef.current
        if (field && document.activeElement !== field)
          field.setSelectionRange(field.value.length, field.value.length)
        return field
      },
      pen: () => document.getElementById(penId),
      choice: () => choiceRef.current,
      heading: () => {
        // The episode's page is another component's: its heading only takes focus from here.
        const heading = document.getElementById('cov-episode-title')
        if (heading && !heading.hasAttribute('tabindex')) heading.tabIndex = -1
        return heading
      },
    }
    focusWhenReady(at[focus.on], {
      ...(focus.soft ? { from: null } : {}),
      // A question just answered hands the keyboard back to a button of this page, which is going.
      ...(focus.on === 'heading' ? { leaving: '[role="dialog"], .sum-editor' } : {}),
    })
  }, [focus])
  // The control in use goes with this page a frame before the next one takes the keyboard.
  useLayoutEffect(
    () => () => document.getElementById('main-content')?.focus({ preventScroll: true }),
    [],
  )

  // ---------- The connection ----------
  useEffect(() => {
    const tell = () => dispatch({ type: 'connection', online: navigator.onLine })
    window.addEventListener('online', tell)
    window.addEventListener('offline', tell)
    return () => {
      window.removeEventListener('online', tell)
      window.removeEventListener('offline', tell)
    }
  }, [])

  // ---------- The pen ----------
  const alive = useRef(false)
  /** The chapter whose pen this page took: given back on leaving. */
  const penOn = useRef<string | null>(null)
  const setPen = useRef(penWrite.mutateAsync)
  const typed = useRef(changed)
  useEffect(() => {
    setPen.current = penWrite.mutateAsync
    typed.current = changed
  })
  const release = (id: string) =>
    void setPen.current({ id, action: 'release' }).catch(() => undefined)
  const take = async (id: string) => {
    await setPen.current({ id, action: 'take' })
    if (alive.current) penOn.current = id
    else release(id)
  }
  // Without the pen the box still opens: the save asks for it again and says who has it.
  const takeQuietly = (id: string) =>
    void take(id).catch((error: unknown) => {
      if (bookCode(error) === 'pen') dispatch({ type: 'penHeld', typed: typed.current })
    })
  useEffect(() => {
    alive.current = true
    // The server already has what this copy held.
    if (first.restored === null) clearSummaryCopy(place)
    // Come back from memory alone, it is still not kept.
    else keep(first.mine, first.base)
    if (flow.phase === 'writing' && base.revision !== null) takeQuietly(base.id)
    return () => {
      alive.current = false
      if (penOn.current) release(penOn.current)
      penOn.current = null
    }
    // On opening and on leaving only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const begin = () => {
    const opened = openOn(current)
    setBase(opened.base)
    setMine(opened.mine)
    setRestored(opened.restored)
    dispatch({
      type: 'turn',
      titled: opened.mine.title.trim() !== '',
      clash: opened.clash,
    })
  }
  const reading = flow.phase === 'reading'
  useEffect(() => {
    // They finished, or handed the pen over: the box is what this page was opened for.
    if (reading && !other) {
      begin()
      if (current) takeQuietly(current.id)
    }
    if (!other) dispatch({ type: 'freed' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading, other])

  // ---------- Ways out ----------
  const written = {
    unsaved: changed && !flow.done && flow.phase !== 'reading',
    stored: safe,
  }
  /** What the question on screen is about to do. */
  const then = useRef<() => void>(() => undefined)
  const ways = useWaysOut(losesOnLeaving(written), (way, go) => askOr({ about: 'leave', way }, go))
  useKeptNotice(() => written.unsaved && written.stored && readSummaryCopy(place) !== null)
  /** This page's own moves: nothing holds them, and Back does not return to a finished page. */
  const move = (to: string) => void ways.leave(() => void navigate(to, { replace: true }))

  // ---------- The text ----------
  const keep = (text: SummaryText, on: SummaryBase) => {
    if (sameText(text, on.text)) {
      clearSummaryCopy(place)
      setSafe(true)
    } else setSafe(writeSummaryCopy(place, { ...on, mine: text, at: Date.now() }))
  }
  const change = (text: SummaryText) => {
    setMine(text)
    keep(text, base)
  }
  // Nothing typed yet: the box follows what the table saves.
  if (
    flow.phase === 'writing' &&
    !flow.busy &&
    !changed &&
    current &&
    current.revision !== base.revision
  ) {
    const next = baseOf(current, boxed)
    setBase(next)
    setMine(next.text)
  }

  const sendSummary = useSendSummary({
    me,
    episode,
    newest: Math.max(0, ...episodes.map((e) => e.number)),
    boxed,
    reload: async () => (await reload())?.chapters,
  })
  const send = async (from: SummaryBase, text: SummaryText) => {
    dispatch({ type: 'save' })
    const sent = await sendSummary(from, text, book.chapters)
    if ('code' in sent) {
      setBase(sent.base)
      return dispatch({ type: 'refused', code: sent.code })
    }
    penOn.current = null
    clearSummaryCopy(place)
    if (!alive.current) return
    dispatch({ type: 'saved' })
    move(episodePath(campaign.id, sent.chapter.id))
  }
  const save = () => {
    if (ready && changed && !empty) void send(base, mine)
  }

  // ---------- Both texts ----------
  const theirs = current ? textOf(current, boxed) : null
  const over = theirs ? mineOver(base.text, mine, theirs) : mine
  const merged = { ...over, share: over.share === null ? null : (shareMine ?? over.share) }
  const canKeep = ready && (!other || pen.idle || book.dm || (pen.asked && pen.takeIn === 0))
  const keepMine = () => {
    if (!canKeep) return
    // Written over the text on screen, not over one that arrives later.
    const on: SummaryBase = current
      ? baseOf(current, boxed)
      : { ...base, id: crypto.randomUUID(), revision: null }
    setBase(on)
    setMine(merged)
    keep(merged, on)
    void send(on, merged)
  }
  const keepTheirs = () => {
    if (flow.busy || !current) return
    clearSummaryCopy(place)
    dispatch({ type: 'keepTheirs' })
    move(episodePath(campaign.id, current.id))
  }
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(cleanSummary(text))
      notifications.show({ message: t('cover.write.copied') })
      return true
    } catch {
      notifications.show({ color: 'red', message: t('cover.write.copyFailed') })
      return false
    }
  }
  const asChapter = async () => {
    if (!(await copy(mine.summary))) return
    const chapter = current ? `?c=${current.id}` : ''
    // The text goes along on the clipboard, so nothing is asked.
    void ways.leave(() => void navigate(`${placePath(campaign.id, 'book')}${chapter}`))
  }

  // ---------- Leaving ----------
  /** Does it, or asks first when it loses something typed (`mustAsk`). */
  const askOr = (ask: SummaryAsk, go: () => void, unsaved = written.unsaved) => {
    const now = { ...written, unsaved }
    if (!mustAsk(flow, ask, now)) return go()
    then.current = go
    dispatch({ type: 'ask', ask, written: now })
  }
  const out = () =>
    move(start.chapter ? episodePath(campaign.id, start.chapter.id) : chroniclesPath(campaign.id))
  const startOver = () => {
    change(base.text)
    setRestored(null)
    focusWhenReady(() => textRef.current)
  }
  const go = () => {
    const { asking } = flow
    dispatch({ type: 'answered' })
    if (asking?.about === 'cancel') clearSummaryCopy(place)
    if (asking?.about !== 'leave') return then.current()
    // Choosing a Player may be given up: the text stays until the page is really gone.
    if (asking.way !== 'view') clearSummaryCopy(place)
    void ways.leave(then.current, asking.way === 'view')
  }
  const stay = () => {
    dispatch({ type: 'answered' })
    ways.stay()
  }

  // ---------- The page ----------
  const problem = summaryLine(flow, { over: level === 'over', unkept: losesOnLeaving(written) })
  const line =
    problem === 'offline'
      ? t(safe ? 'cover.write.offline' : 'cover.write.offlineUnsafe')
      : problem === 'over'
        ? t('cover.write.over', { count: excess })
        : problem === 'unkept'
          ? t('cover.write.noCopy')
          : problem
            ? t(`book.saveError.${problem}`)
            : null
  const writer = current ? authorName(t, current.writer) : ''
  const notice = current && pen && other && (
    <PenNotice
      id={penId}
      pen={pen}
      chapter={current}
      dm={book.dm}
      writer={writer}
      onTake={() => {
        // Beside both texts it only takes the pen: which text stays is still to choose.
        void take(current.id).then(() => {
          if (flow.phase === 'reading') begin()
        }, penFailed)
      }}
      onAsk={() => {
        void setPen
          .current({ id: current.id, action: 'request' })
          .then(() => focusWhenReady(() => document.getElementById(penId)), penFailed)
      }}
    />
  )
  const heading = episode === null ? t('cover.write.text') : t('cover.episode', { number: episode })
  const off = !ready || !changed || empty

  return (
    <>
      <Frame
        title={heading}
        choosing={flow.phase === 'choosing'}
        line={line}
        // The count already says it once, on passing the limit.
        quiet={problem === 'over'}
        onCancel={() => askOr({ about: 'cancel' }, out)}
        save={
          flow.phase === 'writing' && (
            <Button
              mih={44}
              px={16}
              className="sum-save"
              aria-disabled={off || undefined}
              aria-busy={flow.busy || undefined}
              onClick={save}
            >
              {t(flow.busy ? 'book.saving' : 'cover.write.save')}
            </Button>
          )
        }
      >
        <VisuallyHidden role="status">{flow.busy ? t('book.saving') : ''}</VisuallyHidden>
        {flow.phase === 'reading' && current ? (
          <div className="sum-read">
            {notice}
            <h2 className="user-copy">{current.title.trim() || t('book.untitled')}</h2>
            <p className="user-copy">{current.summary}</p>
          </div>
        ) : flow.phase === 'choosing' ? (
          <SummaryConflict
            title={
              other
                ? t('cover.conflict.held')
                : current?.updated_by
                  ? t('cover.conflict.title', { name: authorName(t, current.updated_by) })
                  : t('cover.conflict.titleUnknown')
            }
            headingRef={choiceRef}
            notice={notice}
            theirs={theirs}
            mine={merged}
            busy={flow.busy}
            canKeepMine={canKeep}
            onShare={setShareMine}
            onKeepMine={keepMine}
            onKeepTheirs={() => askOr({ about: 'theirs' }, keepTheirs)}
            onCopyMine={() => void copy(merged.summary)}
          />
        ) : (
          <>
            {pen?.askedBy && current && (
              <PenAsked
                by={pen.askedBy}
                // Handing it over saves first, as in the Libro: the save gives it to who asked.
                blocked={flow.busy || (changed && off)}
                onGive={() => {
                  if (changed) return save()
                  penOn.current = null
                  void setPen.current({ id: current.id, action: 'release' }).then(() => {
                    dispatch({ type: 'penHeld', typed: typed.current })
                  }, penFailed)
                }}
                onKeep={() => {
                  textRef.current?.focus()
                  void setPen.current({ id: current.id, action: 'keep' }).catch(penFailed)
                }}
              />
            )}
            {restored !== null && (
              <div className="chr-book-pen" role="status">
                <span className="chr-book-pen-who">
                  {t('book.draftBack', {
                    time: new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' }).format(
                      restored,
                    ),
                  })}
                </span>
                <span className="chr-book-pen-actions">
                  <Button
                    variant="default"
                    size="compact-md"
                    mih={44}
                    aria-disabled={flow.busy || undefined}
                    onClick={() => {
                      if (!flow.busy)
                        askOr({ about: 'restart' }, startOver, !sameText(mine, first.mine))
                    }}
                  >
                    {t('book.discard')}
                  </Button>
                </span>
              </div>
            )}
            <SummaryBox
              value={mine}
              onChange={change}
              episode={episode}
              busy={flow.busy}
              titleRef={titleRef}
              textRef={textRef}
              onAsChapter={() => void asChapter()}
            />
          </>
        )}
      </Frame>
      <UnsavedDialog
        opened={flow.asking !== null}
        body={
          flow.asking?.about === 'theirs'
            ? t('cover.conflict.losesMine')
            : flow.asking?.about === 'leave'
              ? t('cover.write.leaveLoses')
              : undefined
        }
        onStay={stay}
        onGo={go}
      />
    </>
  )
}

const penId = 'sum-pen'
