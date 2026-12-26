import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import { Button, Menu, Textarea, VisuallyHidden } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import DragHandle from '@tiptap/extension-drag-handle-react'
import { NodeSelection } from '@tiptap/pm/state'
import {
  EditorContent,
  NodeViewWrapper,
  useEditor,
  useEditorState,
  type Editor,
  type JSONContent,
  type ReactNodeViewProps,
} from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import {
  ArrowDown,
  ArrowUp,
  AtSign,
  GripVertical,
  MoreHorizontal,
  Plus,
  Quote,
  Undo2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTouch } from '@/shared/ui/use-viewport'
import { Drawer } from '@/shared/ui/overlays'
import { useMenuEscape } from '@/shared/ui/use-menu-escape'
import { useChronicleWrites } from '../api'
import { useAlbum } from '../album-api'
import { useBookWrites } from '../book-api'
import { kept, type Picture } from '../domain/album'
import {
  bodyBytes,
  bodyLimit,
  bookCode,
  bookLimits,
  clearLocalDraft,
  draftOf,
  draftToRestore,
  pictureMap,
  readLocalDraft,
  sameDraft,
  writeLocalDraft,
  type BookDoc,
  type BookErrorCode,
  type ChapterDraft,
  type ChapterPage,
  type PictureLayout,
} from '../domain/book'
import { fold, matchPerson, newPerson, type Person } from '../domain/chronicle'
import type { WorldContext } from './book-blocks'
import {
  BlocksProvider,
  DialogueView,
  LetterView,
  MilestoneDialog,
  MilestoneView,
  ProphecyDialog,
  ProphecyView,
  RollDialog,
  RollView,
  ThreadsView,
} from './book-editor-blocks'
import { NoteDialog, type Editing } from './book-notes'
import {
  bookExtensions,
  currentBlock,
  menuStore,
  toBookDoc,
  type MenuItem,
  type MenuStore,
  type MentionItem,
} from './book-extensions'
import { PicturePicker } from './book-pictures'
import { Figure } from './book-render'
import { useBookFailed, useSaveFailed } from './feedback'
import { PictureImage } from './picture-thumb'
import { tabRow } from '@/shared/ui/tab-row'

/** RYT-216: writing a chapter (L2 A). Loaded on demand, so reading never pays for the editor. */

type Pick = {
  layout: PictureLayout | 'cover' | null
  initial: string[]
  title: string
  onPick: (layout: PictureLayout, ids: string[]) => void
}
type PictureContext = {
  people: ReadonlyMap<string, Person>
  pictures: ReadonlyMap<string, Picture>
  pick: (request: Pick) => void
}
const PictureCtx = createContext<PictureContext | null>(null)

type Header = Omit<ChapterDraft, 'body'>
type Status = 'saved' | 'saving' | 'unsaved' | 'local'

export type BookEditorProps = {
  page: ChapterPage
  me: string
  people: Person[]
  phone: boolean
  focusTitle: boolean
  /** "Capítulo séptimo": the chapter's place in the book, in words. */
  numeral: string
  /** Controls at the start of the page bar (the index on the phone). */
  bar?: ReactNode
  /** The pen notice under the bar (someone asks for it); `flush` saves before handing over. */
  notice?: (flush: () => Promise<boolean>) => ReactNode
  /** RYT-218: a prose proposal covers the page's own text until it is used or dropped. */
  proposing?: boolean
  /** Done: saved and the pen given back. */
  onDone: () => void
  /** The pen or the chapter is gone: leave writing; the local copy stays. */
  onLost: (code: BookErrorCode) => void
  /** RYT-217: the world the special blocks read, and the chapter's episode for new things. */
  world?: WorldContext
  episode: number
  dm: boolean
  /** A mention's actions while writing (B12 A): its card, or a change to the world. */
  onMention: (id: string) => void
  onWorld: (kind: 'status' | 'milestone' | 'thread', person: Person) => void
}

const specialViews = {
  dialogue: DialogueView,
  letter: LetterView,
  prophecy: ProphecyView,
  roll: RollView,
  milestone: MilestoneView,
  chapterThreads: ThreadsView,
}

type Inserting = { kind: 'roll' | 'prophecy' | 'milestone'; at: number } | null

/** The stored body as editor content; an empty book page starts with one empty paragraph. */
const asContent = (doc: BookDoc) =>
  doc.content?.length ? (doc as unknown as JSONContent) : undefined

const emptyBody = (doc: BookDoc): BookDoc => {
  const blocks = doc.content ?? []
  const only = blocks[0]
  return blocks.length === 1 && only?.type === 'paragraph' && !only.content?.length
    ? { type: 'doc', content: [] }
    : doc
}

export default function BookEditor({
  page,
  me,
  people,
  phone,
  focusTitle,
  numeral,
  bar,
  notice,
  proposing,
  onDone,
  onLost,
  world,
  episode,
  dm,
  onMention,
  onWorld,
}: BookEditorProps) {
  const { t, i18n } = useTranslation()
  const writes = useBookWrites()
  const failed = useBookFailed()
  const cast = useChronicleWrites()
  const castFailed = useSaveFailed()
  const [inserting, setInserting] = useState<Inserting>(null)
  const [noting, setNoting] = useState<Editing>(null)
  const [mentionMenu, setMentionMenu] = useState<{ id: string; rect: DOMRect } | null>(null)
  const album = useAlbum()
  const choices = useMemo(
    () => (album.data ? kept(album.data).filter((picture) => !picture.dm_only) : []),
    [album.data],
  )
  const pictures = useMemo(
    () => pictureMap([...page.pictures, ...choices]),
    [page.pictures, choices],
  )
  const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])
  const peopleRef = useRef(people)
  peopleRef.current = people

  // A local copy newer than the page comes back, with a way to drop it (L2).
  const [restored, setRestored] = useState(() => draftToRestore(readLocalDraft(me, page.id), page))
  const start = restored ?? draftOf(page)
  const header = useRef<Header>({
    episode: start.episode,
    title: start.title,
    summary: start.summary,
    cover_id: start.cover_id,
  })
  const [fields, setFields] = useState<Header>(header.current)
  const base = useRef({ revision: page.revision, saved: draftOf(page) })
  const live = useRef(false)
  // What the server had when writing began: dropping a restored copy goes back to it.
  const opened = useRef(draftOf(page))
  const [status, setStatus] = useState<Status>(restored ? 'unsaved' : 'saved')
  const timer = useRef<number | undefined>(undefined)
  const inFlight = useRef<Promise<boolean> | null>(null)
  const latest = useRef<ChapterDraft | null>(null)
  const [picking, setPicking] = useState<Pick | null>(null)
  const [sheet, setSheet] = useState(false)
  // On a touch tablet the block tools come with the keyboard, as on the phone: no hover there.
  const touch = useTouch()
  const toolbar = phone || touch
  const slash = useMemo(() => menuStore<MenuItem>(), [])
  const mentions = useMemo(() => menuStore<MentionItem>(), [])
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const onLostRef = useRef(onLost)
  onLostRef.current = onLost

  // RYT-217: all six of the chronicle's own blocks come right after Text, so the list shows them
  // without scrolling (review m5); the rest keep their RYT-216 order.
  const order = ['paragraph', 'dialogue', 'letter', 'prophecy', 'roll', 'milestone', 'threads']
  const blocks = (): MenuItem[] =>
    allBlocks().sort(
      (a, b) =>
        (order.includes(a.key) ? order.indexOf(a.key) : order.length) -
        (order.includes(b.key) ? order.indexOf(b.key) : order.length),
    )
  const allBlocks = (): MenuItem[] => [
    {
      key: 'paragraph',
      label: t('book.block.paragraph'),
      glyph: '¶',
      run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run(),
    },
    {
      key: 'heading',
      label: t('book.block.heading'),
      glyph: 'T',
      run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run(),
    },
    {
      key: 'subheading',
      label: t('book.block.subheading'),
      glyph: 't',
      run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run(),
    },
    {
      key: 'quote',
      label: t('book.block.quote'),
      glyph: '“',
      run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().toggleBlockquote().run(),
    },
    {
      key: 'list',
      label: t('book.block.list'),
      glyph: '•',
      run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run(),
    },
    {
      key: 'numbered',
      label: t('book.block.numbered'),
      glyph: '1.',
      run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run(),
    },
    {
      key: 'asterism',
      label: t('book.block.asterism'),
      glyph: '⁂',
      run: (e, r) => e.chain().focus().deleteRange(r).insertAsterism().run(),
    },
    {
      key: 'picture',
      label: t('book.block.picture'),
      glyph: '▣',
      run: (e, r) => {
        e.chain().focus().deleteRange(r).run()
        setPicking({
          layout: null,
          initial: [],
          title: t('book.block.picture'),
          onPick: (layout, ids) => e.chain().focus().insertPicture({ layout, pictures: ids }).run(),
        })
      },
    },
    {
      key: 'mention',
      label: t('book.block.mention'),
      glyph: '@',
      run: (e, r) => e.chain().focus().deleteRange(r).insertContent('@').run(),
    },
    // RYT-217: the special blocks and the notes (B1 A).
    {
      key: 'dialogue',
      label: t('book.block.dialogue'),
      glyph: '«',
      run: (e, r) =>
        e
          .chain()
          .focus()
          .deleteRange(r)
          .insertContent({ type: 'dialogue', attrs: { person: null } })
          .run(),
    },
    {
      key: 'letter',
      label: t('book.block.letter'),
      glyph: '✉',
      run: (e, r) =>
        e
          .chain()
          .focus()
          .deleteRange(r)
          .insertContent({ type: 'letter', content: [{ type: 'paragraph' }] })
          .run(),
    },
    {
      key: 'prophecy',
      label: t('book.block.prophecy'),
      glyph: '✶',
      run: (e, r) => {
        e.chain().focus().deleteRange(r).run()
        setInserting({ kind: 'prophecy', at: e.state.selection.from })
      },
    },
    {
      key: 'roll',
      label: t('book.block.roll'),
      glyph: '⬡',
      run: (e, r) => {
        e.chain().focus().deleteRange(r).run()
        setInserting({ kind: 'roll', at: e.state.selection.from })
      },
    },
    {
      key: 'milestone',
      label: t('book.block.milestone'),
      glyph: '❖',
      run: (e, r) => {
        e.chain().focus().deleteRange(r).run()
        setInserting({ kind: 'milestone', at: e.state.selection.from })
      },
    },
    {
      key: 'threads',
      label: t('book.block.threads'),
      glyph: '⋈',
      run: (e, r) =>
        e.chain().focus().deleteRange(r).insertContent({ type: 'chapterThreads' }).run(),
    },
    {
      key: 'note',
      label: t('book.block.note'),
      glyph: '▤',
      run: (e, r) => {
        e.chain().focus().deleteRange(r).run()
        noteHere(e, 'margin')
      },
    },
    ...(dm
      ? [
          {
            key: 'dmNote',
            label: t('book.block.dmNote'),
            glyph: '▧',
            run: (e: Editor, r: { from: number; to: number }) => {
              e.chain().focus().deleteRange(r).run()
              noteHere(e, 'page')
            },
          },
        ]
      : []),
  ]
  // A note anchors to a block the server knows: save first, then write the note (B7 A).
  const noteHere = (e: Editor, place: 'margin' | 'page') => {
    void save().then((ok) => {
      const anchor = currentBlock(e)
      if (!ok) return
      if (!anchor) {
        notifications.show({ color: 'red', message: t('book.notes.noBlock') })
        return
      }
      setNoting({ kind: 'new', anchor, place })
    })
  }
  const insertAt = (at: number, content: JSONContent) => {
    editor
      .chain()
      .focus()
      .insertContentAt(Math.min(at, editor.state.doc.content.size), content)
      .run()
  }
  // "Crear «X» en el reparto" (B12 A): a new person who appears from this chapter's episode.
  const createPerson = async (name: string) => {
    const id = crypto.randomUUID()
    try {
      const saved = await cast.person.mutateAsync({
        id,
        revision: null,
        draft: { ...newPerson(name.trim()), first_episode: episode },
      })
      // The mention renders its name now, before the cast query hands the new person back.
      peopleRef.current = [...peopleRef.current, saved]
      notifications.show({ message: t('book.world.created', { name: name.trim() }) })
      return id
    } catch (error) {
      castFailed(error)
      return null
    }
  }
  const createRef = useRef(createPerson)
  createRef.current = createPerson
  const blocksRef = useRef(blocks)
  blocksRef.current = blocks

  const editor = useEditor(
    {
      extensions: bookExtensions({
        placeholder: t('book.bodyPlaceholder'),
        picture: PictureView,
        name: (id) => peopleRef.current.find((p) => p.id === id)?.name ?? t('book.mentionUnknown'),
        slash,
        slashItems: (query) =>
          blocksRef.current().filter((item) => fold(item.label).includes(fold(query))),
        mentions,
        people: (query) => {
          const found = peopleRef.current
            .filter((person) => !person.archived && matchPerson(person, query))
            .slice(0, 8)
            .map((person) => ({ id: person.id, label: person.name, hint: person.role }))
          const name = query.trim()
          const exact = peopleRef.current.some((person) => fold(person.name) === fold(name))
          return name.length > 1 && !exact
            ? [...found, { id: `create:${name}`, label: name, hint: '', create: true }]
            : found
        },
        special: specialViews,
        createPerson: (name) => createRef.current(name),
      }),
      content: asContent(start.body),
      autofocus: focusTitle ? false : 'end',
      editorProps: {
        // A mention opens its actions on tap, or with Alt+Enter beside it (B12 A).
        handleClickOn: (view, _pos, node, nodePos) => {
          if (node.type.name !== 'mention') return false
          const dom = view.nodeDOM(nodePos)
          if (!(dom instanceof HTMLElement)) return false
          setMentionMenu({ id: node.attrs.id as string, rect: dom.getBoundingClientRect() })
          return true
        },
        handleKeyDown: (view, event) => {
          if (event.key !== 'Enter' || !event.altKey) return false
          const { $from } = view.state.selection
          const near = [$from.nodeBefore, $from.nodeAfter].find((n) => n?.type.name === 'mention')
          if (!near) return false
          const coords = view.coordsAtPos($from.pos)
          setMentionMenu({
            id: near.attrs.id as string,
            rect: new DOMRect(coords.left, coords.top, 1, coords.bottom - coords.top),
          })
          return true
        },
        // On the phone the line being written stays above the keyboard bar and the bottom nav.
        scrollMargin: toolbar ? { top: 96, bottom: 150, left: 0, right: 0 } : 48,
        scrollThreshold: toolbar ? { top: 96, bottom: 150, left: 0, right: 0 } : 48,
        attributes: {
          'aria-label': t('book.field.body'),
          'aria-multiline': 'true',
          role: 'textbox',
          'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown Alt+Enter',
          spellcheck: 'true',
          lang: i18n.language,
        },
      },
      onUpdate: () => changed(),
      shouldRerenderOnTransaction: false,
    },
    [],
  )

  const draft = (): ChapterDraft | null => {
    const body = toBookDoc(editor.getJSON())
    return body ? { ...header.current, body: emptyBody(body) } : null
  }

  const save = async (): Promise<boolean> => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    if (inFlight.current) await inFlight.current
    const next = draft()
    if (!next) {
      notifications.show({ color: 'red', message: t('book.saveError.invalid') })
      return false
    }
    if (sameDraft(next, base.current.saved)) {
      clearLocalDraft(me, page.id)
      setStatus('saved')
      return true
    }
    if (bodyBytes(next.body) > bodyLimit) {
      notifications.show({ color: 'red', message: t('book.saveError.quota') })
      return false
    }
    setStatus('saving')
    const run = writes.save
      .mutateAsync({ id: page.id, revision: base.current.revision, draft: next })
      .then(({ chapter }) => {
        base.current = { revision: chapter.revision, saved: next }
        const now = draft()
        if (now && sameDraft(now, next)) {
          clearLocalDraft(me, page.id)
          setStatus('saved')
        } else setStatus('unsaved')
        return true
      })
      .catch((error: unknown) => {
        const code = bookCode(error)
        if (code === 'unavailable') {
          // Offline or a dropped answer: the text is on this device; try again shortly.
          setStatus('local')
          timer.current = window.setTimeout(() => void save(), 10_000)
          return false
        }
        if (code === 'pen' || code === 'stale' || code === 'gone' || code === 'forbidden') {
          onLostRef.current(code)
          return false
        }
        failed(error)
        setStatus('unsaved')
        return false
      })
      .finally(() => {
        inFlight.current = null
      })
    inFlight.current = run
    return run
  }

  function changed() {
    // An update from a render React threw away (the editor's first transaction can land there)
    // would save with that render's revision: only the mounted editor saves.
    if (!live.current) return
    const next = draft()
    if (!next) return
    latest.current = next
    writeLocalDraft(me, page.id, { ...next, revision: base.current.revision, at: Date.now() })
    setStatus('unsaved')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void save(), 1500)
  }

  const setField = (patch: Partial<Header>) => {
    header.current = { ...header.current, ...patch }
    setFields(header.current)
    changed()
  }

  useEffect(() => {
    live.current = true
    // A copy brought back from this device is saved like any other change.
    if (restored) changed()
    return () => {
      live.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Leaving mid-pause still sends what was typed; the local copy covers a refusal.
  useEffect(
    () => () => {
      if (timer.current === undefined || !latest.current) return
      window.clearTimeout(timer.current)
      writes.save
        .mutateAsync({ id: page.id, revision: base.current.revision, draft: latest.current })
        .then(() => clearLocalDraft(me, page.id))
        .catch(() => undefined)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  // A new chapter starts in its title; taking the pen of a written one starts at the end of its
  // text (the editor's autofocus).
  useEffect(() => {
    if (focusTitle) titleRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTitle])

  const done = async () => {
    if (!(await save())) return
    try {
      await writes.pen.mutateAsync({ id: page.id, action: 'release' })
    } catch (error) {
      failed(error)
      return
    }
    clearLocalDraft(me, page.id)
    onDone()
  }

  const discard = () => {
    const original = opened.current
    header.current = {
      episode: original.episode,
      title: original.title,
      summary: original.summary,
      cover_id: original.cover_id,
    }
    setFields(header.current)
    editor.commands.setContent(asContent(original.body) ?? '', {
      emitUpdate: false,
    })
    setRestored(null)
    clearLocalDraft(me, page.id)
    // Saves the server's text back only if the restored copy was saved meanwhile.
    void save()
  }

  const cover = fields.cover_id
    ? (pictures.get(fields.cover_id) ?? (page.cover?.id === fields.cover_id ? page.cover : null))
    : null
  const time = (at: number) =>
    new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' }).format(at)
  const pick = (request: Pick) => setPicking(request)
  // Out of the picker, the keyboard goes back to what opened it: the cover's control or the text.
  const back = (layout: Pick['layout']) => {
    if (layout !== 'cover') return void editor.commands.focus()
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>('.chr-book-cover-tools button, .chr-book-cover-add button')
        ?.focus(),
    )
  }
  const context = useMemo(() => ({ people: peopleMap, pictures, pick }), [peopleMap, pictures])
  const castChoices = people
    .filter((person) => !person.archived)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((person) => ({ value: person.id, label: person.name }))
  const mentionPerson = mentionMenu ? peopleMap.get(mentionMenu.id) : undefined

  return (
    <PictureCtx.Provider value={context}>
      <BlocksProvider people={peopleMap} world={world}>
        <article
          className={`chr-book-page${proposing ? ' is-proposing' : ''}`}
          aria-labelledby={`chr-book-title-${page.id}`}
        >
          <div className="chr-book-pagebar">
            {bar}
            <span className="chr-book-status">
              {t(
                status === 'saved'
                  ? 'book.saved'
                  : status === 'saving'
                    ? 'book.saving'
                    : status === 'local'
                      ? 'book.savedHere'
                      : 'book.unsaved',
              )}
            </span>
            {/* RYT-218: a prose proposal is used or discarded first, so a paid one is never lost. */}
            <Button
              variant="default"
              size="compact-md"
              mih={44}
              disabled={proposing}
              onClick={() => void done()}
            >
              {t('book.done')}
            </Button>
            {/* Only a save kept on this device is read out; the routine "Saved" stays quiet. */}
            <VisuallyHidden role="status">
              {status === 'local' ? t('book.savedHere') : ''}
            </VisuallyHidden>
          </div>
          <div className="chr-book-ribbon" aria-hidden="true" />
          {notice?.(save)}
          {restored && (
            <div className="chr-book-pen" role="status">
              <span className="chr-book-pen-who">
                {t('book.draftBack', { time: time(restored.at) })}
              </span>
              <span className="chr-book-pen-actions">
                <Button variant="default" size="compact-md" mih={44} onClick={discard}>
                  {t('book.discard')}
                </Button>
              </span>
            </div>
          )}

          {cover ? (
            <div className="chr-book-cover">
              <PictureImage path={cover.full_path} alt={'alt' in cover ? cover.alt : ''} />
              <div className="chr-book-cover-tools">
                <ToolsMenu
                  label={t('book.coverTools')}
                  items={[
                    {
                      key: 'change',
                      label: t('book.coverChange'),
                      run: () =>
                        pick({
                          layout: 'cover',
                          initial: fields.cover_id ? [fields.cover_id] : [],
                          title: t('book.coverChange'),
                          onPick: (_layout, ids) => setField({ cover_id: ids[0] ?? null }),
                        }),
                    },
                    {
                      key: 'remove',
                      label: t('book.coverRemove'),
                      run: () => {
                        setField({ cover_id: null })
                        requestAnimationFrame(() =>
                          document
                            .querySelector<HTMLElement>('.chr-book-cover-add button')
                            ?.focus(),
                        )
                      },
                      danger: true,
                    },
                  ]}
                />
              </div>
            </div>
          ) : (
            <div className="chr-book-cover-add">
              <button
                type="button"
                className="chr-book-tool"
                onClick={() =>
                  pick({
                    layout: 'cover',
                    initial: [],
                    title: t('book.coverPick'),
                    onPick: (_layout, ids) => setField({ cover_id: ids[0] ?? null }),
                  })
                }
              >
                + {t('book.cover')}
              </button>
            </div>
          )}

          <header className="chr-book-head">
            <label className="chr-book-episode">
              <span>{numeral} ·</span>
              <span>{t('book.field.episodeInline')}</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={999}
                value={fields.episode ?? ''}
                onChange={(event) => {
                  const value = event.currentTarget.valueAsNumber
                  setField({
                    episode: Number.isInteger(value) && value > 0 && value < 1000 ? value : null,
                  })
                }}
              />
            </label>
            <textarea
              ref={titleRef}
              id={`chr-book-title-${page.id}`}
              className="chr-book-field is-title"
              rows={1}
              aria-label={t('book.field.title')}
              placeholder={t('book.field.title')}
              maxLength={bookLimits.title}
              value={fields.title}
              onChange={(event) =>
                setField({ title: event.currentTarget.value.replace(/\n/g, ' ') })
              }
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                editor.commands.focus('start')
              }}
            />
            <textarea
              className="chr-book-field is-summary"
              rows={1}
              aria-label={t('book.field.summary')}
              placeholder={t('book.summaryPlaceholder')}
              maxLength={bookLimits.summary}
              value={fields.summary}
              onChange={(event) => setField({ summary: event.currentTarget.value })}
            />
          </header>
          <div className="chr-book-rule" aria-hidden="true" />

          <div className="chr-book-text">
            <EditorContent editor={editor} />
          </div>
          {!toolbar && (
            <>
              <DragHandle editor={editor}>
                <span className="chr-book-handle" title={t('book.dragBlock')}>
                  <GripVertical size={16} aria-hidden="true" />
                </span>
              </DragHandle>
              <Bubble editor={editor} />
            </>
          )}
          <SuggestMenu
            store={slash}
            reserve={toolbar ? 64 : 0}
            label={t('book.blocks')}
            empty={t('book.noBlock')}
            render={(item) => (
              <>
                <span className="chr-book-glyph" aria-hidden="true">
                  {item.glyph}
                </span>
                <span>{item.label}</span>
              </>
            )}
          />
          <SuggestMenu
            store={mentions}
            reserve={toolbar ? 64 : 0}
            label={t('book.block.mention')}
            empty={t('book.mentionNone')}
            render={(item) => (
              <>
                <span className="chr-book-glyph" aria-hidden="true">
                  @
                </span>
                {item.create ? (
                  <span>{t('book.world.create', { name: item.label })}</span>
                ) : (
                  <span className="user-copy">
                    {item.label}
                    {item.hint && <small>{item.hint}</small>}
                  </span>
                )}
              </>
            )}
          />
        </article>

        {toolbar && !sheet && !picking && (
          <KeyboardBar editor={editor} phone={phone} onInsert={() => setSheet(true)} />
        )}
        <Drawer
          opened={sheet}
          onClose={() => setSheet(false)}
          position="bottom"
          size="auto"
          title={t('book.insert')}
          closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
          classNames={{ content: 'chr-sheet' }}
        >
          <div className="chr-book-blocks">
            {blocks().map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setSheet(false)
                  const at = editor.state.selection.from
                  item.run(editor, { from: at, to: at })
                }}
              >
                <span className="chr-book-glyph" aria-hidden="true">
                  {item.glyph}
                </span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </Drawer>
        {picking && (
          <PicturePicker
            opened
            onClose={() => {
              setPicking(null)
              back(picking.layout)
            }}
            choices={choices}
            layout={picking.layout}
            initial={picking.initial}
            title={picking.title}
            episode={episode}
            onPick={(layout, ids) => {
              setPicking(null)
              picking.onPick(layout, ids)
              back(picking.layout)
            }}
          />
        )}
        {inserting?.kind === 'roll' && (
          <RollDialog
            initial={null}
            cast={castChoices}
            onClose={() => setInserting(null)}
            onSave={(roll) => {
              insertAt(inserting.at, { type: 'roll', attrs: roll })
              setInserting(null)
            }}
          />
        )}
        {inserting?.kind === 'prophecy' && (
          <ProphecyDialog
            plots={[...(world?.plots.values() ?? [])]}
            episode={episode}
            onClose={() => setInserting(null)}
            onPick={(plot) => {
              insertAt(inserting.at, { type: 'prophecy', attrs: { plot, card: null } })
              setInserting(null)
            }}
          />
        )}
        {inserting?.kind === 'milestone' && (
          <MilestoneDialog
            cast={castChoices}
            episode={episode}
            dm={dm}
            onClose={() => setInserting(null)}
            onSaved={(fact) =>
              insertAt(inserting.at, { type: 'milestone', attrs: { fact: fact.id } })
            }
          />
        )}
        {noting && (
          <NoteDialog
            chapterId={page.id}
            editing={noting}
            dm={dm}
            phone={phone}
            onRemove={async () => false}
            onClose={() => {
              setNoting(null)
              editor.commands.focus()
            }}
          />
        )}
        <Menu
          opened={mentionMenu !== null}
          onChange={(open) => {
            if (!open) setMentionMenu(null)
          }}
          position="bottom-start"
          withinPortal
          returnFocus={false}
          onClose={() => editor.commands.focus()}
        >
          <Menu.Target>
            <span
              aria-hidden="true"
              className="chr-book-mention-anchor"
              style={
                mentionMenu
                  ? {
                      left: mentionMenu.rect.left,
                      top: mentionMenu.rect.top,
                      height: mentionMenu.rect.height,
                    }
                  : undefined
              }
            />
          </Menu.Target>
          <Menu.Dropdown aria-label={mentionPerson?.name}>
            {mentionPerson && (
              <>
                <Menu.Label className="user-copy">{mentionPerson.name}</Menu.Label>
                <Menu.Item mih={44} onClick={() => onMention(mentionPerson.id)}>
                  {t('book.world.seeCard')}
                </Menu.Item>
                <Menu.Item mih={44} onClick={() => onWorld('status', mentionPerson)}>
                  {t('book.world.changeStatus')}
                </Menu.Item>
                <Menu.Item mih={44} onClick={() => onWorld('milestone', mentionPerson)}>
                  {t('book.world.addMilestone')}
                </Menu.Item>
                <Menu.Item mih={44} onClick={() => onWorld('thread', mentionPerson)}>
                  {t('book.world.newThread')}
                </Menu.Item>
              </>
            )}
          </Menu.Dropdown>
        </Menu>
      </BlocksProvider>
    </PictureCtx.Provider>
  )
}

/** B, i, heading and quote over a selection (L3, tablet). */
function Bubble({ editor }: { editor: Editor }) {
  const { t } = useTranslation()
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      heading: e.isActive('heading'),
      quote: e.isActive('blockquote'),
    }),
  })
  return (
    <BubbleMenu
      editor={editor}
      ref={tabRow}
      className="chr-book-bubble key-strip"
      role="toolbar"
      aria-label={t('book.formatting')}
      shouldShow={({ state: s }) => !s.selection.empty && !(s.selection instanceof NodeSelection)}
    >
      <button
        type="button"
        aria-label={t('book.bold')}
        aria-pressed={state.bold}
        onClick={() => editor.chain().focus().toggleBold().run()}
      >
        B
      </button>
      <button
        type="button"
        aria-label={t('book.italic')}
        aria-pressed={state.italic}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      >
        <i>i</i>
      </button>
      <button
        type="button"
        aria-label={t('book.block.heading')}
        aria-pressed={state.heading}
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
      >
        T
      </button>
      <button
        type="button"
        aria-label={t('book.block.quote')}
        aria-pressed={state.quote}
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
      >
        <Quote size={16} aria-hidden="true" />
      </button>
    </BubbleMenu>
  )
}

/** Phone: the writing tools ride above the keyboard (L3, phone). */
function KeyboardBar({
  editor,
  phone,
  onInsert,
}: {
  editor: Editor
  /** On the phone the bar sits above the bottom navigation; the tablet has none. */
  phone: boolean
  onInsert: () => void
}) {
  const { t } = useTranslation()
  const [lift, setLift] = useState(0)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const place = () =>
      setLift(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop))
    place()
    viewport.addEventListener('resize', place)
    viewport.addEventListener('scroll', place)
    return () => {
      viewport.removeEventListener('resize', place)
      viewport.removeEventListener('scroll', place)
    }
  }, [])
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      quote: e.isActive('blockquote'),
      undo: e.can().undo(),
    }),
  })
  // Pressing a tool keeps the caret in the text.
  const keep = (event: { preventDefault: () => void }) => event.preventDefault()
  return (
    <div
      ref={tabRow}
      className="chr-book-kb key-strip"
      role="toolbar"
      aria-label={t('book.editorTools')}
      style={{ bottom: lift > 0 ? lift : phone ? 'var(--bottom-nav-h, 0px)' : 0 }}
    >
      <button
        type="button"
        className="is-insert"
        aria-label={t('book.insert')}
        onPointerDown={keep}
        onClick={onInsert}
      >
        <Plus size={22} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={t('book.bold')}
        aria-pressed={state.bold}
        onPointerDown={keep}
        onClick={() => editor.chain().focus().toggleBold().run()}
      >
        B
      </button>
      <button
        type="button"
        aria-label={t('book.italic')}
        aria-pressed={state.italic}
        onPointerDown={keep}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      >
        <i>i</i>
      </button>
      <button
        type="button"
        aria-label={t('book.block.mention')}
        onPointerDown={keep}
        onClick={() => editor.chain().focus().insertContent('@').run()}
      >
        <AtSign size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={t('book.block.quote')}
        aria-pressed={state.quote}
        onPointerDown={keep}
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
      >
        <Quote size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={t('book.undo')}
        disabled={!state.undo}
        onPointerDown={keep}
        onClick={() => editor.chain().focus().undo().run()}
      >
        <Undo2 size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={t('book.blockUp')}
        onPointerDown={keep}
        onClick={() => editor.chain().focus().moveBlock(-1).run()}
      >
        <ArrowUp size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={t('book.blockDown')}
        onPointerDown={keep}
        onClick={() => editor.chain().focus().moveBlock(1).run()}
      >
        <ArrowDown size={18} aria-hidden="true" />
      </button>
    </div>
  )
}

/** The "/" and "@" lists, drawn where the caret is; the keys stay in the text. */
function SuggestMenu<I extends { label: string }>({
  store,
  reserve,
  label,
  empty,
  render,
}: {
  store: MenuStore<I>
  /** Room kept free at the bottom (the phone's keyboard bar). */
  reserve: number
  label: string
  empty: string
  render: (item: I) => ReactNode
}) {
  const state = useSyncExternalStore(store.subscribe, store.get)
  // The editor scrolls the caret into view after the list opens: place it again when the page moves.
  const [, setMoved] = useState(0)
  const open = state?.rect != null
  useEffect(() => {
    if (!open) return
    const moved = () => setMoved((n) => n + 1)
    const frame = requestAnimationFrame(moved)
    window.addEventListener('scroll', moved, true)
    window.visualViewport?.addEventListener('resize', moved)
    window.visualViewport?.addEventListener('scroll', moved)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', moved, true)
      window.visualViewport?.removeEventListener('resize', moved)
      window.visualViewport?.removeEventListener('scroll', moved)
    }
  }, [open])
  // The caret stays in the text, so the choice under the arrows is read out from here.
  const spoken = open ? (state.items[state.index]?.label ?? empty) : ''
  const live = (
    <VisuallyHidden aria-live="polite" aria-atomic="true">
      {spoken}
    </VisuallyHidden>
  )
  const rect = state?.rect?.()
  if (!state || !rect) return live
  // Below the caret when it fits, else above it, never under the keyboard or the line being typed.
  const view = window.visualViewport
  const floor = (view ? view.offsetTop + view.height : window.innerHeight) - reserve - 8
  const ceiling = (view?.offsetTop ?? 0) + 8
  const below = floor - rect.bottom - 6
  const above = rect.top - 6 - ceiling
  const down = below >= Math.min(220, above)
  const place: CSSProperties = down
    ? { top: rect.bottom + 6, ['--menu-room' as string]: `${Math.max(120, below)}px` }
    : {
        bottom: window.innerHeight - rect.top + 6,
        ['--menu-room' as string]: `${Math.max(120, above)}px`,
      }
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - 292))
  return (
    <>
      {live}
      <ul className="chr-book-menu" role="listbox" aria-label={label} style={{ ...place, left }}>
        {state.items.length === 0 ? (
          <li className="is-empty">{empty}</li>
        ) : (
          state.items.map((item, index) => (
            <li
              key={item.label + index}
              role="option"
              aria-selected={index === state.index}
              onMouseDown={(event) => {
                event.preventDefault()
                state.pick(item)
              }}
            >
              {render(item)}
            </li>
          ))
        )}
      </ul>
    </>
  )
}

/** One quiet "…" button for the few things a picture can change while writing. */
function ToolsMenu({
  label,
  items,
}: {
  label: string
  items: { key: string; label: string; run: () => void; danger?: boolean }[]
}) {
  const escape = useMenuEscape()
  return (
    <Menu position="bottom-end" withinPortal {...escape.menu}>
      <Menu.Target>
        <button
          type="button"
          className="chr-book-tool is-more"
          aria-label={label}
          {...escape.target}
        >
          <MoreHorizontal aria-hidden="true" />
        </button>
      </Menu.Target>
      <Menu.Dropdown>
        {items.map((item) => (
          <Menu.Item key={item.key} color={item.danger ? 'red' : undefined} onClick={item.run}>
            {item.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

/**
 * Whether a picture beside the text floats where it stands: the phone and a column narrower than
 * the book's container query give it the full width, where its side changes nothing.
 */
function useFloats(wrapper: RefObject<HTMLElement | null>, beside: boolean) {
  const [floats, setFloats] = useState(false)
  useEffect(() => {
    const figure = wrapper.current?.querySelector<HTMLElement>('.chr-book-figure')
    if (!beside || !figure) return
    // The observer reports once on observe, then on every width change (the container query).
    const observer = new ResizeObserver(() => setFloats(getComputedStyle(figure).float !== 'none'))
    observer.observe(figure)
    return () => observer.disconnect()
  }, [wrapper, beside])
  return beside && floats
}

/** A picture block while writing: the figure, its caption, its side and the album choice. */
function PictureView({ node, editor, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const { t } = useTranslation()
  const context = useContext(PictureCtx)
  const wrapper = useRef<HTMLDivElement>(null)
  const floats = useFloats(wrapper, (node.attrs as { layout: PictureLayout }).layout === 'beside')
  if (!context) return null
  const attrs = node.attrs as {
    id: string | null
    layout: PictureLayout
    pictures: string[]
    caption: string | null
    side: 'start' | 'end' | null
  }
  const fallback = attrs.pictures.map((id) => context.pictures.get(id)?.caption).find(Boolean)
  return (
    <NodeViewWrapper className="chr-book-pic" data-drag-handle="" ref={wrapper}>
      <Figure
        block={{ type: 'picture', attrs: { ...attrs, caption: null } }}
        context={context}
        bare
      >
        <div className="chr-book-pic-tools" contentEditable={false}>
          <Textarea
            unstyled
            autosize
            minRows={1}
            maxRows={4}
            classNames={{ root: 'chr-book-pic-caption-root', input: 'chr-book-pic-caption' }}
            aria-label={t('book.caption')}
            placeholder={fallback || t('book.caption')}
            maxLength={bookLimits.caption}
            value={attrs.caption ?? ''}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault()
            }}
            onChange={(event) =>
              updateAttributes({
                caption: event.currentTarget.value.replace(/\s*\n\s*/g, ' ') || null,
              })
            }
          />
          <ToolsMenu
            label={t('book.pictureTools')}
            items={[
              {
                key: 'change',
                label: t('book.pictureChange'),
                run: () =>
                  context.pick({
                    layout: null,
                    initial: attrs.pictures,
                    title: t('book.pictureChange'),
                    onPick: (layout, ids) =>
                      updateAttributes({
                        layout,
                        pictures: ids,
                        side: layout === 'beside' ? attrs.side : null,
                      }),
                  }),
              },
              ...(attrs.layout === 'beside' && floats
                ? [
                    {
                      key: 'side',
                      label: t(attrs.side === 'start' ? 'book.sideToEnd' : 'book.sideToStart'),
                      run: () =>
                        updateAttributes({ side: attrs.side === 'start' ? null : 'start' }),
                    },
                  ]
                : []),
              {
                key: 'remove',
                label: t('book.pictureRemove'),
                run: () => {
                  deleteNode()
                  editor.commands.focus()
                },
                danger: true,
              },
            ]}
          />
        </div>
      </Figure>
    </NodeViewWrapper>
  )
}
