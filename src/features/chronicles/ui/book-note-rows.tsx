import { useRef, useState, type ReactNode } from 'react'
import { Button, Group, Stack } from '@mantine/core'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Drawer } from '@/shared/ui/overlays'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { openerOf } from '@/shared/ui/opener'
import { useBookWrites } from '../book-api'
import type { BookDoc, BookNote, BookNoteDraft } from '../domain/book'
import { blockAbove, blockExcerpt, placeNotes, type PlacedNote } from '../domain/book-world'
import { useBookFailed, useUndoNotice } from './feedback'
import { DmPageNote, NoteCard, NoteDialog, type Anchor, type Editing } from './book-notes'

/** RYT-217: the notes of a chapter around its blocks (see book-notes.tsx). */

const shownKey = 'rytta.book.notes'

/** Whether this device shows the notes; it remembers the choice (B10 A). */
export function useNotesShown() {
  const [shown, setShown] = useState(() => {
    try {
      return localStorage.getItem(shownKey) !== 'off'
    } catch {
      return true
    }
  })
  const toggle = () =>
    setShown((was) => {
      try {
        localStorage.setItem(shownKey, was ? 'off' : 'on')
      } catch {
        // A blocked storage only forgets the choice.
      }
      return !was
    })
  return [shown, toggle] as const
}

/** The notes of one chapter as rows around its blocks, with their dialogs and sheets. */
export function useChapterNotes({
  chapterId,
  body,
  notes,
  dmNotes,
  dm,
  phone,
  shown,
  names,
  caption,
  milestone,
}: {
  chapterId: string
  body: BookDoc
  notes: BookNote[]
  dmNotes: BookNote[]
  dm: boolean
  phone: boolean
  shown: boolean
  /** The cast's names, for the excerpt that names each block's note controls. */
  names: (id: string) => string
  /** An album picture's own caption, the one the page shows when the block has none. */
  caption: (pictureId: string) => string | null
  /** "Hito de Andy: …" for a milestone block's fact, when the viewer can see it. */
  milestone: (factId: string) => string | null
}) {
  const { t } = useTranslation()
  const writes = useBookWrites()
  const failed = useBookFailed()
  const undoNotice = useUndoNotice()
  const [editing, setEditing] = useState<Editing>(null)
  const [sheet, setSheet] = useState<Anchor | null>(null)
  const [active, setActive] = useState<string | null>(null)
  // Focus goes back to what opened a dialog, or to what stands in its place once it is gone.
  const opener = useRef<HTMLElement | null>(null)
  const sheetOpener = useRef<HTMLElement | null>(null)
  const rowControl = (blockId: string) =>
    document.querySelector<HTMLElement>(
      `[data-note-row="${CSS.escape(blockId)}"] :is(.chr-book-addnote, .chr-book-nmark)`,
    )
  const noteControl = (noteId: string) =>
    document.querySelector<HTMLElement>(`[data-note="${CSS.escape(noteId)}"]`)
  const short = (text: string) => (text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text)
  const what = (index: number) => {
    const block = body.content?.[index]
    if (block?.type === 'picture')
      return short(
        block.attrs.caption?.trim() ||
          block.attrs.pictures.map(caption).find(Boolean) ||
          t('book.block.picture'),
      )
    if (block?.type === 'asterism') return t('book.block.asterism')
    if (block?.type === 'milestone') {
      const said = milestone(block.attrs.fact)
      if (said) return short(said)
    }
    const excerpt = blockExcerpt(body, index, names)
    if (excerpt) return excerpt
    const kind = block?.type === 'chapterThreads' ? 'threads' : block?.type
    return kind && ['dialogue', 'letter', 'prophecy', 'roll', 'milestone', 'threads'].includes(kind)
      ? t(`book.block.${kind as 'dialogue'}`)
      : t('book.notes.thisBlock')
  }
  const margin = placeNotes(body, [...notes, ...dmNotes.filter((n) => n.place === 'margin')])
  const pages = placeNotes(
    body,
    dmNotes.filter((n) => n.place === 'page'),
  )

  const draftOf = (note: BookNote): BookNoteDraft => ({
    chapter_id: note.chapter_id,
    block_id: note.block_id,
    place_index: note.place_index,
    place: note.place,
    colour: note.colour,
    body: note.body,
    dm_only: note.dm_only,
  })
  const remove = async (note: BookNote) => {
    try {
      const gone = await writes.removeNote.mutateAsync({ note })
      focusWhenReady(() => rowControl(note.block_id) ?? noteControl(note.id))
      undoNotice(t('book.notes.removed'), async () => {
        try {
          await writes.note.mutateAsync({ id: gone.id, revision: null, draft: draftOf(gone) })
        } catch (error) {
          failed(error)
        }
      })
      return true
    } catch (error) {
      failed(error)
      return false
    }
  }
  const reanchor = async (note: BookNote) => {
    const above = blockAbove(body, note.block_id, note.place_index)
    if (!above) return
    try {
      await writes.note.mutateAsync({
        id: note.id,
        revision: note.revision,
        draft: { ...draftOf(note), block_id: above.id, place_index: above.index },
      })
      focusWhenReady(() => noteControl(note.id))
    } catch (error) {
      failed(error)
    }
  }
  const open = (next: NonNullable<Editing>) => {
    opener.current = sheet ? sheetOpener.current : openerOf()
    setSheet(null)
    setEditing(next)
  }
  const add = (anchor: Anchor, place: 'margin' | 'page' = 'margin') =>
    open({ kind: 'new', anchor, place })
  const closeEditing = (savedId?: string) => {
    const back = opener.current
    const blockId = editing?.kind === 'edit' ? editing.note.block_id : editing?.anchor.blockId
    opener.current = null
    setEditing(null)
    focusWhenReady(
      () =>
        (savedId && noteControl(savedId)) ||
        (back?.isConnected ? back : null) ||
        (blockId ? rowControl(blockId) : null),
    )
  }
  const openSheet = (anchor: Anchor) => {
    sheetOpener.current = openerOf()
    setSheet(anchor)
  }

  const card = (entry: PlacedNote) => (
    <NoteCard
      key={entry.note.id}
      entry={entry}
      onOpen={() => open({ kind: 'edit', note: entry.note })}
      onReanchor={() => void reanchor(entry.note)}
      onRemove={() => void remove(entry.note)}
    />
  )

  const row = (key: string, index: number, block: ReactNode) => {
    const here = shown ? (margin.get(key) ?? []) : []
    const page = shown ? (pages.get(key) ?? []) : []
    const anchor = { blockId: key, index }
    const beside = what(index)
    const addLabel = t('book.notes.addBeside', { what: beside })
    const pageNotes = page.map((entry) => (
      <DmPageNote
        key={entry.note.id}
        entry={entry}
        onOpen={() => open({ kind: 'edit', note: entry.note })}
        onReanchor={() => void reanchor(entry.note)}
        onRemove={() => void remove(entry.note)}
      />
    ))
    if (!shown) return block
    if (phone)
      return (
        <>
          <div
            className={`chr-book-nrow${active === key ? ' is-active' : ''}`}
            data-note-row={key}
            onClick={(event) => {
              if ((event.target as HTMLElement).closest('button, a, input, textarea')) return
              setActive(key)
            }}
          >
            <div className="chr-book-cell">{block}</div>
            {/* A paragraph without notes keeps a mark for the keyboard; a tap on the row shows it. */}
            <button
              type="button"
              className={`chr-book-nmark${here.some((e) => e.note.dm_only) ? ' is-dm' : ''}${
                here.length === 0 ? ' is-add' : ''
              }${active === key ? ' is-on' : ''}`}
              aria-label={
                here.length > 0
                  ? t('book.notes.forBlock', { count: here.length, what: beside })
                  : addLabel
              }
              aria-haspopup="dialog"
              onClick={() => (here.length > 0 ? openSheet(anchor) : add(anchor))}
            >
              <i aria-hidden="true">{here.length > 0 ? here.length : <Plus />}</i>
            </button>
          </div>
          {pageNotes}
        </>
      )
    return (
      <>
        <div className="chr-book-nrow" data-note-row={key}>
          <div className="chr-book-cell">{block}</div>
          <div className="chr-book-margin">
            {here.map(card)}
            <button
              type="button"
              className="chr-book-addnote"
              aria-label={addLabel}
              aria-haspopup="dialog"
              onClick={() => add(anchor)}
            >
              <Plus aria-hidden="true" />
            </button>
          </div>
        </div>
        {pageNotes}
      </>
    )
  }

  const sheetNotes = sheet ? (margin.get(sheet.blockId) ?? []) : []
  const dialogs = (
    <>
      <Drawer
        opened={sheet !== null}
        onClose={() => setSheet(null)}
        position="bottom"
        size="auto"
        title={t('book.notes.sheet')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        classNames={{ content: 'chr-sheet', body: 'chr-book-drawer' }}
      >
        <Stack gap="sm">
          <div className="chr-book-sheetnotes">{sheetNotes.map(card)}</div>
          {sheet && (
            <Group gap="xs">
              <Button variant="default" mih={44} onClick={() => add(sheet)}>
                {t('book.notes.addHere')}
              </Button>
              {dm && (
                <Button variant="subtle" mih={44} onClick={() => add(sheet, 'page')}>
                  {t('book.notes.addPage')}
                </Button>
              )}
            </Group>
          )}
        </Stack>
      </Drawer>
      {editing && (
        <NoteDialog
          key={editing.kind === 'edit' ? editing.note.id : `${editing.anchor.blockId}:new`}
          chapterId={chapterId}
          editing={editing}
          dm={dm}
          phone={phone}
          onRemove={remove}
          onClose={closeEditing}
        />
      )}
    </>
  )
  // Hidden notes leave the page as it is, so floated blocks share their lines again.
  return { row: shown ? row : undefined, dialogs, add }
}
