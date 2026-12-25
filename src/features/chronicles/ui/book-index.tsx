import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Button, Group, Menu, Stack, TextInput } from '@mantine/core'
import { Feather, GripVertical, MoreHorizontal, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Modal } from '@/shared/ui/overlays'
import { useMenuEscape } from '@/shared/ui/use-menu-escape'
import { useBookWrites, useRemovedChapters } from '../book-api'
import {
  bookEntries,
  bookLimits,
  entryId,
  moveEntry,
  type Book,
  type IndexEntry,
} from '../domain/book'
import { useBookFailed, useUndoNotice } from './feedback'
import { authorName } from './words'

const titleOf = (entry: IndexEntry, untitled: string) =>
  entry.kind === 'part' ? entry.part.title : entry.chapter.title.trim() || untitled

/** The entry of a chapter that is back; with the index folded away, the button that opens it. */
const entryBack = (id: string) =>
  document.querySelector<HTMLElement>(`[data-entry="${id}"]`) ??
  (document.querySelector('.chr-book-rail')
    ? null
    : document.querySelector<HTMLElement>('.chr-book-pagebar .chr-book-tool'))

/** L2 A: what was removed in the last 30 days, for the DM to bring back; under the index, or under
 * the empty book, which has none (RYT-269). */
export function RemovedChapters({ dm, onOpen }: { dm: boolean; onOpen: (id: string) => void }) {
  const { t, i18n } = useTranslation()
  const writes = useBookWrites()
  const failed = useBookFailed()
  const [showRemoved, setShowRemoved] = useState(false)
  const gone = useRemovedChapters(dm).data ?? []
  const untitled = t('book.untitled')
  if (gone.length === 0) return null
  return (
    <div className="chr-book-removed">
      <button
        type="button"
        className="chr-book-removed-toggle"
        aria-expanded={showRemoved}
        aria-controls="chr-book-removed"
        onClick={() => setShowRemoved((open) => !open)}
      >
        <Trash2 size={16} aria-hidden="true" />
        {t('book.removedChapters', { count: gone.length })}
      </button>
      {showRemoved && (
        <ul id="chr-book-removed">
          {gone.map((chapter) => (
            <li key={chapter.id}>
              <span className="chr-book-removed-text">
                <span className="user-copy">{chapter.title.trim() || untitled}</span>
                <span className="chr-meta">
                  {t('book.removedBy', {
                    name: authorName(t, chapter.deleted_by),
                    date: new Intl.DateTimeFormat(i18n.language, {
                      dateStyle: 'medium',
                    }).format(Date.parse(chapter.deleted_at)),
                  })}
                </span>
              </span>
              <Button
                variant="default"
                size="sm"
                loading={
                  writes.restoreRemoved.isPending &&
                  writes.restoreRemoved.variables?.id === chapter.id
                }
                onClick={() =>
                  void writes.restoreRemoved
                    .mutateAsync({ id: chapter.id })
                    .then(() => {
                      onOpen(chapter.id)
                      focusWhenReady(() => entryBack(chapter.id))
                    })
                    .catch(failed)
                }
              >
                {t('book.restoreChapter')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The index of parts and chapters (L5 A): drag the grip, or open it for the same moves. */
export function BookIndex({
  book,
  current,
  onOpen,
  onCreate,
  creating,
  today,
}: {
  book: Book
  current: string | null
  onOpen: (chapterId: string) => void
  onCreate: () => void
  creating: boolean
  /** RYT-218: the open session's sheet, before the chapters. */
  today?: { current: boolean; onOpen: () => void } | null
}) {
  const { t } = useTranslation()
  const writes = useBookWrites()
  const failed = useBookFailed()
  const undoNotice = useUndoNotice()
  const entries = bookEntries(book)
  const chapters = entries.filter((e) => e.kind === 'chapter').length
  const listRef = useRef<HTMLOListElement>(null)
  const [drag, setDrag] = useState<{ id: string; drop: number } | null>(null)
  const [moving, setMoving] = useState<IndexEntry | null>(null)
  const [naming, setNaming] = useState<{ before: string | null; part: IndexEntry | null } | null>(
    null,
  )
  const untitled = t('book.untitled')

  const order = async (ids: string[]) => {
    if (ids.join() === entries.map(entryId).join()) return
    try {
      await writes.order.mutateAsync({ revision: book.order_revision, ids })
    } catch (error) {
      failed(error)
    }
  }
  const moveTo = (id: string, index: number) => void order(moveEntry(entries, id, index))

  // A pointer drag on the grip; a press without movement opens its menu instead.
  const dragFrom = (id: string) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    const grip = event.currentTarget
    const startY = event.clientY
    let moved = false
    const rows = () =>
      [...(listRef.current?.querySelectorAll<HTMLElement>(':scope > li') ?? [])].map((li) =>
        li.getBoundingClientRect(),
      )
    const dropAt = (y: number) => {
      const rects = rows()
      const index = rects.findIndex((r) => y < r.top + r.height / 2)
      return index < 0 ? rects.length : index
    }
    const onMove = (e: PointerEvent) => {
      if (!moved && Math.abs(e.clientY - startY) < 6) return
      moved = true
      setDrag({ id, drop: dropAt(e.clientY) })
    }
    const onUp = (e: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      if (!moved) return
      grip.dataset.dragged = 'true'
      setDrag(null)
      moveTo(id, dropAt(e.clientY))
    }
    const onCancel = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      setDrag(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
  }

  const removePart = async (entry: Extract<IndexEntry, { kind: 'part' }>) => {
    const { part } = entry
    const index = entries.findIndex((e) => entryId(e) === part.id)
    const next = entries[index + 1]
    try {
      await writes.removePart.mutateAsync({ id: part.id, revision: part.revision })
      undoNotice(t('book.partRemoved', { title: part.title }), async () => {
        try {
          await writes.part.mutateAsync({
            id: crypto.randomUUID(),
            revision: null,
            title: part.title,
            before: next ? entryId(next) : null,
          })
        } catch (error) {
          failed(error)
        }
      })
    } catch (error) {
      failed(error)
    }
  }

  // L2 A: a deleted chapter leaves at once; Undo, or the removed list for 30 days, brings it back.
  const removeChapter = async (entry: Extract<IndexEntry, { kind: 'chapter' }>) => {
    const { chapter } = entry
    try {
      await writes.removeChapter.mutateAsync({ id: chapter.id, revision: chapter.revision })
      // The keyboard follows the chapter: to «Quitados», and back to its entry on Undo.
      focusWhenReady('.chr-book-removed-toggle')
      undoNotice(t('book.chapterRemoved', { title: titleOf(entry, untitled) }), async () => {
        try {
          await writes.restoreRemoved.mutateAsync({ id: chapter.id })
          focusWhenReady(() => entryBack(chapter.id))
        } catch (error) {
          failed(error)
        }
      })
    } catch (error) {
      failed(error)
    }
  }

  return (
    <nav className="chr-book-rail" aria-label={t('book.contents')}>
      {today && (
        <button
          type="button"
          className="chr-book-entry live-today-entry"
          aria-current={today.current ? 'page' : undefined}
          onClick={today.onOpen}
        >
          <Feather className="chr-book-num" aria-hidden="true" />
          <span className="chr-book-entry-title">{t('live.today')}</span>
        </button>
      )}
      <ol ref={listRef}>
        {entries.map((entry, index) => {
          const id = entryId(entry)
          const title = titleOf(entry, untitled)
          const rowClass = [
            drag?.id === id ? 'is-dragging' : '',
            drag && drag.drop === index && drag.id !== id ? 'is-drop' : '',
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <li key={id}>
              {entry.kind === 'part' ? (
                <div className={`chr-book-part ${rowClass}`}>
                  <EntryMenu
                    entry={entry}
                    index={index}
                    count={entries.length}
                    title={title}
                    dm={book.dm}
                    onDrag={dragFrom(id)}
                    onMove={moveTo}
                    onMoveTo={() => setMoving(entry)}
                    onStartPart={() => setNaming({ before: null, part: entry })}
                    onRemove={() => void removePart(entry)}
                    onDelete={() => undefined}
                  />
                  <span className="chr-book-part-title user-copy">{title}</span>
                </div>
              ) : (
                <div className={`chr-book-row ${rowClass}`}>
                  <EntryMenu
                    entry={entry}
                    index={index}
                    count={entries.length}
                    title={title}
                    dm={book.dm}
                    onDrag={dragFrom(id)}
                    onMove={moveTo}
                    onMoveTo={() => setMoving(entry)}
                    onStartPart={() => setNaming({ before: id, part: null })}
                    onRemove={() => undefined}
                    onDelete={() => void removeChapter(entry)}
                  />
                  <button
                    type="button"
                    className="chr-book-entry"
                    data-entry={id}
                    aria-current={current === id ? 'page' : undefined}
                    onClick={() => onOpen(id)}
                  >
                    <span className="chr-book-num">{entry.number}</span>
                    <span
                      className={`chr-book-entry-title user-copy${entry.chapter.title.trim() ? '' : ' is-untitled'}`}
                    >
                      {title}
                    </span>
                    {entry.chapter.writer && (
                      <span
                        className="chr-book-dot"
                        role="img"
                        aria-label={t('book.writing', {
                          name: authorName(t, entry.chapter.writer),
                        })}
                      />
                    )}
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <button
        type="button"
        className="chr-book-add btn btn-leather"
        onClick={onCreate}
        disabled={creating}
        aria-label={t('book.newChapterLabel', { number: chapters + 1 })}
      >
        + {t('book.newChapter', { number: chapters + 1 })}
      </button>
      <RemovedChapters dm={book.dm} onOpen={onOpen} />

      <MoveTo
        entry={moving}
        entries={entries}
        untitled={untitled}
        onClose={() => setMoving(null)}
        onPick={(index) => {
          if (moving) moveTo(entryId(moving), index)
          setMoving(null)
        }}
      />
      <PartName
        opened={naming !== null}
        initial={naming?.part?.kind === 'part' ? naming.part.part.title : ''}
        onClose={() => setNaming(null)}
        onSave={async (title) => {
          const target = naming
          setNaming(null)
          if (!target) return
          try {
            if (target.part?.kind === 'part')
              await writes.part.mutateAsync({
                id: target.part.part.id,
                revision: target.part.part.revision,
                title,
              })
            else
              await writes.part.mutateAsync({
                id: crypto.randomUUID(),
                revision: null,
                title,
                before: target.before,
              })
          } catch (error) {
            failed(error)
          }
        }}
      />
    </nav>
  )
}

function EntryMenu({
  entry,
  index,
  count,
  title,
  dm,
  onDrag,
  onMove,
  onMoveTo,
  onStartPart,
  onRemove,
  onDelete,
}: {
  entry: IndexEntry
  index: number
  count: number
  title: string
  dm: boolean
  onDrag: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onMove: (id: string, index: number) => void
  onMoveTo: () => void
  onStartPart: () => void
  onRemove: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const escape = useMenuEscape()
  const id = entryId(entry)
  const part = entry.kind === 'part'
  return (
    <Menu position="bottom-start" withinPortal {...escape.menu}>
      <Menu.Target>
        <button
          type="button"
          className="chr-book-grip"
          aria-label={part ? t('book.partMenu', { title }) : t('book.moveGrip', { title })}
          onPointerDown={onDrag}
          onClickCapture={(event) => {
            // A finished drag is not a press: keep the menu closed.
            if (event.currentTarget.dataset.dragged) {
              delete event.currentTarget.dataset.dragged
              event.stopPropagation()
              event.preventDefault()
            }
          }}
          {...escape.target}
        >
          {part ? (
            <MoreHorizontal size={16} aria-hidden="true" />
          ) : (
            <GripVertical size={16} aria-hidden="true" />
          )}
        </button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item disabled={index === 0} onClick={() => onMove(id, index - 1)}>
          {t('book.moveUp')}
        </Menu.Item>
        <Menu.Item disabled={index === count - 1} onClick={() => onMove(id, index + 2)}>
          {t('book.moveDown')}
        </Menu.Item>
        <Menu.Item onClick={onMoveTo}>{t('book.moveTo')}</Menu.Item>
        <Menu.Divider />
        {part ? (
          <>
            <Menu.Item onClick={onStartPart}>{t('book.renamePart')}</Menu.Item>
            <Menu.Item onClick={onRemove}>{t('book.removePart')}</Menu.Item>
          </>
        ) : (
          <>
            <Menu.Item onClick={onStartPart}>{t('book.startPart')}</Menu.Item>
            {dm && (
              <Menu.Item color="red" onClick={onDelete}>
                {t('book.deleteChapter')}
              </Menu.Item>
            )}
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  )
}

function MoveTo({
  entry,
  entries,
  untitled,
  onClose,
  onPick,
}: {
  entry: IndexEntry | null
  entries: IndexEntry[]
  untitled: string
  onClose: () => void
  onPick: (index: number) => void
}) {
  const { t } = useTranslation()
  const id = entry ? entryId(entry) : null
  const from = entries.findIndex((e) => entryId(e) === id)
  return (
    <Modal
      opened={entry !== null}
      onClose={onClose}
      title={t('book.moveToTitle', { title: entry ? titleOf(entry, untitled) : '' })}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      <ul className="chr-book-moves">
        {entries.map((target, index) =>
          index === from || index === from + 1 ? null : (
            <li key={entryId(target)}>
              <Button variant="subtle" fullWidth justify="flex-start" onClick={() => onPick(index)}>
                <span className="user-copy">
                  {t('book.moveBefore', {
                    title:
                      target.kind === 'chapter'
                        ? `${target.number}. ${titleOf(target, untitled)}`
                        : titleOf(target, untitled),
                  })}
                </span>
              </Button>
            </li>
          ),
        )}
        {from !== entries.length - 1 && (
          <li>
            <Button
              variant="subtle"
              fullWidth
              justify="flex-start"
              onClick={() => onPick(entries.length)}
            >
              {t('book.moveEnd')}
            </Button>
          </li>
        )}
      </ul>
    </Modal>
  )
}

function PartName({
  opened,
  initial,
  onClose,
  onSave,
}: {
  opened: boolean
  initial: string
  onClose: () => void
  onSave: (title: string) => Promise<void>
}) {
  const { t } = useTranslation()
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={initial ? t('book.renamePart') : t('book.newPart')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      {opened && <PartForm initial={initial} onSave={onSave} />}
    </Modal>
  )
}

function PartForm({
  initial,
  onSave,
}: {
  initial: string
  onSave: (title: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const [title, setTitle] = useState(initial)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (title.trim()) void onSave(title.trim())
      }}
    >
      <Stack gap="md">
        <TextInput
          label={t('book.partTitle')}
          value={title}
          maxLength={bookLimits.part}
          onChange={(event) => setTitle(event.currentTarget.value)}
          data-autofocus
        />
        <Group justify="flex-end">
          <Button type="submit" disabled={!title.trim()}>
            {t('book.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  )
}
