import { Button, Text } from '@mantine/core'
import { ArrowRight, Check, ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useCampaignStartChange } from '../api'
import { useCampaign } from '../campaign-context'
import { CampaignStartError } from '../domain/campaign-start'
import { tablePrepProgress, type TablePrepKey, type TablePrepLine } from '../domain/table-prep'
import './table-prep.css'

/**
 * RYT-246 (C7 A, C8 A): "Prepara tu mesa" on the DM command centre while the campaign is new. Each
 * line ticks itself from real state and links to where it is done; the first line not done is the
 * card's one filled action (unless `quiet`: a live encounter holds the screen's filled action).
 * Done lines stay, struck quietly, with "Hecho" in their accessible name. "Ocultar" hides it for every DM.
 */
export function TablePrepCard({
  lines,
  hrefOf,
  pendingInvitations,
  quiet = false,
  onHidden,
}: {
  lines: readonly TablePrepLine[]
  hrefOf: (key: TablePrepKey) => string
  /** Invitations waiting for an answer: what the invite line says when no Player is in yet. */
  pendingInvitations: number
  quiet?: boolean
  /** The card leaves after "Ocultar": the page moves focus to what is now first. */
  onHidden?: () => void
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const hide = useCampaignStartChange(campaign.id)
  const progress = tablePrepProgress(lines)
  const value = (line: TablePrepLine) => {
    if (line.state !== 'done') return null
    if (line.key === 'modules' && line.preset) return t(`start.preset.${line.preset}`)
    if (line.key === 'storeroom') return t('start.items', { count: line.count ?? 0 })
    if (line.key === 'invite')
      return line.count
        ? t('start.prep.players', { count: line.count })
        : pendingInvitations
          ? t('dm.invitesToAccept', { count: pendingInvitations })
          : null
    return null
  }
  const reason = hide.error instanceof CampaignStartError ? hide.error.reason : 'unavailable'
  return (
    <section aria-labelledby="dm-home-prep" className="table-prep">
      <div className="table-prep-head">
        <h2 id="dm-home-prep" className="dm-home-title table-prep-title">
          {t('start.prep.title')}
        </h2>
        <span className="table-prep-count tabular">
          {t('start.prep.progress', { done: progress.done, total: progress.total })}
        </span>
        <Button
          variant="subtle"
          className="table-prep-hide"
          aria-disabled={hide.isPending || undefined}
          onClick={() => {
            if (hide.isPending) return
            // The card unmounts as the record updates, so the result is awaited, not called back.
            hide.mutateAsync('hide_prep').then(
              () => onHidden?.(),
              () => {},
            )
          }}
        >
          {t('start.prep.hide')}
        </Button>
      </div>
      {hide.isError && (
        <Text size="sm" c="red" role="alert" className="table-prep-error">
          {t(`start.error.${reason}`)}
        </Text>
      )}
      <ol className="table-prep-list">
        {lines.map((line) => {
          const shown = value(line)
          const filled = line.state === 'next' && !quiet
          const name = t(`start.prep.${line.key}`)
          // The state in words as well as in the mark and the strike-through.
          const label = [name, shown, line.state === 'done' ? t('start.prep.done') : null]
            .filter(Boolean)
            .join(', ')
          return (
            <li key={line.key} data-state={line.state}>
              <Link
                to={hrefOf(line.key)}
                className="table-prep-line"
                data-state={line.state}
                data-filled={filled || undefined}
                aria-label={label}
              >
                <span className="table-prep-mark" aria-hidden="true">
                  {line.state === 'done' ? (
                    <Check size={13} strokeWidth={3} />
                  ) : line.state === 'next' ? (
                    <ArrowRight size={15} />
                  ) : null}
                </span>
                <span className="table-prep-text">
                  <span className="table-prep-name">{name}</span>
                  {shown && <span className="table-prep-value">{shown}</span>}
                </span>
                <ChevronRight size={18} aria-hidden="true" className="table-prep-chevron" />
              </Link>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
