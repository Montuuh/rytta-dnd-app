import { useId, useRef, useState, type CSSProperties } from 'react'
import { Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { ImageViewer } from '@/shared/ui/image-viewer'
import { usePicture } from '@/shared/ui/use-picture'
import { portraitQuery, usePortraitUpload } from '../api'
import { initials } from './initials'
import { PortraitEditor } from './portrait-editor'
import { usePortraitErrorText } from './portrait-error'
import './portrait.css'

export function CharacterPortrait({
  campaignId,
  characterId,
  name,
  path,
  size = 96,
  editable = false,
  viewable = false,
  emblem = null,
}: {
  campaignId: string
  characterId: string
  name: string
  path: string | null
  size?: number
  editable?: boolean
  /**
   * RYT-098: with a real portrait the medallion is its own button that opens the viewer. Only
   * where it does not sit inside another control; the camera stays a separate control.
   */
  viewable?: boolean
  /** RYT-112: painted class emblem worn until a portrait is uploaded; initials when absent. */
  emblem?: { thumb: string; full: string } | null
}) {
  const { t } = useTranslation()
  const errorText = usePortraitErrorText()
  const { state } = useAuth()
  const inputId = useId()
  const url = useQuery(portraitQuery(state.user!.id, path))
  const upload = usePortraitUpload(campaignId, characterId)
  const [file, setFile] = useState<File | null>(null)
  const [viewing, setViewing] = useState(false)
  const portrait = usePicture(url.data)
  const src = portrait.src
  const badge = usePicture(emblem && (size <= 128 ? emblem.thumb : emblem.full))
  const opener = useRef<HTMLButtonElement>(null)
  const label = useRef<HTMLLabelElement>(null)
  const close = () => {
    setFile(null)
    requestAnimationFrame(() => label.current?.focus())
  }
  return (
    <div
      className="portrait"
      style={{ width: size, height: size, '--portrait-size': `${size}px` } as CSSProperties}
    >
      {viewable && src ? (
        <button
          ref={opener}
          type="button"
          className="portrait-open"
          aria-haspopup="dialog"
          aria-label={t('inventory.portrait.open', { name })}
          onClick={() => setViewing(true)}
        >
          <span className="portrait-medallion">
            <img src={src} alt="" onError={portrait.onError} />
          </span>
        </button>
      ) : (
        <div className="portrait-medallion" aria-hidden={!src}>
          {src ? (
            <img src={src} alt={t('inventory.portrait.alt', { name })} onError={portrait.onError} />
          ) : badge.src ? (
            <img
              src={badge.src}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              draggable={false}
              onError={badge.onError}
            />
          ) : (
            <span className="portrait-initials" aria-hidden="true">
              {initials(name)}
            </span>
          )}
        </div>
      )}
      {editable && (
        <>
          <input
            id={inputId}
            type="file"
            accept="image/webp,image/png,image/jpeg"
            className="visually-hidden"
            disabled={upload.isPending}
            onChange={(event) => {
              const chosen = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              // RYT-074: the editor always opens to crop or fit the image before upload.
              if (chosen) {
                upload.reset()
                setFile(chosen)
              }
            }}
          />
          <label
            ref={label}
            htmlFor={inputId}
            className="portrait-edit"
            data-pending={upload.isPending || undefined}
          >
            <Camera size={16} aria-hidden="true" />
            <span className="visually-hidden">{t('inventory.portrait.change', { name })}</span>
          </label>
        </>
      )}
      {file && (
        <PortraitEditor
          file={file}
          name={name}
          pending={upload.isPending}
          error={upload.error}
          onCancel={close}
          onReplace={(chosen) => {
            upload.reset()
            setFile(chosen)
          }}
          onSave={(image) => upload.mutate(image, { onSuccess: close })}
        />
      )}
      {viewing && src && (
        <ImageViewer
          opened
          onClose={() => setViewing(false)}
          title={name}
          src={src}
          alt={t('inventory.portrait.alt', { name })}
          returnFocus={opener}
        />
      )}
      {upload.isError && !file && (
        <Text size="xs" role="alert" className="portrait-error">
          {errorText(upload.error)}
        </Text>
      )}
    </div>
  )
}
