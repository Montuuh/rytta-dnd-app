import { useId, useState, type ReactNode } from 'react'
import { Button } from '@mantine/core'
import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { type Finding, type FindingClass } from '../domain/findings'
import { classIcons } from './class-icons'
import { FindingSlip } from './finding-slip'

type Accept = (finding: Finding, trigger: HTMLElement) => void

function Group({
  kind,
  findings,
  onAccept,
}: {
  kind: FindingClass
  findings: Finding[]
  onAccept: Accept
}) {
  const { t } = useTranslation()
  const Icon = classIcons[kind]
  const id = `tr-group-${kind}`
  return (
    <section aria-labelledby={id} className="tr-group" data-class={kind}>
      <h3 id={id} tabIndex={-1} className="eco-h">
        <Icon size={16} aria-hidden="true" />
        {t(`economy.class.${kind}`)}
        <span className="tr-h-count tabular">{findings.length}</span>
      </h3>
      <ul className="tr-slips">
        {findings.map((finding) => (
          <FindingSlip key={finding.key} finding={finding} onAccept={onAccept} />
        ))}
      </ul>
    </section>
  )
}

/**
 * The open findings that need a decision first: money machines and contradictions, one group per
 * class. Drift, tidying and what was accepted fold into one summary line below ("And 5 drifts, 1 to
 * tidy and 2 accepted") that opens them, so the page leads with what costs the table something.
 * `more` is the folded content; `counts` its numbers.
 */
export function FindingsList({
  byClass,
  onAccept,
  counts,
  more,
  quiet,
}: {
  byClass: Record<FindingClass, Finding[]>
  onAccept: Accept
  counts: { drift: number; housekeeping: number; accepted: number }
  more: ReactNode
  /** Nothing is open anywhere on the panel (purse findings included). */
  quiet: boolean
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const regionId = useId()
  const urgent = (['money', 'contradiction'] as const).filter((kind) => byClass[kind].length > 0)
  const parts: string[] = []
  if (counts.drift > 0) parts.push(t('economy.more.drift', { count: counts.drift }))
  if (counts.housekeeping > 0) parts.push(t('economy.more.tidy', { count: counts.housekeeping }))
  if (counts.accepted > 0) parts.push(t('economy.more.accepted', { count: counts.accepted }))
  const list = new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' }).format(
    parts,
  )
  return (
    <div className="tr-groups">
      {urgent.length === 0 && quiet && (
        <p className="tr-none user-copy" role="status">
          {t('economy.none')}
        </p>
      )}
      {urgent.map((kind) => (
        <Group key={kind} kind={kind} findings={byClass[kind]} onAccept={onAccept} />
      ))}
      {parts.length > 0 && (
        <div className="tr-more">
          <Button
            variant="subtle"
            className="eco-more tr-more-toggle"
            aria-expanded={open}
            aria-controls={regionId}
            rightSection={<ChevronDown size={16} aria-hidden="true" className="eco-chev" />}
            onClick={() => setOpen((value) => !value)}
          >
            {t('economy.more.line', { list })}
          </Button>
          <div id={regionId} hidden={!open} className="tr-more-body">
            {open && more}
          </div>
        </div>
      )}
    </div>
  )
}

export { Group as FindingGroup }
