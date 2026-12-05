import { useMemo, useRef, useState } from 'react'
import { Button } from '@mantine/core'
import { Wrench } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTreasuryAnalysis } from '../../api'
import { fixOptions } from '../../domain/fixes'
import type { Finding } from '../../domain/findings'
import { useFindingText } from '../use-finding-text'
import { FixSheet } from './fix-sheet'

type Props = {
  campaignId: string
  /** The finding to fix, from the Treasury slip or a mark; read again from the live snapshot. */
  finding: Finding
  /** `light` for the slips and beside a price: the filled accent is one action per screen, the sheet's Apply. */
  variant?: 'filled' | 'light'
  /** Names the thing for assistive technology: "Fix: {what}". Defaults to the finding's headline. */
  what?: string
  /** Called after a fix applied and the sheet closed: move focus somewhere that still exists. */
  onApplied?: () => void
}

/**
 * RYT-209: "Fix" for one finding. It offers only the fixes the engine confirms clear the finding
 * (none: nothing is drawn) and opens the fix sheet with their before and after. The Treasury slip
 * and a listing in the shops panel use this same button.
 */
export function FixAction({ campaignId, finding, variant = 'light', what, onApplied }: Props) {
  const { t } = useTranslation()
  const { query, analysis } = useTreasuryAnalysis(campaignId)
  const [opened, setOpened] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const applied = useRef(false)
  const finder = useFindingText()
  const snapshot = query.data
  const live = useMemo(
    () => analysis?.findings.find((entry) => entry.key === finding.key) ?? finding,
    [analysis, finding],
  )
  const options = useMemo(
    () => (snapshot && analysis ? fixOptions(snapshot, analysis, live) : []),
    [snapshot, analysis, live],
  )
  if (!snapshot || !analysis || (options.length === 0 && !opened)) return null
  return (
    <>
      <Button
        ref={trigger}
        variant={variant}
        leftSection={<Wrench size={16} aria-hidden="true" />}
        aria-label={t('fix.actionAria', { what: what ?? finder.text(live).headline })}
        onClick={() => setOpened(true)}
        className="fx-trigger"
      >
        {t('fix.action')}
      </Button>
      <FixSheet
        campaignId={campaignId}
        opened={opened}
        onClose={() => {
          setOpened(false)
          // The sheet does not return focus itself: the trigger is the way back unless a fix
          // removed it, in which case the caller's `onApplied` places focus.
          requestAnimationFrame(() => {
            if (!applied.current) trigger.current?.focus()
            applied.current = false
          })
        }}
        onApplied={() => {
          applied.current = true
          onApplied?.()
        }}
        finding={live}
        options={options}
        snapshot={snapshot}
        analysis={analysis}
      />
    </>
  )
}
