import { useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ContentSheet } from '@/shared/ui/content-sheet'
import { usePhone } from '@/shared/ui/use-viewport'
import { DrawnAdd, DrawnOpen, DrawnShare, DrawnShareOnTop } from './install-drawings'
import './push.css'

/** RYT-264 (A4): an iPhone or iPad only gets notices from the home screen, and only by hand. */
export function InstallSheet({
  open,
  last,
  onClose,
  onClosed,
  finalFocus,
}: {
  open: boolean
  /** What to do once Rytta is open from there: it depends on what was touched here. */
  last: string
  onClose: () => void
  onClosed: () => void
  finalFocus: () => HTMLElement | null
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  // With large text it is taller than the phone and holds no control: the arrows need a stop in it.
  const [guide, setGuide] = useState<HTMLDivElement | null>(null)
  const [scrolls, setScrolls] = useState(false)
  useEffect(() => {
    const frame = guide?.parentElement
    if (!frame) return
    const watch = new ResizeObserver(() => setScrolls(frame.scrollHeight > frame.clientHeight))
    watch.observe(frame)
    watch.observe(guide)
    return () => watch.disconnect()
  }, [guide])
  const steps = [
    {
      Drawn: phone ? DrawnShare : DrawnShareOnTop,
      does: t('notices.install.share'),
      help: t('notices.install.shareHelp'),
    },
    { Drawn: DrawnAdd, does: t('notices.install.add'), help: t('notices.install.addHelp') },
    { Drawn: DrawnOpen, does: t('notices.install.open'), help: last },
  ]
  return (
    <ContentSheet
      open={open}
      onClose={onClose}
      onClosed={onClosed}
      title={t('notices.install.title')}
      finalFocus={finalFocus}
    >
      <div
        ref={setGuide}
        className="install-guide"
        role="group"
        aria-label={t('notices.install.title')}
        tabIndex={scrolls ? 0 : undefined}
      >
        {/* The role stays where a browser drops it with the markers. */}
        <ol className="install-steps" role="list">
          {steps.map(({ Drawn, does, help }, at) => (
            <li key={at}>
              <Drawn />
              <div>
                <b>
                  <span>{at + 1}.</span> {does}
                </b>
                <p>{help}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="install-again">
          <KeyRound size={20} aria-hidden="true" />
          {t('notices.install.again')}
        </p>
      </div>
    </ContentSheet>
  )
}
