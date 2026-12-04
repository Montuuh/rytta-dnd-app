import { useState } from 'react'
import { Button, Group, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/shared/ui/overlays'
import type { Picture } from '../domain/album'
import { pictureLayouts, type PictureLayout } from '../domain/book'
import { PictureImage } from './picture-thumb'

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

/** Picks album pictures for a block or a cover: first the layout (unless given), then 1 to 3. */
export function PicturePicker({
  opened,
  onClose,
  choices,
  layout: fixedLayout,
  initial = [],
  title,
  onPick,
}: {
  opened: boolean
  onClose: () => void
  choices: Picture[]
  /** null asks for the layout first; 'cover' picks one picture without a layout. */
  layout: PictureLayout | 'cover' | null
  initial?: string[]
  title: string
  onPick: (layout: PictureLayout, ids: string[]) => void
}) {
  const { t } = useTranslation()
  const [layout, setLayout] = useState<PictureLayout | null>(
    fixedLayout === 'cover' ? 'full' : fixedLayout,
  )
  const [picked, setPicked] = useState<string[]>(initial)
  const max = layout === 'gallery' ? 3 : 1
  const min = layout === 'gallery' ? 2 : 1
  const toggle = (id: string) =>
    setPicked((list) =>
      list.includes(id)
        ? list.filter((x) => x !== id)
        : max === 1
          ? [id]
          : list.length < max
            ? [...list, id]
            : list,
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
      ) : choices.length === 0 ? (
        <Text c="dimmed">{t('book.picturesNone')}</Text>
      ) : (
        <Stack gap="md">
          {max > 1 && <Text size="sm">{t('book.picturesPick', { count: max })}</Text>}
          <ul className="chr-pick-grid">
            {choices.map((choice) => (
              <li key={choice.id}>
                <button
                  type="button"
                  className="chr-pick"
                  aria-pressed={picked.includes(choice.id)}
                  aria-label={choice.caption || choice.alt || t('chronicles.album.noCaption')}
                  onClick={() => toggle(choice.id)}
                >
                  <PictureImage path={choice.thumb_path} alt="" />
                </button>
              </li>
            ))}
          </ul>
          <Group justify="flex-end">
            <Button
              disabled={picked.length < min}
              onClick={() => onPick(layout, picked.slice(0, max))}
            >
              {t('book.pictureUse')}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  )
}
