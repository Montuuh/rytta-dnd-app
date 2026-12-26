import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, Checkbox, NumberInput, Paper, Stack, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery } from '@tanstack/react-query'
import { Flag, ImageIcon, Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { footRoom } from '@/shared/ui/foot-room'
import { UnsavedDialog } from '@/shared/ui/unsaved-dialog'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { chroniclesQuery, useChronicleAccess } from '../api'
import { useBook, useBookWrites } from '../book-api'
import { bookCode, penState, type Book, type BookErrorCode, type Chapter } from '../domain/book'
import type { Chronicle } from '../domain/chronicle'
import { episodePath, placePath, writeEpisodePath } from '../domain/episode-route'
import { resumeStep, type ChapterStepDraft } from '../domain/close-copy'
import { plainNote, type Live, type LiveNote, type LiveSession } from '../domain/live'
import { cleanSummary, draftFromNotes, summaryCount } from '../domain/summary'
import {
  closeEpisode,
  closeStart,
  closeTarget,
  closeVerdict,
  foldable,
  nothingToTell,
  savedAsSent,
} from '../domain/summary-close'
import {
  baseOf,
  mineOver,
  sameText,
  textOf,
  writeSummaryCopy,
  type SummaryBase,
  type SummaryText,
} from '../domain/summary-draft'
import {
  canSend,
  mustAsk,
  startSummary,
  summaryFlow,
  summaryLine,
  type SummaryAsk,
} from '../domain/summary-flow'
import { useMadeByClose, useSessionNotes } from '../live-api'
import { useBookFailed } from './feedback'
import { useLiveTools, type LiveTools } from './live-context'
import { PenNotice } from './pen-notice'
import { SummaryBox } from './summary-box'
import { SummaryConflict } from './summary-conflict'
import { useSendSummary } from './use-send-summary'
import { useTick } from './use-tick'
import { authorName } from './words'
import './book.css'
import './live.css'

/** Where the close leaves the DM: the episode it told, or null when it told none. */
export type ClosedEpisode = { href: string; episode: number } | null

export type SessionChapterStepProps = {
  draft: ChapterStepDraft | null
  onDraft: (draft: ChapterStepDraft) => void
  /** Saves the DM's journal, once; false when it could not, which the page says. */
  saveJournal: () => Promise<boolean>
  /** Ends the game where no session is closed; false when it could not, which the page says. */
  finishGame: () => Promise<boolean>
  onBack?: () => void
  onDone: (told: ClosedEpisode) => void
  /** Whether this device keeps what is typed until it is saved. */
  safe: boolean
  /** Something of the close is unsaved and not kept either. */
  unkept: boolean
  /** The text goes on in the editor: the close keeps no copy of its own, and `go` leaves it. */
  onHandedOver: (go: () => void) => void
  /** What the page asks besides the episode, under its text: never while two texts are in sight. */
  after?: ReactNode
  /** One line of that, over the buttons that finish. */
  foot?: ReactNode
  /** What the page could not do, beside the button that tries again. */
  trouble?: ReactNode
}

/**
 * The last step of the session's close (H5): the episode's summary, which the whole table reads as
 * "La última vez" once it is saved (T2). With an open session its notes become the chapter's text
 * (T4). `ui/summary-editor.tsx` writes the same summary on any other day.
 */
export function SessionChapterStep(props: SessionChapterStepProps) {
  const { t } = useTranslation()
  const { campaign, userId, open } = useChronicleAccess()
  const tools = useLiveTools()
  const book = useBook()
  const cast = useQuery({ ...chroniclesQuery(userId, campaign.id), enabled: open })
  const live = tools?.live
  const { draft, onDraft } = props

  const ready = Boolean(live?.data && book.data && cast.data)
  useEffect(() => {
    if (!live?.data || !book.data || !cast.data) return
    const { session } = live.data
    if (draft?.back) return onDraft(resumeStep(draft, session, crypto.randomUUID()))
    if (draft) return
    onDraft({
      session,
      chapterId: crypto.randomUUID(),
      episode: closeEpisode({ session, book: book.data, episodes: cast.data.episodes }),
      typed: null,
      skip: [],
    })
  }, [book.data, cast.data, draft, live?.data, onDraft])

  if (tools && draft && !draft.back && live?.data && book.data && cast.data)
    return (
      <Closing
        {...props}
        draft={draft}
        tools={tools}
        live={live.data}
        chronicle={cast.data}
        book={book.data}
        skew={Date.parse(book.data.now) - book.dataUpdatedAt}
        reload={async () => {
          const { data, isError } = await book.refetch()
          return isError ? undefined : data
        }}
      />
    )
  const failed = !ready && [live, book, cast].some((query) => query?.isError && !query.data)
  return (
    <>
      <Paper p="md">
        {failed ? (
          <Alert color="red" role="alert">
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{t('chronicles.loadError.book')}</Text>
              <Button
                mih={44}
                variant="default"
                onClick={() => {
                  for (const query of [live, book, cast]) if (query?.isError) void query.refetch()
                }}
              >
                {t('common.retry')}
              </Button>
            </Stack>
          </Alert>
        ) : (
          <Waiting />
        )}
      </Paper>
      {props.after}
      <div className="session-foot" ref={footRoom}>
        {props.trouble}
        {props.foot}
        <div className="session-actions">
          {props.onBack && (
            <Button variant="subtle" onClick={props.onBack}>
              {t('session.back')}
            </Button>
          )}
          {failed && (
            <Button
              variant="default"
              onClick={async () => {
                if ((await props.saveJournal()) && (await props.finishGame())) props.onDone(null)
              }}
            >
              {t('session.closeWithoutChapter')}
            </Button>
          )}
        </div>
      </div>
    </>
  )
}

function Waiting() {
  const { t } = useTranslation()
  return (
    <div className="sum-loading" role="status" aria-label={t('common.loading')}>
      <Skeleton className="sum-loading-title" />
      <Skeleton className="sum-loading-text" />
    </div>
  )
}

const penId = 'close-pen'
const today = () => new Intl.DateTimeFormat('en-CA').format(new Date())
/** Someone else is writing it: they saved or took the pen less than two minutes ago. */
const heldByOther = (chapter: Chapter | undefined, me: string, skew: number) => {
  const state = chapter ? penState(chapter, me, Date.now(), skew) : null
  return state?.holder === 'other' && !state.idle
}
const skewOf = (book: Book) => Date.parse(book.now) - Date.now()
const stamped = (base: SummaryBase, mine: SummaryText) => ({ ...base, mine, at: Date.now() })

function Closing({
  draft,
  onDraft,
  saveJournal,
  finishGame,
  onBack,
  onDone,
  safe,
  unkept,
  onHandedOver,
  after,
  foot,
  trouble,
  tools,
  live,
  chronicle,
  book,
  skew,
  reload,
}: SessionChapterStepProps & {
  draft: ChapterStepDraft
  tools: LiveTools
  live: Live
  chronicle: Chronicle
  book: Book
  /** The server's clock minus this device's, for the pen's two minutes. */
  skew: number
  reload: () => Promise<Book | undefined>
}) {
  const { t } = useTranslation()
  const { campaign, userId: me } = useChronicleAccess()
  const navigate = useNavigate()
  const { pen: penWrite } = useBookWrites()
  const penFailed = useBookFailed()
  const madeByClose = useMadeByClose()
  const { session, episode } = draft
  // T3: with Crónicas off for Players the DM says whether they read it, and that is all they read.
  const boxed = !(campaign.player_modules ?? []).includes('chronicles')

  // ---------- Which chapter it writes in ----------
  const candidate = session ? foldable(book.chapters, episode) : undefined
  const origin = useSessionNotes(candidate?.id ?? null)
  // Until it is known whose chapter it is, the box waits: it may hold their text.
  const asking = candidate !== undefined && origin.isPending
  const target = closeTarget({
    chapters: book.chapters,
    episode,
    live: session !== null,
    made: origin.data ? origin.data.session !== null : false,
  })
  const notes = live.session && live.session.id === session?.id ? live.notes : []
  // T7: the night's shared notes as they were when the step opened, so nothing moves under the DM.
  const [fromNotes] = useState(() => draftFromNotes(notes, chronicle.people))
  const start = closeStart({
    target,
    id: draft.chapterId,
    title: chronicle.episodes.find((e) => e.number === episode)?.title ?? '',
    boxed,
    draft: fromNotes,
  })
  const base = draft.typed?.base ?? start.base
  const mine = draft.typed?.text ?? start.mine
  const setEpisode = (number: number) => {
    if (number === episode) return
    onDraft({
      ...draft,
      episode: number,
      // What was typed for one episode was not typed over what another one already says.
      typed: draft.typed && {
        base: {
          id: draft.chapterId,
          revision: null,
          text: { title: '', summary: '', cover: null, share: boxed ? false : null },
        },
        text: { ...draft.typed.text, cover: null },
      },
    })
  }

  // ---------- Its pen ----------
  const now = useTick(!!target?.writer && target.writer.id !== me)
  const pen = target ? penState(target, me, now, skew) : null
  const other = pen?.holder === 'other'
  const [flow, dispatch] = useReducer(summaryFlow, null, () =>
    startSummary({ held: false, clash: false, titled: true, online: navigator.onLine }),
  )
  useEffect(() => {
    const tell = () => dispatch({ type: 'connection', online: navigator.onLine })
    window.addEventListener('online', tell)
    window.addEventListener('offline', tell)
    return () => {
      window.removeEventListener('online', tell)
      window.removeEventListener('offline', tell)
    }
  }, [])
  useEffect(() => {
    if (!other) dispatch({ type: 'freed' })
  }, [other])
  const textRef = useRef<HTMLTextAreaElement>(null)
  const choiceRef = useRef<HTMLHeadingElement>(null)
  const { focus } = flow
  useEffect(() => {
    // The step's own heading has the keyboard when it opens, and the journal's when it ends.
    if (!focus || focus.n === 1 || focus.on === 'heading') return
    focusWhenReady(
      () => (focus.on === 'choice' ? choiceRef.current : textRef.current),
      focus.soft ? { from: null } : {},
    )
  }, [focus])

  // ---------- Saving ----------
  const lastTry = useRef<{ me: string; text: SummaryText } | null>(null)
  const sendSummary = useSendSummary({
    me,
    episode,
    newest: Math.max(0, ...chronicle.episodes.map((e) => e.number)),
    boxed,
    reload: async () => (await reload())?.chapters,
  })
  const refuse = (code: BookErrorCode) => dispatch({ type: 'refused', code })
  const finish = async (
    chapter: Pick<Chapter, 'id' | 'written'> | null | undefined,
    /** Closing the session has ended the game already. */
    closed = false,
  ) => {
    if (!closed && !(await finishGame())) return dispatch({ type: 'stopped' })
    dispatch({ type: 'saved' })
    onDone(
      chapter
        ? {
            episode,
            href: chapter.written
              ? `${placePath(campaign.id, 'book')}?c=${chapter.id}`
              : episodePath(campaign.id, chapter.id),
          }
        : null,
    )
  }
  const targetIn = async (chapters: readonly Chapter[]) => {
    const one = session ? foldable(chapters, episode) : undefined
    return closeTarget({
      chapters,
      episode,
      live: session !== null,
      made: one ? await madeByClose(one.id) : false,
    })
  }
  /** The session's notes and the summary go in one request; retried, it answers the same chapter. */
  const closeWith = async (open: LiveSession, text: SummaryText, revision: number | null) => {
    const { chapter } = await tools.close.mutateAsync({
      sessionId: open.id,
      chapterId: draft.chapterId,
      draft: {
        episode,
        title: text.title.trim(),
        played_on: today(),
        skip: draft.skip,
        summary: cleanSummary(text.summary),
        summary_revision: revision,
        ...(text.share === null ? {} : { share: text.share }),
      },
    })
    if (chapter && !savedAsSent(text, chapter)) {
      // An earlier try closed the session with another text. This one is neither lost nor said to
      // be saved: it waits in the editor, over the one that was.
      writeSummaryCopy(
        { userId: me, campaignId: campaign.id, chapterId: chapter.id, episode },
        stamped(baseOf(chapter, boxed), { ...text, cover: chapter.cover }),
      )
      return onHandedOver(
        () => void navigate(writeEpisodePath(campaign.id, { chapterId: chapter.id })),
      )
    }
    return finish(chapter, true)
  }
  const tell = async (on: SummaryBase, text: SummaryText, chapters: readonly Chapter[]) => {
    const sent = await sendSummary(on, text, chapters)
    if ('code' in sent) refuse(sent.code)
    else await finish(sent.chapter)
  }
  /** What the box says, unless someone else said something meanwhile. */
  const saveBox = async (): Promise<void> => {
    for (let again = false; ; again = true) {
      const fresh = await reload()
      if (!fresh) return refuse('unavailable')
      const found = await targetIn(fresh.chapters)
      const verdict = closeVerdict({
        base: base.text,
        mine,
        target: found,
        held: heldByOther(found, me, skewOf(fresh)),
        sent: lastTry.current,
      })
      if (verdict.to === 'clash') return refuse('stale')
      const { text } = verdict
      if (!session) {
        if (nothingToTell(text, found)) return finish(draft.typed ? found : null)
        const on = found
          ? baseOf(found, boxed)
          : { id: draft.chapterId, revision: null, text: base.text }
        return tell(on, text, fresh.chapters)
      }
      try {
        return await closeWith(session, text, found?.revision ?? null)
      } catch (error) {
        if (bookCode(error) !== 'stale' || again) throw error
      }
    }
  }
  /** What the DM chose with both texts in sight: it goes over the text on screen, no later one. */
  const saveChosen = async (text: SummaryText): Promise<void> => {
    // Without the pen the close would leave the notes in a second chapter of the same episode.
    if (target && heldByOther(target, me, skew))
      await penWrite.mutateAsync({ id: target.id, action: 'take' })
    if (session) return closeWith(session, text, target?.revision ?? null)
    if (target && nothingToTell(text, target)) return finish(target)
    const on = target
      ? baseOf(target, boxed)
      : { id: draft.chapterId, revision: null, text: base.text }
    return tell(on, text, book.chapters)
  }
  const save = async (chosen?: SummaryText) => {
    if (!canSend(flow)) return
    dispatch({ type: 'save' })
    if (!(await saveJournal())) return dispatch({ type: 'stopped' })
    try {
      await (chosen ? saveChosen(chosen) : saveBox())
    } catch (error) {
      const code = bookCode(error)
      if (code === 'unavailable') lastTry.current = { me, text: chosen ?? mine }
      if (code === 'stale' || code === 'pen') await reload()
      refuse(code)
    }
  }
  const skip = async () => {
    if (!canSend(flow)) return
    dispatch({ type: 'save' })
    if ((await saveJournal()) && (await finishGame())) onDone(null)
    else dispatch({ type: 'stopped' })
  }

  // ---------- Both texts ----------
  const theirs = target ? textOf(target, boxed) : null
  const [shareMine, setShareMine] = useState<boolean | null>(null)
  const over = theirs ? mineOver(base.text, mine, theirs) : mine
  const merged = { ...over, share: over.share === null ? null : (shareMine ?? over.share) }
  const copyMine = async () => {
    try {
      await navigator.clipboard.writeText(cleanSummary(merged.summary))
      notifications.show({ message: t('cover.write.copied') })
    } catch {
      notifications.show({ color: 'red', message: t('cover.write.copyFailed') })
    }
  }

  // ---------- Leaving something typed behind ----------
  const askOr = (ask: SummaryAsk, go: () => void) => {
    const written = { unsaved: draft.typed !== null, stored: safe }
    if (mustAsk(flow, ask, written)) dispatch({ type: 'ask', ask, written })
    else go()
  }
  const { asking: question } = flow
  const dialog = (
    <UnsavedDialog
      opened={question !== null}
      body={question?.about === 'theirs' ? t('cover.conflict.losesMine') : t('session.skipLoses')}
      onStay={() => dispatch({ type: 'answered' })}
      onGo={() => {
        dispatch({ type: 'answered' })
        if (question?.about === 'theirs' && theirs) void save(theirs)
        else if (question?.about === 'skip') void skip()
      }}
    />
  )

  const { level, excess } = summaryCount(mine.summary)
  const problem = summaryLine(flow, { over: level === 'over', unkept })
  /** Why it is not saved, beside the button that would save it. */
  const line =
    problem === 'over' ? (
      // The count already says it once, on passing the limit.
      <p className="is-over" aria-hidden="true">
        {t('cover.write.over', { count: excess })}
      </p>
    ) : problem === 'offline' ? (
      <p role="status">{t(safe ? 'cover.write.offline' : 'cover.write.offlineUnsafe')}</p>
    ) : problem === 'unkept' ? (
      <p role="status">{t('cover.write.noCopy')}</p>
    ) : problem ? (
      <p role="alert">{t('session.chapterError')}</p>
    ) : null
  if (flow.phase === 'choosing')
    return (
      <>
        <Paper p="md">
          <SummaryConflict
            title={
              other
                ? t('cover.conflict.held')
                : target?.updated_by
                  ? t('cover.conflict.title', { name: authorName(t, target.updated_by) })
                  : t('cover.conflict.titleUnknown')
            }
            headingRef={choiceRef}
            notice={
              target &&
              pen &&
              other && (
                <PenNotice
                  id={penId}
                  pen={pen}
                  chapter={target}
                  dm
                  writer={authorName(t, target.writer)}
                  onTake={() =>
                    void penWrite.mutateAsync({ id: target.id, action: 'take' }).catch(penFailed)
                  }
                  onAsk={() =>
                    void penWrite
                      .mutateAsync({ id: target.id, action: 'request' })
                      .then(() => focusWhenReady(() => document.getElementById(penId)), penFailed)
                  }
                />
              )
            }
            theirs={theirs}
            mine={merged}
            busy={flow.busy}
            canKeepMine={canSend(flow) && summaryCount(merged.summary).level !== 'over'}
            onShare={setShareMine}
            onKeepMine={() => void save(merged)}
            onKeepTheirs={() =>
              dispatch({
                type: 'ask',
                ask: { about: 'theirs' },
                written: { unsaved: true, stored: safe },
              })
            }
            outcome={t('session.choiceCloses')}
            onCopyMine={() => void copyMine()}
          />
        </Paper>
        <div className="session-foot" ref={footRoom}>
          {line}
          {trouble}
          <div className="session-actions">
            <Button
              variant="subtle"
              aria-disabled={flow.busy || undefined}
              onClick={() => dispatch({ type: 'rewrite' })}
            >
              {t('session.back')}
            </Button>
          </div>
        </div>
        {dialog}
      </>
    )

  const off = !canSend(flow) || asking || level === 'over'
  return (
    <>
      <Paper p="md">
        <Stack>
          <NumberInput
            label={t('live.episode')}
            className="live-step-episode"
            min={1}
            hideControls
            inputMode="numeric"
            max={999}
            allowDecimal={false}
            allowNegative={false}
            clampBehavior="strict"
            readOnly={flow.busy}
            value={episode}
            onChange={(value) => {
              if (typeof value === 'number') setEpisode(value)
            }}
          />
          {asking ? (
            <Waiting />
          ) : (
            <div className="live-step-told">
              <SummaryBox
                value={mine}
                // Back to what the box showed: nothing of the DM's is left to keep or to ask about.
                onChange={(text) =>
                  onDraft({ ...draft, typed: sameText(text, start.mine) ? null : { base, text } })
                }
                fields
                episode={episode}
                busy={flow.busy}
                picture={false}
                label={t('session.summary')}
                textRef={textRef}
              />
              {/* Who told it first, or who will read it; with Crónicas off the share box says it. */}
              {start.told ? (
                <Text size="sm" c="dimmed" className="user-copy">
                  {t('cover.toldBy', { name: authorName(t, start.teller) })}
                </Text>
              ) : (
                !boxed && (
                  <Text size="sm" c="dimmed">
                    {t('session.audience')}
                  </Text>
                )
              )}
            </div>
          )}
        </Stack>
      </Paper>
      {/* Before the night's notes: under a long list nobody would see it before finishing. */}
      {after}
      {(notes.length > 0 || session) && (
        <Paper p="md">
          <Stack>
            {notes.length > 0 && (
              <NotesIn
                notes={notes}
                chronicle={chronicle}
                skip={draft.skip}
                busy={flow.busy}
                onSkip={(ids) => onDraft({ ...draft, skip: ids })}
              />
            )}
            {session && (
              <Button
                variant="default"
                w="fit-content"
                aria-disabled={!canSend(flow) || undefined}
                onClick={() => {
                  if (canSend(flow)) askOr({ about: 'skip' }, () => void skip())
                }}
              >
                {t('session.closeWithoutChapter')}
              </Button>
            )}
          </Stack>
        </Paper>
      )}
      <div className="session-foot" ref={footRoom}>
        {line}
        {trouble}
        {foot}
        <div className="session-actions">
          {onBack && (
            <Button
              variant="subtle"
              aria-disabled={flow.busy || undefined}
              onClick={() => {
                if (!flow.busy) onBack()
              }}
            >
              {t('session.back')}
            </Button>
          )}
          <Button
            className="sum-save"
            aria-disabled={off || undefined}
            aria-busy={flow.busy || undefined}
            onClick={() => {
              if (!off) void save()
            }}
          >
            {t(flow.busy ? 'book.saving' : flow.problem ? 'session.retry' : 'session.finish')}
          </Button>
        </div>
      </div>
      {dialog}
    </>
  )
}

/** The session's notes, each in or out of the chapter's text (T4). DM-only ones become DM notes. */
function NotesIn({
  notes,
  chronicle,
  skip,
  busy,
  onSkip,
}: {
  notes: LiveNote[]
  chronicle: Chronicle
  skip: string[]
  busy: boolean
  onSkip: (ids: string[]) => void
}) {
  const { t, i18n } = useTranslation()
  const names = useMemo(
    () => new Map(chronicle.people.map((person) => [person.id, person.name])),
    [chronicle.people],
  )
  const name = (id: string) => names.get(id) ?? t('live.someone')
  const line = (note: LiveNote) =>
    note.kind === 'milestone'
      ? `${note.person_id ? name(note.person_id) : t('live.someone')}: ${note.body}`
      : plainNote(note.body, name)
  const time = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' })
  return (
    <>
      <Checkbox.Group
        label={t('live.notesIn')}
        value={notes.filter((note) => !skip.includes(note.id)).map((note) => note.id)}
        onChange={(kept) => {
          if (!busy) onSkip(notes.filter((note) => !kept.includes(note.id)).map((note) => note.id))
        }}
      >
        <ul className="live-picklist">
          {notes.map((note) => (
            <li key={note.id}>
              <Checkbox
                value={note.id}
                label={
                  <span className="live-pick">
                    <time dateTime={note.noted_at}>{time.format(new Date(note.noted_at))}</time>
                    <span>
                      <span className="live-pick-text user-copy">
                        {note.kind === 'milestone' && <Flag aria-hidden="true" />}
                        {note.kind === 'picture' && <ImageIcon aria-hidden="true" />}
                        {line(note) || t('live.pictureOnly')}
                      </span>
                      <small>
                        <span className="user-copy">
                          {note.created_by?.name ?? t('live.someone')}
                        </span>
                        {note.dm_only && (
                          <>
                            {' · '}
                            <Lock aria-hidden="true" />
                            {t('live.becomesDmNote')}
                          </>
                        )}
                      </small>
                    </span>
                  </span>
                }
              />
            </li>
          ))}
        </ul>
      </Checkbox.Group>
      <Text size="sm" c="dimmed">
        {t('live.keepsOpen')}
      </Text>
    </>
  )
}
