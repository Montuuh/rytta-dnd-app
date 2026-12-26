import { useEffect } from 'react'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { config } from '@/shared/lib/config'
import { useTreasuryAnalysis } from '../api'
import { fixOptions } from '../domain/fixes'
import type { Finding } from '../domain/findings'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { classIcons } from './class-icons'
import { FixAction } from './fix/fix-action'
import { PromiseFindingAction } from './promises/promise-finding-action'
import { useFindingText } from './use-finding-text'

/** The slip that last held focus or a press; a press elsewhere in the panel forgets it, and a
 * sheet (outside the panel) keeps it, so the slip that opened the sheet can take focus back. */
let lastSlip: string | null = null
let watching = false
function watchSlipFocus() {
  if (watching) return
  watching = true
  const track = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null
    if (!target?.closest('.tr-panel')) return
    lastSlip = target.closest<HTMLElement>('.tr-slip')?.dataset.key ?? null
  }
  document.addEventListener('focusin', track, true)
  document.addEventListener('pointerdown', track, true)
}

/**
 * A ledger slip (hand-built: neither Mantine nor the kit has one): a perforated left edge, the
 * kind in words with its icon, a one-sentence headline naming the subjects, the evidence with the
 * real numbers, and the actions: "Fix" when the engine confirms a fix (otherwise the fix as a
 * sentence) and, quiet, "It is intended". Severity is told by the kind line and the edge, never
 * by colour alone.
 */
export function FindingSlip({
  finding,
  onAccept,
}: {
  finding: Finding
  onAccept: (finding: Finding, trigger: HTMLElement) => void
}) {
  const { t } = useTranslation()
  const { text } = useFindingText()
  const campaign = useCampaign()
  const { query, analysis } = useTreasuryAnalysis(campaign.id, config.VITE_DATA_MODE === 'supabase')
  // The main action is the fix when the engine confirms one clears this finding; the sentence
  // naming it then lives in the fix sheet, and the slip keeps only what it needs to decide.
  const fixable = !!query.data && !!analysis && fixOptions(query.data, analysis, finding).length > 0
  const words = text(finding)
  const Icon = classIcons[finding.class]
  // The slip leaves once the snapshot refetches (a fix, a paid promise): focus follows to what
  // survives, the next slip's action first, then its group, then the panel title.
  const survivor = () =>
    document.querySelector<HTMLElement>('.tr-groups .tr-slip-actions button') ??
    document.getElementById(`tr-group-${finding.class}`) ??
    document.querySelector<HTMLElement>('.tr-groups .eco-h') ??
    document.getElementById('dm-treasury-title')
  // Whatever took the slip away (a fix, a paid promise), a keyboard that was on it, or on the sheet
  // it opened, is brought back to the panel and kept in view. A fold closed by a tap is not.
  useEffect(() => {
    watchSlipFocus()
    return () => {
      const active = document.activeElement
      if (lastSlip === finding.key && (!active || active === document.body)) {
        focusWhenReady(survivor)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on unmount
  }, [])
  return (
    <li
      className="tr-slip"
      data-key={finding.key}
      data-class={finding.class}
      data-severity={finding.severity}
      data-rule={finding.rule}
    >
      <article aria-label={words.headline} className="tr-slip-body">
        <p className="tr-slip-kind">
          <Icon size={16} aria-hidden="true" />
          {words.kind}
        </p>
        <p className="tr-slip-headline user-copy">{words.headline}</p>
        <p className="tr-slip-evidence user-copy tabular">{words.evidence}</p>
        {!fixable && (
          <p className="tr-slip-fix user-copy">
            <strong>{t('economy.slip.fix')}.</strong> {words.fix}
            {words.alt && (
              <>
                {' '}
                <span className="tr-slip-alt">{words.alt}</span>
              </>
            )}
          </p>
        )}
        {finding.changed && (
          <p className="tr-slip-changed" role="note">
            {t('economy.slip.changed')}
          </p>
        )}
        <div className="tr-slip-actions">
          {fixable && (
            <FixAction
              campaignId={campaign.id}
              finding={finding}
              variant="light"
              onApplied={() => focusWhenReady(survivor)}
            />
          )}
          <PromiseFindingAction
            campaignId={campaign.id}
            finding={finding}
            headline={words.headline}
          />
          <Button
            variant="subtle"
            aria-label={t(
              finding.changed ? 'economy.slip.intendedAgainAria' : 'economy.slip.intendedAria',
              { headline: words.headline },
            )}
            onClick={(event) => onAccept(finding, event.currentTarget)}
          >
            {t(finding.changed ? 'economy.slip.intendedAgain' : 'economy.slip.intended')}
          </Button>
        </div>
      </article>
    </li>
  )
}
