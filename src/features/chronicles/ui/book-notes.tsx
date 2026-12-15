import { useState } from 'react'
import { Button, Group, SegmentedControl, Stack, Switch, Text, Textarea } from '@mantine/core'
import { Lock, StickyNote } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { useBookWrites } from '../book-api'
import { noteColours, noteLimits, type BookNote, type NoteColour } from '../domain/book'
import type { PlacedNote } from '../domain/book-world'
import { useBookFailed } from './feedback'
import { authorName } from './words'

/** RYT-217: notes on a chapter. In the margin at the height of their block on tablet (B7 A), a
 * mark at the block's edge that opens a sheet on the phone (B8 A), DM-only ones with a dashed edge
 * and a lock (B9 A), shown or hidden per device (B10 A), and kept in place when their block is
 * deleted (B11 A). */

export type Anchor = { blockId: string; index: number }
export type Editing =
  | { kind: 'new'; anchor: Anchor; place: 'margin' | 'page' }
  | { kind: 'edit'; note: BookNote }
  | null

export function NotesToggle({
  shown,
  count,
  onToggle,
}: {
  shown: boolean
  count: number
  onToggle: () => void
}) {
  const { t } = useTranslation()
  return (
    <button type="button" className="chr-book-tool" aria-pressed={shown} onClick={onToggle}>
      <StickyNote aria-hidden="true" />
      {count > 0 ? t('book.notes.toggleCount', { count }) : t('book.notes.toggle')}
    </button>
  )
}

export function NoteCard({
  entry,
  onOpen,
  onReanchor,
  onRemove,
}: {
  entry: PlacedNote
  onOpen: () => void
  onReanchor: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const { note, orphan } = entry
  // A note is signed by who wrote it, whoever moved it since (RYT-217 review M6).
  const who = authorName(t, note.created_by)
  const head = (
    <b>
      {note.dm_only && <Lock aria-hidden="true" />}
      <span className="user-copy">{note.dm_only ? t('book.notes.dmOnly', { who }) : who}</span>
    </b>
  )
  if (orphan)
    return (
      <div
        className={`chr-book-sticky is-orphan is-${note.colour}${note.dm_only ? ' is-dm' : ''}`}
        role="group"
        aria-label={t('book.notes.orphanLabel')}
        data-note={note.id}
      >
        {head}
        <span className="user-copy">{note.body}</span>
        <small>{t('book.notes.orphan')}</small>
        <span className="chr-book-sticky-acts">
          <button type="button" onClick={onReanchor}>
            {t('book.notes.reanchor')}
          </button>
          <button type="button" onClick={onRemove}>
            {t('book.notes.remove')}
          </button>
        </span>
      </div>
    )
  return (
    <button
      type="button"
      className={`chr-book-sticky is-${note.colour}${note.dm_only ? ' is-dm' : ''}`}
      onClick={onOpen}
      aria-haspopup="dialog"
      data-note={note.id}
    >
      {head}
      <span className="user-copy">{note.body}</span>
    </button>
  )
}

/** A DM note on the page, after its block (B9 A): only the DM receives it. */
export function DmPageNote({
  entry,
  onOpen,
  onReanchor,
  onRemove,
}: {
  entry: PlacedNote
  onOpen: () => void
  onReanchor: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="chr-book-dmnote" role="note">
      <b>
        <Lock aria-hidden="true" />
        {t('book.notes.dmPage')}
      </b>
      <span className="user-copy">{entry.note.body}</span>
      {entry.orphan && <small>{t('book.notes.orphan')}</small>}
      <span className="chr-book-sticky-acts">
        <button type="button" onClick={onOpen} aria-haspopup="dialog">
          {t('book.notes.edit')}
        </button>
        {entry.orphan && (
          <>
            <button type="button" onClick={onReanchor}>
              {t('book.notes.reanchor')}
            </button>
            <button type="button" onClick={onRemove}>
              {t('book.notes.remove')}
            </button>
          </>
        )}
      </span>
    </div>
  )
}

/** Writing or changing a note: its words, its colour and, for the DM, who sees it. */
export function NoteDialog({
  chapterId,
  editing,
  dm,
  phone,
  onRemove,
  onClose,
}: {
  chapterId: string
  editing: NonNullable<Editing>
  dm: boolean
  phone: boolean
  onRemove: (note: BookNote) => Promise<boolean>
  /** Closed after a save, with the saved note's id, so focus can land on it. */
  onClose: (savedId?: string) => void
}) {
  const { t } = useTranslation()
  const writes = useBookWrites()
  const failed = useBookFailed()
  const note = editing.kind === 'edit' ? editing.note : null
  const [id] = useState(() => note?.id ?? crypto.randomUUID())
  const [body, setBody] = useState(note?.body ?? '')
  const [colour, setColour] = useState<NoteColour>(note?.colour ?? 'yellow')
  const [place, setPlace] = useState<'margin' | 'page'>(
    note?.place ?? (editing.kind === 'new' ? editing.place : 'margin'),
  )
  const [secret, setSecret] = useState(note?.dm_only ?? place === 'page')
  const limit = place === 'page' ? noteLimits.page : noteLimits.margin
  const text = body.trim()
  const busy = writes.note.isPending || writes.removeNote.isPending

  const submit = async () => {
    if (!text) return
    const anchor =
      editing.kind === 'edit'
        ? { blockId: editing.note.block_id, index: editing.note.place_index }
        : editing.anchor
    try {
      const saved = await writes.note.mutateAsync({
        id,
        revision: note?.revision ?? null,
        draft: {
          chapter_id: chapterId,
          block_id: anchor.blockId,
          place_index: anchor.index,
          place,
          colour,
          body: text,
          dm_only: place === 'page' || (dm && secret),
        },
      })
      onClose(saved.id)
    } catch (error) {
      failed(error)
    }
  }

  const title = t(
    note ? 'book.notes.editTitle' : place === 'page' ? 'book.notes.newPage' : 'book.notes.newTitle',
  )
  const form = (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <Stack gap="md">
        {dm && !note && (
          <SegmentedControl
            value={place}
            onChange={(value) => {
              setPlace(value as 'margin' | 'page')
              if (value === 'page') setSecret(true)
            }}
            data={[
              { value: 'margin', label: t('book.notes.inMargin') },
              { value: 'page', label: t('book.notes.onPage') },
            ]}
            aria-label={t('book.notes.where')}
          />
        )}
        <Textarea
          label={t('book.notes.body')}
          autosize
          minRows={3}
          maxRows={10}
          maxLength={limit}
          value={body}
          data-autofocus
          onChange={(event) => setBody(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void submit()
          }}
        />
        {place === 'margin' && (
          <div role="radiogroup" aria-label={t('book.notes.colour')} className="chr-book-swatches">
            <Text component="span" size="sm" aria-hidden="true">
              {t('book.notes.colour')}
            </Text>
            <span>
              {noteColours.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={colour === value}
                  aria-label={t(`threads.note.colour.${value}`)}
                  className={`chr-book-swatch is-${value}`}
                  onClick={() => setColour(value)}
                />
              ))}
            </span>
          </div>
        )}
        {dm && place === 'margin' && (
          <Switch
            label={t('book.notes.secret')}
            checked={secret}
            onChange={(event) => setSecret(event.currentTarget.checked)}
          />
        )}
        <Group justify="space-between">
          {note ? (
            <Button
              variant="subtle"
              color="red"
              mih={44}
              disabled={busy}
              onClick={async () => {
                if (await onRemove(note)) onClose()
              }}
            >
              {t('book.notes.remove')}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" mih={44} loading={writes.note.isPending} disabled={!text}>
            {t('book.notes.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  )
  return phone ? (
    <Drawer
      opened
      onClose={() => onClose()}
      position="bottom"
      size="auto"
      title={title}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ content: 'chr-sheet', body: 'chr-book-drawer' }}
    >
      {form}
    </Drawer>
  ) : (
    <Modal
      opened
      onClose={() => onClose()}
      title={title}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ body: 'chr-book-drawer' }}
    >
      {form}
    </Modal>
  )
}
