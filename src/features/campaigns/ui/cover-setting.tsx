import { useEffect, useRef, useState, type RefObject } from 'react'
import { ActionIcon, CloseButton, Drawer, Loader, UnstyledButton } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { ChevronLeft, ChevronRight, Image } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { closeOnEscapeWhileOpening } from '@/shared/ui/escape-while-opening'
import { focusLost } from '@/shared/ui/focus-lost'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { DrawerRoot } from '@/shared/ui/overlays'
import { CampaignCoverArt } from './campaign-cover'
import { CoverLineAction } from './cover-line-action'
import { CoverPicker } from './cover-picker'
import { useCoverSetting, type CoverAsk, type CoverSetting } from './use-cover-setting'
import '@/shared/ui/rows.css'
import './cover-setting.css'

/**
 * The eight paintings, the current one marked. With `onBack` it stands on the settings sheet: Back,
 * Escape and the arrow return there, and the cross closes both.
 */
export function CoverSheet({
  opened,
  setting,
  onBack,
  onClose,
}: {
  opened: boolean
  setting: CoverSetting
  onBack?: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const wide = useMediaQuery('(min-width: 48em)')
  const body = useRef<HTMLDivElement>(null)
  const { failure, line, pending } = setting
  // The pressed action leaves with its line: the keyboard goes to the painting that is on.
  const act = (ask: CoverAsk) => {
    const answered = setting.run(ask)
    const chosen = () =>
      body.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
    requestAnimationFrame(() => {
      if (!focusLost('.cover-line')) return
      chosen()?.focus()
      const from = document.activeElement
      // An undo may end on the painting another DM chose since.
      void answered.then(() => focusWhenReady(chosen, { from, leaving: null }))
    })
  }
  return (
    <DrawerRoot
      opened={opened}
      onClose={onBack ?? onClose}
      position={wide ? 'right' : 'bottom'}
      size={wide ? '24rem' : 'auto'}
      className="bottom-sheet cover-sheet"
      data-position={wide ? 'right' : 'bottom'}
      returnFocus={false}
    >
      <Drawer.Overlay />
      <Drawer.Content>
        <Drawer.Header>
          {onBack && (
            <ActionIcon
              variant="subtle"
              size={44}
              className="cover-sheet-back"
              aria-label={t('common.back')}
              onClick={onBack}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </ActionIcon>
          )}
          <Drawer.Title>{t('start.create.cover')}</Drawer.Title>
          <CloseButton
            size={44}
            className="cover-sheet-close"
            aria-label={t('panel.close')}
            onClick={onClose}
          />
        </Drawer.Header>
        <Drawer.Body ref={body}>
          <CoverPicker
            look="apply"
            label={t('start.create.cover')}
            value={setting.shown}
            busy={pending}
            onPick={setting.pick}
          />
          <div className="cover-line">
            {pending && <Loader size={18} className="cover-line-wait" aria-hidden="true" />}
            <span role="status">{!pending && !failure && line?.text}</span>
            {!pending && !failure && line?.undo && (
              <CoverLineAction onPress={() => act(line.undo!)} />
            )}
            {!pending && failure && (
              <>
                <span role="alert" className="cover-line-failure">
                  {t(`start.cover.error.${failure.reason}`)}
                </span>
                {failure.reason !== 'forbidden' && (
                  <CoverLineAction retry onPress={() => act(failure)} />
                )}
              </>
            )}
          </div>
        </Drawer.Body>
      </Drawer.Content>
    </DrawerRoot>
  )
}

/** The first row of the settings sheet: the painting the campaign has now and its name. */
export function CoverRow({
  setting,
  buttonRef,
  expanded,
  onOpen,
}: {
  setting: CoverSetting
  buttonRef: RefObject<HTMLButtonElement | null>
  expanded: boolean
  onOpen: () => void
}) {
  const { t } = useTranslation()
  return (
    <li className="rows-line">
      <UnstyledButton
        ref={buttonRef}
        className="rows-press"
        aria-haspopup="dialog"
        aria-expanded={expanded}
        onClick={onOpen}
      >
        <span className="cover-row-art">
          <CampaignCoverArt cover={setting.shown} />
        </span>
        <span className="rows-words">
          <span className="rows-name">{t('start.create.cover')}</span>{' '}
          <span className="rows-note">{setting.name}</span>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </UnstyledButton>
    </li>
  )
}

/** The same entry in the side list of panels, first of its settings. It holds its own sheet. */
export function CoverNavEntry() {
  const { t } = useTranslation()
  const setting = useCoverSetting()
  const [opened, setOpened] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const stopEarlyEscape = useRef<() => void>(() => {})
  useEffect(() => () => stopEarlyEscape.current(), [])
  const close = () => {
    setOpened(false)
    stopEarlyEscape.current()
    setting.left(() => button.current)
    focusWhenReady(() => button.current)
  }
  return (
    <li>
      <UnstyledButton
        ref={button}
        className="dm-nav-link cover-nav"
        aria-haspopup="dialog"
        aria-expanded={opened}
        onClick={() => {
          setting.opened()
          setOpened(true)
          stopEarlyEscape.current()
          stopEarlyEscape.current = closeOnEscapeWhileOpening(close)
        }}
      >
        <Image size={22} aria-hidden="true" />
        <span className="dm-nav-label">{t('start.create.cover')}</span>
        <span className="cover-nav-art">
          <CampaignCoverArt cover={setting.shown} />
        </span>
        <span className="visually-hidden"> {setting.name}</span>
      </UnstyledButton>
      <CoverSheet opened={opened} setting={setting} onClose={close} />
    </li>
  )
}
