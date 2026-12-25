import { useRef, useState, type ReactNode } from 'react'
import { Button, Text } from '@mantine/core'
import { ImageUp, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import './forge.css'

/**
 * The Picture section of the item forms: drop or pick a file, see it, replace or remove it. The
 * stored picture (`stored`) shows until the person picks another or removes it.
 */
export function ItemImageField({
  id,
  busy,
  preview,
  removed,
  stored,
  keepStored = false,
  onPick,
  onRemove,
}: {
  id: string
  busy: boolean
  /** Object URL of a freshly chosen picture. */
  preview: string | null
  /** The person removed the stored picture. */
  removed: boolean
  /** The picture already saved, drawn by the caller; null without one. */
  stored: ReactNode | null
  /** The stored picture can be replaced but not removed (a change proposal). */
  keepStored?: boolean
  onPick: (file: File | null) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const showsStored = !preview && !removed && stored !== null
  return (
    <fieldset className="plain-fieldset">
      <legend>
        <Text fw={600} size="sm" mb={6}>
          {t('catalogue.image')}
        </Text>
      </legend>
      <div
        className="forge-drop"
        data-dragging={dragging || undefined}
        onDragOver={(event) => {
          event.preventDefault()
          if (!busy) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          if (!busy) onPick(event.dataTransfer.files[0] ?? null)
        }}
      >
        <label className="forge-drop-target">
          <input
            ref={input}
            type="file"
            className="forge-file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            aria-describedby={`${id}-image-help`}
            onChange={(event) => {
              const next = event.currentTarget.files?.[0] ?? null
              event.currentTarget.value = ''
              onPick(next)
            }}
          />
          <span className="forge-drop-thumb">
            {preview ? (
              <img src={preview} alt={t('catalogue.imagePreview')} width={64} height={64} />
            ) : showsStored ? (
              stored
            ) : (
              <ImageUp size={26} aria-hidden="true" />
            )}
          </span>
          <span className="forge-drop-copy">
            <span className="forge-drop-title">
              {dragging
                ? t('forge.dropActive')
                : preview || showsStored
                  ? t('forge.replaceImage')
                  : t('forge.dropTitle')}
            </span>
            <span className="forge-drop-help" id={`${id}-image-help`}>
              {t('catalogue.imageHelp')}
            </span>
          </span>
        </label>
        {(preview || (showsStored && !keepStored)) && (
          <Button
            type="button"
            variant="subtle"
            color="red"
            className="forge-drop-remove"
            leftSection={<Trash2 size={16} aria-hidden="true" />}
            disabled={busy}
            // The button goes away with the picture: focus moves to the file picker.
            onClick={() => {
              onRemove()
              requestAnimationFrame(() => input.current?.focus())
            }}
          >
            {t('catalogue.removeImage')}
          </Button>
        )}
      </div>
    </fieldset>
  )
}
