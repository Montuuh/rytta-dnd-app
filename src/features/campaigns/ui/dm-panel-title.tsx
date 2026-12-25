import type { ReactNode, Ref } from 'react'
import { useTranslation } from 'react-i18next'
import type { DmPanel } from '../domain/dm-panels'
import { dmPanelIcons, dmPanelLabels } from './dm-panel-meta'

/** RYT-272: how every panel of the command centre says its name: its silhouette and the title. In a
 * phone the bar over the panel shows the same two, so this one is only heard. */
export function DmPanelTitle({
  panel,
  id,
  order: Heading = 'h2',
  ref,
  children,
}: {
  panel: DmPanel
  id: string
  /** The panel as a page of its own. */
  order?: 'h1' | 'h2'
  ref?: Ref<HTMLHeadingElement>
  /** What goes beside the name: the panel's menu. */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const Icon = dmPanelIcons[panel]
  return (
    <div className="dm-panel-title">
      <Icon size={24} aria-hidden="true" />
      <Heading id={id} ref={ref} tabIndex={-1}>
        {t(dmPanelLabels[panel])}
      </Heading>
      {children}
    </div>
  )
}
