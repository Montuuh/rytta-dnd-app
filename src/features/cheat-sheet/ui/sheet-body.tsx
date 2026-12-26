import type { ReactNode } from 'react'
import { ActionIcon, CloseButton, Tabs } from '@mantine/core'
import { Maximize } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { isLeaf, leafKeys } from '../domain/leaves'
import { useLeaves } from './leaves-part'
import { closeCheatSheet, openWhole } from './open-sheet'
import { panelId, tabsId } from './panel-ids'
import { Failure, Hinges, Waiting } from './sheet-parts'
import { sheetStore, useSheetStore } from './store'
import { useRoom } from './use-room'

/** Takes focus at the opening. */
export function SheetTitle() {
  const { t } = useTranslation()
  return (
    <span tabIndex={-1} data-autofocus="" data-cheat-title="">
      {t('cheat.title')}
    </span>
  )
}

export function SheetHead({ title, tools }: { title: ReactNode; tools?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="chs-head">
      {title}
      {tools}
      <CloseButton
        size={44}
        iconSize={22}
        aria-label={t('cheat.close')}
        onClick={closeCheatSheet}
      />
    </div>
  )
}

/** One leaf at a time, by their names: over the page and at its side. */
export function SheetBody({ title }: { title: ReactNode }) {
  const { t } = useTranslation()
  const { leaf } = useSheetStore()
  const { Leaves } = useLeaves()
  const room = useRoom()
  return (
    <>
      <SheetHead
        title={title}
        tools={
          room && (
            <ActionIcon
              variant="transparent"
              size={44}
              className="chs-whole-key"
              aria-label={t('cheat.whole')}
              title={t('cheat.whole')}
              onClick={openWhole}
            >
              <Maximize size={20} aria-hidden="true" />
            </ActionIcon>
          )
        }
      />
      <Tabs
        id={tabsId}
        value={leaf}
        onChange={(value) => isLeaf(value) && sheetStore.show(value)}
        unstyled
        className="chs-frame"
      >
        <Tabs.List className="chs-tabs" aria-label={t('cheat.leaves')}>
          {leafKeys.map((key) => (
            <Tabs.Tab
              key={key}
              value={key}
              className="chs-tab"
              aria-controls={Leaves ? panelId(key) : undefined}
            >
              {t(`cheat.leaf.${key}`)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <SheetLeaves />
      </Tabs>
    </>
  )
}

/** The leaves once their part is here; until then the frame stands with blank lines, or says why. */
export function SheetLeaves() {
  const { t } = useTranslation()
  const { Leaves, failed, reloads, retry } = useLeaves()
  return (
    <div className="chs-in">
      {Leaves ? (
        <Leaves />
      ) : (
        <div className="chs-leaf">
          <div className="chs-scroll">
            {failed ? (
              <Failure
                text={t('cheat.loadError')}
                action={t(reloads ? 'error.reload' : 'common.retry')}
                onAction={reloads ? () => window.location.reload() : retry}
              />
            ) : (
              <Waiting />
            )}
          </div>
          <Hinges />
        </div>
      )}
    </div>
  )
}
