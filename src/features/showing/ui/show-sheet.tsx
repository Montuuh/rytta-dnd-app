import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Button } from '@mantine/core'
import { Camera, ImageIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Drawer } from '@/shared/ui/overlays'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import { stay, useTopLayerKeys } from '@/shared/ui/top-layer-keys'
import { usePhone, useTouch } from '@/shared/ui/use-viewport'
import type { PaperKind } from '../domain/shows'
import { Paper } from './paper'
import { paperKinds, useSamples } from './samples'
import './send-sheet.css'
import './show-sheet.css'

export type ShowSheetProps = {
  opened: boolean
  onClose: () => void
  /** The row "Del Álbum", which belongs to Crónicas and comes made. */
  album: ReactNode
  onWrite: (paper: PaperKind) => void
  onPhoto: (file: File) => void
}

/** RYT-266 (M3): something new to show, from Inicio. Each thing is a way in; nothing here is filled. */
export function ShowSheet({ opened, ...props }: ShowSheetProps): ReactNode {
  return opened && <OpenSheet {...props} />
}

function OpenSheet({ onClose, album, onWrite, onPhoto }: Omit<ShowSheetProps, 'opened'>) {
  const { t } = useTranslation()
  const phone = usePhone()
  const samples = useSamples()
  useTopLayerKeys(true, onClose, stay)
  useLayoutEffect(() => {
    ignoreSecondTap()
    return () => ignoreSecondTap()
  }, [])
  return (
    <Drawer
      opened
      onClose={onClose}
      closeOnEscape={false}
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 440}
      zIndex={460}
      title={t('showing.show')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ content: 'show-sheet', body: 'show-sheet-body' }}
    >
      {album}
      <section aria-labelledby="show-write">
        <h3 id="show-write" className="show-head">
          {t('showing.write')}
        </h3>
        <ul className="show-papers">
          {paperKinds.map((kind) => (
            <li key={kind}>
              <button
                type="button"
                className="btn btn-leather show-paper"
                onClick={() => onWrite(kind)}
              >
                <span className="show-paper-art">
                  <Paper content={samples[kind]} size="thumb" />
                </span>
                {t(`showing.kind.${kind}`)}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="show-photo" className="show-last">
        <h3 id="show-photo" className="show-head">
          {t('showing.photo')}
        </h3>
        <div className="show-two">
          <PhotoButtons onPhoto={onPhoto} />
        </div>
      </section>
    </Drawer>
  )
}

/** The camera where there is one in the hand, and what this device keeps. */
export function PhotoButtons({ onPhoto }: { onPhoto: (file: File) => void }) {
  const { t } = useTranslation()
  const touch = useTouch()
  const phone = usePhone()
  return (
    <>
      {touch && (
        <PhotoButton camera onPhoto={onPhoto}>
          {t('showing.takeNow')}
        </PhotoButton>
      )}
      <PhotoButton onPhoto={onPhoto}>
        {t(phone ? 'showing.fromPhone' : 'showing.fromDevice')}
      </PhotoButton>
    </>
  )
}

function PhotoButton({
  camera = false,
  onPhoto,
  children,
}: {
  camera?: boolean
  onPhoto: (file: File) => void
  children: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const Icon = camera ? Camera : ImageIcon
  return (
    <>
      <Button
        variant="default"
        leftSection={<Icon size={20} aria-hidden="true" />}
        onClick={() => input.current?.click()}
      >
        {children}
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture={camera ? 'environment' : undefined}
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          // The same one again is another choice.
          event.currentTarget.value = ''
          if (file) onPhoto(file)
        }}
      />
    </>
  )
}
