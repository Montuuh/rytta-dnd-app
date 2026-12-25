import { ActionIcon, Button } from '@mantine/core'
import { Check, ChevronRight, X } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import type { HeldEntry, WaitingRow } from '../../domain/dm-home'
import { accepted, decisionOf, type RowCopy, type SettleHandlers } from './waiting-copy'
import '@/shared/ui/rows.css'
import './dm-home.css'

/**
 * One row of "Te esperan" or a thin line under "Ahora". Settled in place, it shows the result at
 * once with "Deshacer" while the decision is held (R2); a failure stays on the row with a retry.
 */
export function WaitingRowView({
  row,
  copy,
  entry,
  handlers,
  thin = false,
}: {
  row: WaitingRow
  copy: RowCopy
  entry: HeldEntry | undefined
  handlers: SettleHandlers
  thin?: boolean
}) {
  const { t } = useTranslation()
  const Icon = copy.icon
  const rowSelector = `[data-row="${row.key}"]`
  if (copy.href)
    return (
      <li className="rows-line dm-wait" data-row={row.key}>
        <Link to={copy.href} className="rows-press">
          <span className="rows-face" aria-hidden="true">
            <Icon size={24} />
          </span>
          <span className="rows-words">
            <span className="rows-name user-copy">{copy.title}</span>
            {copy.meta && <span className="rows-note user-copy">{copy.meta}</span>}
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </li>
    )

  const settle = copy.settle!
  const decide = (yes: boolean) => {
    const decision = decisionOf(row, yes)
    if (!decision) return
    handlers.settle(row.key, decision)
    handlers.announce(settle.done(yes).title)
    focusWhenReady(`${rowSelector} [data-undo]`)
  }

  // Held: the result at once, with Deshacer for the five seconds. Once sent the row is not drawn.
  if (entry?.phase === 'held') {
    const done = settle.done(accepted(entry.decision))
    return (
      <li className="rows-line dm-wait" data-row={row.key} data-settled="">
        <span className="rows-face" aria-hidden="true">
          {accepted(entry.decision) ? <Check size={22} /> : <X size={22} />}
        </span>
        <span className="rows-words">
          <span className="rows-name user-copy">{done.title}</span>
          {done.meta && <span className="rows-note">{done.meta}</span>}
        </span>
        <Button
          variant="subtle"
          className="rows-act"
          data-undo=""
          onClick={() => {
            handlers.undo(row.key)
            // The request itself takes focus, not its Aceptar: one more Enter must not act.
            focusWhenReady(rowSelector)
          }}
        >
          {t('centre.waiting.undo')}
        </Button>
      </li>
    )
  }

  const failure = entry?.phase === 'failed' ? entry.reason : null
  return (
    <li className="rows-line dm-wait" data-row={row.key} tabIndex={-1}>
      <span className="rows-face" aria-hidden="true">
        <Icon size={24} />
      </span>
      <span className="rows-words">
        <span className="rows-name user-copy">{copy.title}</span>
        {failure ? (
          <span className="rows-note" role="alert">
            {t('centre.waiting.failed')}
          </span>
        ) : (
          copy.meta && <span className="rows-note user-copy">{copy.meta}</span>
        )}
      </span>
      {failure ? (
        <Button
          variant="outline"
          className="rows-act"
          data-accept=""
          onClick={() => handlers.retry(row.key)}
        >
          {t('common.retry')}
        </Button>
      ) : (
        <span className="rows-act">
          <Button
            // A thin line under Ahora stays quiet: text buttons, the card keeps the weight.
            variant={thin ? 'subtle' : 'outline'}
            data-accept=""
            onClick={() => decide(true)}
          >
            {settle.accept}
          </Button>
          <ActionIcon
            variant="subtle"
            size={44}
            aria-label={settle.refuse}
            onClick={() => decide(false)}
          >
            <X size={18} aria-hidden="true" />
          </ActionIcon>
        </span>
      )}
    </li>
  )
}
