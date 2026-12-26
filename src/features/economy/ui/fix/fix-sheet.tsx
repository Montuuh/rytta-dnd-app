import { useMemo, useState } from 'react'
import { Alert, Button, Radio } from '@mantine/core'
import { ArrowRight, Check, GitMerge, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Analysis } from '../../domain/engine'
import type { Finding } from '../../domain/findings'
import { changesOf, previewFix, type FixOption } from '../../domain/fixes'
import type { Snapshot } from '../../domain/snapshot'
import { Drawer } from '@/shared/ui/overlays'
import { useEscapeFirst } from '@/shared/ui/use-escape-first'
import { usePhone } from '@/shared/ui/use-viewport'
import { useEconomyFix } from './use-economy-fix'
import { useFixText } from './use-fix-text'
import '@/shared/ui/rows.css'
import '../sheet.css'
import './fix.css'

type Props = {
  campaignId: string
  opened: boolean
  onClose: () => void
  /** Called after the batch is applied and the sheet has closed. */
  onApplied?: () => void
  finding: Finding
  options: FixOption[]
  snapshot: Snapshot
  analysis: Analysis
}

/**
 * RYT-209: the fix sheet. It names the finding, shows every value that changes (before, then
 * after), the findings that disappear and any the change would raise, and has one primary action.
 * A merge says first that it cannot be undone. Everything shown comes from re-running the engine
 * on the snapshot the actions would leave, so what it promises is what the Treasury will read next.
 */
export function FixSheet({
  campaignId,
  opened,
  onClose,
  onApplied,
  finding,
  options,
  snapshot,
  analysis,
}: Props) {
  const { t } = useTranslation()
  const phone = usePhone()
  const words = useFixText()
  const { apply, mergeItems, pending } = useEconomyFix(campaignId)
  const [picked, setPicked] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const option = options.find((o) => o.id === picked) ?? options[0]
  const detail = useMemo(
    () =>
      option
        ? {
            changes: changesOf(snapshot, option.actions),
            preview: previewFix(snapshot, analysis, option, finding),
          }
        : null,
    [option, snapshot, analysis, finding],
  )
  const close = () => {
    if (pending) return
    setConfirming(false)
    setFailure(null)
    setPicked(null)
    onClose()
  }
  useEscapeFirst(opened, close)

  const submit = async () => {
    if (!option) return
    setFailure(null)
    const outcome = option.merge
      ? await mergeItems(option.merge.source, option.merge.target)
      : await apply(option.actions, onApplied)
    if (outcome.ok) {
      setConfirming(false)
      setPicked(null)
      onClose()
      onApplied?.()
    } else {
      setConfirming(false)
      setFailure(outcome.code)
    }
  }

  const headline = words.text(finding).headline
  const raised = detail?.preview.appeared ?? []
  // The finding being fixed is the sheet's own title: only what else disappears is listed.
  const cleared = (detail?.preview.resolved ?? []).filter((entry) => entry.key !== finding.key)
  const count = option?.actions.length ?? 0

  return (
    <Drawer
      opened={opened}
      onClose={close}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 'md'}
      title={<span className="user-copy">{headline}</span>}
      returnFocus={false}
      closeOnEscape={!pending}
      closeOnClickOutside={!pending}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ content: 'fx-drawer', body: 'fx-drawer-body', title: 'fx-drawer-title' }}
    >
      <div className="fx-sheet">
        {!option || !detail ? (
          <Alert color="gray" role="status" icon={<Check size={18} aria-hidden="true" />}>
            {t('fix.sheet.gone')}
          </Alert>
        ) : (
          <>
            {options.length > 1 && (
              <Radio.Group
                value={option.id}
                onChange={(value) => {
                  setPicked(value)
                  setConfirming(false)
                  setFailure(null)
                }}
                label={t('fix.sheet.choose')}
                classNames={{ label: 'eco-legend' }}
              >
                <div className="rows">
                  {options.map((candidate) => (
                    <Radio.Card
                      key={candidate.id}
                      value={candidate.id}
                      className="fx-choice"
                      radius={0}
                      withBorder={false}
                    >
                      <Radio.Indicator />
                      <span className="fx-choice-text user-copy">
                        {words.optionLabel(candidate, changesOf(snapshot, candidate.actions))}
                      </span>
                    </Radio.Card>
                  ))}
                </div>
              </Radio.Group>
            )}

            {options.length === 1 && (
              <p className="fx-chosen user-copy">{words.optionLabel(option, detail.changes)}</p>
            )}

            {!option.merge && (
              <section aria-labelledby="fx-changes-title" className="fx-block">
                <h3 id="fx-changes-title" className="eco-h">
                  {t('fix.sheet.changes')}
                </h3>
                <ul className="rows">
                  {detail.changes.map((change, index) => (
                    <li key={`${change.kind}-${index}`} className="fx-change">
                      <span className="fx-what user-copy">
                        {change.subject}
                        {change.where ? ` · ${change.where}` : ''}
                      </span>
                      <span className="fx-field">{t(`fix.field.${change.field}`)}</span>
                      <span className="fx-delta">
                        <span className="fx-before">
                          {words.value(change.field, change.before)}
                        </span>
                        <ArrowRight size={16} aria-hidden="true" />
                        <span className="visually-hidden">{t('fix.sheet.to')}</span>
                        <strong className="fx-after">
                          {words.value(change.field, change.after)}
                        </strong>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {cleared.length > 0 && (
              <section aria-labelledby="fx-clears-title" className="fx-block">
                <h3 id="fx-clears-title" className="eco-h">
                  {t('fix.sheet.clears', { count: cleared.length })}
                </h3>
                <ul className="fx-findings">
                  {cleared.map((entry) => (
                    <li key={entry.key} className="fx-found fx-cleared">
                      <Check size={16} aria-hidden="true" />
                      <span className="user-copy">{words.text(entry).headline}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {raised.length > 0 && (
              <Alert
                color="yellow"
                role="status"
                icon={<TriangleAlert size={18} aria-hidden="true" />}
                title={t('fix.sheet.raises', { count: raised.length })}
                className="fx-raises"
              >
                <ul className="fx-findings">
                  {raised.map((entry) => (
                    <li key={entry.key} className="user-copy">
                      {words.text(entry).headline}
                    </li>
                  ))}
                </ul>
                <p className="fx-raises-help">{t('fix.sheet.raisesHelp')}</p>
              </Alert>
            )}

            {option.merge && confirming && (
              <Alert
                color="red"
                role="alert"
                icon={<TriangleAlert size={18} aria-hidden="true" />}
                title={t('fix.merge.confirmTitle')}
              >
                <span className="user-copy">
                  {t('fix.merge.confirmBody', {
                    source: option.merge.source.name,
                    target: option.merge.target.name,
                  })}
                </span>
              </Alert>
            )}
          </>
        )}

        {failure && (
          <Alert color="red" role="alert" icon={<TriangleAlert size={18} aria-hidden="true" />}>
            {t(`fix.error.${failure}` as 'fix.error.stale', {
              defaultValue: t('fix.error.unavailable'),
            })}
          </Alert>
        )}

        <div className="fx-actions">
          <Button
            variant="default"
            onClick={confirming ? () => setConfirming(false) : close}
            disabled={pending}
          >
            {confirming ? t('fix.merge.back') : t('common.close')}
          </Button>
          {option &&
            (option.merge && !confirming ? (
              <Button
                leftSection={<GitMerge size={16} aria-hidden="true" />}
                onClick={() => setConfirming(true)}
              >
                {t('fix.merge.button')}
              </Button>
            ) : option?.merge ? (
              <Button color="red" variant="light" loading={pending} onClick={() => void submit()}>
                {t('fix.merge.confirm', { target: option.merge.target.name })}
              </Button>
            ) : (
              <Button loading={pending} onClick={() => void submit()}>
                {count > 1 ? t('fix.sheet.applyMany', { count }) : t('fix.sheet.apply')}
              </Button>
            ))}
        </div>
      </div>
    </Drawer>
  )
}
