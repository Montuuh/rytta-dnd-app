import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, Text, UnstyledButton, useComputedColorScheme } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Camera, ImageUp, SmartphoneNfc, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import type { ArtSubject } from '@/shared/lib/art-prompt'
import type { FaceEmblem } from '@/shared/lib/class-emblem'
import { firstRead } from '@/shared/lib/first-read'
import { CopyArtPrompt } from '@/shared/ui/copy-art-prompt'
import { PictureWindow } from '@/shared/ui/picture-window'
import { useShow } from '@/shared/ui/show-context'
import { usePicture } from '@/shared/ui/use-picture'
import { portraitQuery, usePortraitRemove, usePortraitUpload } from '../api'
import { initials } from './initials'
import { PortraitEditor } from './portrait-editor'
import { usePortraitErrorText } from './portrait-error'
import './portrait-plate.css'

/** How long the remove confirmation ignores taps after the question appears (ms). */
const confirmDelay = 400

/** RYT-090: a character's portrait as a plate that fills its box. Tapping it opens the picture
 * window over the page (RYT-230), where editors change it, copy the art prompt or remove it;
 * without a portrait the class emblem fills the plate in its place (RYT-269), or the monogram when
 * there is none, and editors get a camera that opens the same window with "Add portrait" and the
 * prompt. Children are overlays the consumer positions over the plate. */
export function PortraitPlate({
  campaignId,
  characterId,
  name,
  path,
  editable = false,
  fit = 'cover',
  className,
  emblem = null,
  artSubject,
  children,
}: {
  campaignId: string
  characterId: string
  name: string
  /** `undefined` while it is not known whether there is one. */
  path: string | null | undefined
  editable?: boolean
  /** 'whole' never crops: the square portrait sits on a soft copy of itself (RYT-099). */
  fit?: 'cover' | 'whole'
  className?: string
  /** RYT-112, RYT-269: the class emblem that fills the plate until there is a portrait. */
  emblem?: FaceEmblem
  /** RYT-230: what the art prompt says about the character; its name alone by default. */
  artSubject?: ArtSubject
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const errorText = usePortraitErrorText()
  const { state } = useAuth()
  const inputId = useId()
  const url = useQuery(portraitQuery(state.user!.id, path ?? null))
  const upload = usePortraitUpload(campaignId, characterId)
  const remove = usePortraitRemove(campaignId, characterId)
  const portrait = usePicture(url.data)
  const badge = usePicture(emblem === 'waiting' ? null : emblem?.full)
  const [viewer, setViewer] = useState(false)
  const [asking, setAsking] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const camera = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  const askId = useId()
  const removeButton = useRef<HTMLButtonElement>(null)
  // The viewer teaches double taps (zoom): a double tap on Remove must never remove. Keep takes
  // Remove's place and the confirmation ignores taps for a moment after the question appears.
  const askedAt = useRef(0)
  const [armed, setArmed] = useState(true)
  // The question takes the place of Remove: focus moves into it and back.
  const ask = (next: boolean) => {
    setAsking(next)
    if (next) {
      askedAt.current = performance.now()
      setArmed(false)
      window.setTimeout(() => setArmed(true), confirmDelay)
    }
    requestAnimationFrame(() => (next ? keep : removeButton).current?.focus())
  }
  const src = portrait.src
  const loading = path === undefined || firstRead(url) || (!src && emblem === 'waiting')
  // A portrait on its way is preceded by nothing that would then give way to it.
  const painted = src || loading ? null : badge.src
  // An emblem is painted on dark: in the light themes what lies on it takes the dark materials.
  const dark = useComputedColorScheme('dark') === 'light' && !!painted
  // Focus goes back to the plate, or to the camera once the portrait is gone; after a change it
  // waits for the new picture to load.
  const wantFocus = useRef(false)
  const [focusRequest, setFocusRequest] = useState(0)
  const refocus = () => {
    wantFocus.current = true
    setFocusRequest((count) => count + 1)
  }
  useEffect(() => {
    if (!wantFocus.current || loading) return
    const target = opener.current ?? camera.current
    if (!target) return
    wantFocus.current = false
    requestAnimationFrame(() => target.focus())
  }, [src, loading, focusRequest])
  // RYT-266: the DM shows the portrait alone; whose it is never leaves with it.
  const tools = useShow()
  const showButton = tools && path && src && (
    <Button
      leftSection={<SmartphoneNfc size={18} aria-hidden="true" />}
      onClick={() =>
        tools.show({
          source: { bucket: 'character-portraits', full: path },
          src,
          title: '',
          alt: '',
          label: name,
        })
      }
    >
      {t('showing.show')}
    </Button>
  )
  const cameraButton = editable && (
    <UnstyledButton
      ref={camera}
      className="portrait-plate-camera"
      data-pending={upload.isPending || undefined}
      aria-haspopup="dialog"
      title={t(path ? 'inventory.portrait.replace' : 'inventory.portrait.add')}
      onClick={() => setViewer(true)}
    >
      <Camera size={18} aria-hidden="true" />
      {/* A portrait that cannot be shown can still be replaced. */}
      <span className="visually-hidden">
        {t(path ? 'inventory.portrait.replace' : 'inventory.portrait.add')}
      </span>
    </UnstyledButton>
  )
  const closeViewer = () => {
    setViewer(false)
    setAsking(false)
    remove.reset()
  }
  const closeEditor = () => {
    setFile(null)
    refocus()
  }
  return (
    <div
      className={`portrait-plate${dark ? ' dark-ground' : ''} ${className ?? ''}`}
      data-empty={!src || undefined}
      data-emblem={painted ? '' : undefined}
      data-fit={fit}
    >
      <div className="portrait-plate-art">
        {(src ?? painted) && fit === 'whole' && (
          <img
            className="portrait-plate-backdrop"
            src={(src ?? painted)!}
            alt=""
            aria-hidden="true"
          />
        )}
        {src ? (
          <button
            ref={opener}
            type="button"
            className="portrait-plate-open"
            aria-haspopup="dialog"
            aria-label={t('inventory.portrait.open', { name })}
            onClick={() => setViewer(true)}
          >
            <img src={src} alt="" onError={portrait.onError} />
          </button>
        ) : painted ? (
          <img
            className="portrait-plate-emblem"
            src={painted}
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={badge.onError}
          />
        ) : (
          <div className="portrait-plate-empty" />
        )}
      </div>
      <div className="portrait-plate-content">
        {painted && cameraButton}
        {!src && !painted && (
          <div className="portrait-plate-blank" aria-busy={loading || undefined}>
            {/* J2-41: the camera is a quiet badge on the face, not a second primary button. */}
            <span className="portrait-plate-face">
              {!loading && (
                <span className="portrait-plate-monogram" aria-hidden="true">
                  {initials(name)}
                </span>
              )}
              {!loading && cameraButton}
            </span>
          </div>
        )}
        {children}
        {upload.isError && !file && (
          <Alert color="red" role="alert" className="portrait-plate-error">
            {errorText(upload.error)}
          </Alert>
        )}
      </div>
      {editable && (
        <input
          ref={input}
          id={inputId}
          type="file"
          accept="image/webp,image/png,image/jpeg"
          className="visually-hidden portrait-plate-input"
          // The window's "Change portrait" or "Add portrait" opens this picker.
          aria-label={t('inventory.portrait.change', { name })}
          tabIndex={-1}
          disabled={upload.isPending}
          onChange={(event) => {
            const chosen = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (chosen) {
              upload.reset()
              setFile(chosen)
            }
          }}
        />
      )}
      {viewer && (
        <PictureWindow
          title={name}
          src={src}
          alt={t('inventory.portrait.alt', { name })}
          empty={
            badge.src ? (
              <img className="portrait-window-emblem" src={badge.src} alt="" />
            ) : (
              <span className="portrait-window-empty" aria-hidden="true">
                {initials(name)}
              </span>
            )
          }
          onClose={closeViewer}
          notice={
            editable && (asking || remove.isError) ? (
              <>
                {asking && (
                  <Text id={askId} className="portrait-viewer-ask user-copy">
                    {t('inventory.portrait.removeAsk', { name })}
                  </Text>
                )}
                {remove.isError && (
                  <Text role="alert" className="portrait-viewer-error">
                    {t('inventory.portrait.removeError')}
                  </Text>
                )}
              </>
            ) : undefined
          }
          actions={
            editable ? (
              <>
                {asking ? (
                  <>
                    {/* Confirm sits where Change was and Keep where Remove was. */}
                    <Button
                      variant="default"
                      className="portrait-danger portrait-confirm"
                      loading={remove.isPending}
                      aria-disabled={!armed || undefined}
                      onClick={() => {
                        if (performance.now() - askedAt.current < confirmDelay) return
                        remove.mutate(undefined, {
                          onSuccess: () => {
                            closeViewer()
                            refocus()
                          },
                        })
                      }}
                    >
                      {t('inventory.portrait.removeConfirm')}
                    </Button>
                    <Button
                      ref={keep}
                      variant="subtle"
                      aria-describedby={askId}
                      onClick={() => ask(false)}
                    >
                      {t('inventory.portrait.keep')}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="default"
                      leftSection={<ImageUp size={18} aria-hidden="true" />}
                      onClick={() => {
                        closeViewer()
                        input.current?.click()
                        refocus()
                      }}
                    >
                      {t(path ? 'inventory.portrait.replace' : 'inventory.portrait.add')}
                    </Button>
                    {showButton}
                    {path && (
                      <Button
                        ref={removeButton}
                        variant="default"
                        className="portrait-danger"
                        leftSection={<Trash2 size={18} aria-hidden="true" />}
                        onClick={() => ask(true)}
                      >
                        {t('inventory.portrait.remove')}
                      </Button>
                    )}
                  </>
                )}
                {/* Stays during the question, so the window keeps its height and Keep lands
                    exactly where Remove was. */}
                <CopyArtPrompt subject={artSubject ?? { kind: 'character', name }} />
              </>
            ) : (
              showButton || undefined
            )
          }
        />
      )}
      {file && (
        <PortraitEditor
          file={file}
          name={name}
          pending={upload.isPending}
          error={upload.error}
          onCancel={closeEditor}
          onReplace={(chosen) => {
            upload.reset()
            setFile(chosen)
          }}
          onSave={(image) => upload.mutate(image, { onSuccess: closeEditor })}
        />
      )}
    </div>
  )
}
