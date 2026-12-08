import { useEffect, useState } from 'react'
import { Button, FileButton, Group, Stack, Text } from '@mantine/core'
import { ImagePlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/shared/ui/overlays'
import { usePictureUploads } from '../album-api'
import type { Picture } from '../domain/album'
import { pictureLayouts, type PictureLayout } from '../domain/book'
import { PictureImage } from './picture-thumb'
import { UploadTile } from './upload-tile'

/** A small page drawn with the picture where the layout puts it (L8 A). */
export function LayoutDiagram({ layout }: { layout: PictureLayout }) {
  return (
    <span className={`chr-book-mini is-${layout}`} aria-hidden="true">
      <i />
      <i />
      {layout === 'gallery' ? (
        <>
          <b />
          <b />
        </>
      ) : (
        <b />
      )}
      <i />
      <i />
    </span>
  )
}

/** The four layouts as a choice of small pages. */
export function LayoutChoice({
  value,
  onChange,
}: {
  value: PictureLayout | null
  onChange: (layout: PictureLayout) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="chr-book-layouts" role="group" aria-label={t('book.layout')}>
      {pictureLayouts.map((layout) => (
        <button
          key={layout}
          type="button"
          aria-pressed={value === layout}
          onClick={() => onChange(layout)}
        >
          <LayoutDiagram layout={layout} />
          <span>{t(`book.layout.${layout}`)}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * Picks album pictures for a block or a cover: first the layout (unless given), then 1 to 3.
 * L3 A: «Subir foto» sends a new one to the album, in the roll of the chapter's episode; once it
 * lands it is picked, and a single picture goes straight into the chapter.
 */
export function PicturePicker({
  opened,
  onClose,
  choices,
  layout: fixedLayout,
  initial = [],
  title,
  episode,
  onPick,
}: {
  opened: boolean
  onClose: () => void
  choices: Picture[]
  /** null asks for the layout first; 'cover' picks one picture without a layout. */
  layout: PictureLayout | 'cover' | null
  initial?: string[]
  title: string
  /** The roll an uploaded picture goes to. */
  episode: number | null
  onPick: (layout: PictureLayout, ids: string[]) => void
}) {
  const { t } = useTranslation()
  const [layout, setLayout] = useState<PictureLayout | null>(
    fixedLayout === 'cover' ? 'full' : fixedLayout,
  )
  const [picked, setPicked] = useState<string[]>(initial)
  const max = layout === 'gallery' ? 3 : 1
  const min = layout === 'gallery' ? 2 : 1
  const uploads = usePictureUploads()
  const [waiting, setWaiting] = useState<string[]>([])
  // An uploaded picture counts as picked once it lands in the album.
  const landed = waiting.filter((id) => choices.some((choice) => choice.id === id))
  const chosen = [...new Set([...picked, ...landed])].slice(0, max)
  const toggle = (id: string) => {
    setPicked(
      chosen.includes(id)
        ? chosen.filter((x) => x !== id)
        : max === 1
          ? [id]
          : chosen.length < max
            ? [...chosen, id]
            : chosen,
    )
    setWaiting((list) => list.filter((x) => !landed.includes(x)))
  }
  const upload = (payload: File[] | File | null) => {
    const files = payload === null ? [] : Array.isArray(payload) ? payload : [payload]
    const images = files.filter((file) => file.type.startsWith('image/')).slice(0, max)
    if (!images.length) return
    const ids = uploads.add(images, {
      episode,
      caption: '',
      alt: '',
      albums: [],
      people: [],
      dm_only: false,
    })
    setWaiting((list) => [...list, ...ids])
  }
  // A single picture goes straight into the chapter.
  const arrived = max === 1 ? landed[0] : undefined
  useEffect(() => {
    if (arrived && layout) onPick(layout, [arrived])
  }, [arrived, layout, onPick])
  const sending = uploads.uploads.filter((u) => waiting.includes(u.id))
  const uploadButton = (
    <FileButton onChange={upload} accept="image/*" multiple={max > 1}>
      {(props) => (
        <Button
          {...props}
          variant="default"
          leftSection={<ImagePlus size={18} aria-hidden="true" />}
        >
          {t('book.pictureUpload')}
        </Button>
      )}
    </FileButton>
  )
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={title}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      size="lg"
      centered
    >
      {!layout ? (
        <LayoutChoice value={null} onChange={setLayout} />
      ) : choices.length === 0 && sending.length === 0 ? (
        <Stack gap="md" align="flex-start">
          <Text c="dimmed">{t('book.picturesNone')}</Text>
          {uploadButton}
        </Stack>
      ) : (
        <Stack gap="md">
          {max > 1 && <Text size="sm">{t('book.picturesPick', { count: max })}</Text>}
          <ul className="chr-pick-grid">
            {sending.map((u) => (
              <UploadTile
                key={u.id}
                upload={u}
                onRetry={uploads.retry}
                onDiscard={uploads.discard}
              />
            ))}
            {choices.map((choice) => (
              <li key={choice.id}>
                <button
                  type="button"
                  className="chr-pick"
                  aria-pressed={chosen.includes(choice.id)}
                  aria-label={choice.caption || choice.alt || t('chronicles.album.noCaption')}
                  onClick={() => toggle(choice.id)}
                >
                  <PictureImage path={choice.thumb_path} alt="" />
                </button>
              </li>
            ))}
          </ul>
          <Group justify="space-between">
            {uploadButton}
            <Button disabled={chosen.length < min} onClick={() => onPick(layout, chosen)}>
              {t('book.pictureUse')}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  )
}
