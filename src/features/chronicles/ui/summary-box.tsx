import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { Button, Checkbox, Loader, Textarea, VisuallyHidden } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { ImagePlus, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { useAlbum } from '../album-api'
import { kept, type Picture } from '../domain/album'
import { bookLimits } from '../domain/book'
import {
  addPrompt,
  promptUsed,
  summaryCount,
  summaryLimit,
  summaryPrompts,
  type SummaryPrompt,
} from '../domain/summary'
import type { SummaryText } from '../domain/summary-draft'
import { PicturePicker } from './book-pictures'
import { PictureImage } from './picture-thumb'
import '@fontsource-variable/literata/wght.css'
import '@fontsource-variable/literata/wght-italic.css'
import './summary-editor.css'

/** The first prompt is the text's placeholder; the others add a line of their own. */
const [first, ...others] = summaryPrompts
type Other = Exclude<SummaryPrompt, typeof first>

export type SummaryBoxProps = {
  value: SummaryText
  /** With `value.share` null the box "Los jugadores lo leen…" is not on screen (T3). */
  onChange: (value: SummaryText) => void
  /** The roll an uploaded picture goes to. */
  episode: number | null
  /** A save is on its way: what was sent stays as it is, and the keyboard stays where it is. */
  busy?: boolean
  titleRef?: RefObject<HTMLTextAreaElement | null>
  textRef?: RefObject<HTMLTextAreaElement | null>
  /** What the text is called, when the page around it does not say. */
  label?: string
  /** Drawn as form fields, with their names over them, where the page around it is a form. */
  fields?: boolean
  /** The session's close writes words only: a picture is chosen on the episode's page. */
  picture?: boolean
  /** Offered while the text is over the limit: take it to the Libro. */
  onAsChapter?: () => void
}

/** RYT-258 (H7): an episode's title, its one text with its prompts, its picture and the count. */
export function SummaryBox({
  value,
  onChange,
  episode,
  busy = false,
  titleRef,
  textRef,
  label,
  fields = false,
  picture = true,
  onAsChapter,
}: SummaryBoxProps) {
  const { t } = useTranslation()
  const ownText = useRef<HTMLTextAreaElement>(null)
  const text = textRef ?? ownText
  const countId = useId()
  const set = (patch: Partial<SummaryText>) => onChange({ ...value, ...patch })

  const add = (prompt: Other) => {
    if (busy) return
    const next = addPrompt(value.summary, t(`cover.write.told.${prompt}`))
    // In the same tap, so a phone opens its keyboard on the new line.
    flushSync(() => set({ summary: next.text }))
    text.current?.focus()
    text.current?.setSelectionRange(next.caret, next.caret)
  }

  return (
    <div className={`sum-box${fields ? ' is-fields' : ''}`}>
      <Textarea
        ref={titleRef}
        variant={fields ? 'default' : 'unstyled'}
        classNames={{ input: 'sum-field sum-title user-copy' }}
        label={fields ? t('cover.write.title') : undefined}
        aria-label={fields ? undefined : t('cover.write.title')}
        placeholder={fields ? undefined : t('cover.write.title')}
        autosize
        minRows={1}
        maxLength={bookLimits.title}
        readOnly={busy}
        value={value.title}
        onChange={(event) => set({ title: event.currentTarget.value.replace(/\s*\n\s*/g, ' ') })}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          text.current?.focus()
        }}
      />
      <Textarea
        ref={text}
        variant={fields ? 'default' : 'unstyled'}
        classNames={{ input: 'sum-field sum-text user-copy' }}
        label={fields ? (label ?? t('cover.write.text')) : undefined}
        aria-label={fields ? undefined : (label ?? t('cover.write.text'))}
        aria-describedby={countId}
        placeholder={t(`cover.write.${first}`)}
        autosize
        minRows={4}
        readOnly={busy}
        value={value.summary}
        onChange={(event) => set({ summary: event.currentTarget.value })}
      />
      {others
        .filter((prompt) => !promptUsed(value.summary, t(`cover.write.told.${prompt}`)))
        .map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="sum-prompt"
            aria-disabled={busy || undefined}
            onClick={() => add(prompt)}
          >
            {t(`cover.write.${prompt}`)}
            <Plus size={18} aria-hidden="true" />
          </button>
        ))}
      <div className="sum-foot">
        {picture && (
          <SummaryPicture
            cover={value.cover}
            episode={episode}
            busy={busy}
            onChange={(cover) => set({ cover })}
          />
        )}
        <Count id={countId} text={value.summary} onAsChapter={onAsChapter} />
      </div>
      {value.share !== null && (
        <ShareCheck checked={value.share} busy={busy} onChange={(share) => set({ share })} />
      )}
    </div>
  )
}

/** T3: with Crónicas off, whether Players read this text in Grupo. */
export function ShareCheck({
  checked,
  busy,
  onChange,
}: {
  checked: boolean
  busy: boolean
  onChange: (share: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <Checkbox
      size="md"
      className="sum-share"
      label={t('cover.write.share')}
      checked={checked}
      aria-disabled={busy || undefined}
      onChange={(event) => {
        if (!busy) onChange(event.currentTarget.checked)
      }}
    />
  )
}

/**
 * "101 de 600", said aloud only when it gets near the limit, reaches it or passes it. How much is
 * too much shows in the line that stays in sight beside Guardar.
 */
function Count({ id, text, onAsChapter }: { id: string; text: string; onAsChapter?: () => void }) {
  const { t } = useTranslation()
  const { count, level, excess } = summaryCount(text)
  const words =
    level === 'over'
      ? t('cover.write.over', { count: excess })
      : t('cover.write.left', { count: summaryLimit - count })
  const latest = useRef(words)
  useEffect(() => {
    latest.current = words
  })
  const [spoken, setSpoken] = useState('')
  useEffect(() => setSpoken(level === 'ok' ? '' : latest.current), [level])
  return (
    <div className="sum-count-side">
      {level === 'over' && onAsChapter && (
        <Button variant="default" size="compact-md" mih={44} onClick={onAsChapter}>
          {t('cover.write.asChapter')}
        </Button>
      )}
      <span id={id} className="sum-count" data-level={level}>
        {t('cover.write.count', { count, limit: summaryLimit })}
      </span>
      <VisuallyHidden role="status">{spoken}</VisuallyHidden>
    </div>
  )
}

function SummaryPicture({
  cover,
  episode,
  busy,
  onChange,
}: {
  cover: Picture | null
  episode: number | null
  busy: boolean
  onChange: (cover: Picture | null) => void
}) {
  const { t } = useTranslation()
  const [picking, setPicking] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  // A picture the album lost is not shown, and is not taken off either.
  const shown = cover && !cover.removed_at ? cover : null
  const label = t(shown ? 'cover.write.changePicture' : 'cover.write.addPicture')
  const back = () => {
    setPicking(false)
    focusWhenReady(() => button.current)
  }
  return (
    <div className="sum-picture">
      {shown && (
        <span className="sum-thumb">
          <PictureImage path={shown.thumb_path} alt={shown.alt || shown.caption} eager />
        </span>
      )}
      <Button
        ref={button}
        variant="subtle"
        px={shown ? 8 : 4}
        mih={44}
        leftSection={shown ? undefined : <ImagePlus size={18} aria-hidden="true" />}
        aria-disabled={busy || undefined}
        onClick={() => !busy && setPicking(true)}
      >
        {label}
      </Button>
      {shown && (
        <Button
          variant="subtle"
          color="gray"
          px={8}
          mih={44}
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return
            onChange(null)
            button.current?.focus()
          }}
        >
          {t('cover.write.removePicture')}
        </Button>
      )}
      {picking && (
        <CoverPicker
          title={label}
          episode={episode}
          initial={shown?.id ?? null}
          onClose={back}
          onPick={(picture) => {
            onChange(picture)
            back()
          }}
        />
      )}
    </div>
  )
}

/** The album is asked for only once someone wants a picture. */
function CoverPicker({
  title,
  episode,
  initial,
  onClose,
  onPick,
}: {
  title: string
  episode: number | null
  initial: string | null
  onClose: () => void
  onPick: (picture: Picture) => void
}) {
  const { t } = useTranslation()
  const album = useAlbum()
  const failed = !album.data && album.isError
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (!failed) return
    notifications.show({ color: 'red', message: t('chronicles.loadError.album') })
    close.current()
  }, [failed, t])
  if (!album.data) return <Loader size={18} role="status" aria-label={t('common.loading')} />
  // Everyone at the table reads the summary, so a picture only the DM sees is not offered.
  const choices = kept(album.data).filter((picture) => !picture.dm_only)
  return (
    <PicturePicker
      opened
      layout="cover"
      title={title}
      episode={episode}
      initial={initial ? [initial] : []}
      choices={choices}
      onClose={onClose}
      onPick={(_layout, [id]) => {
        const picture = choices.find((choice) => choice.id === id)
        if (picture) onPick(picture)
      }}
    />
  )
}
