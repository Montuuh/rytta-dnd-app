import { Button, UnstyledButton } from '@mantine/core'
import { Ban, Check, CircleDot, HandCoins, Pencil, RotateCcw, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { usePromiseTools } from '@/shared/ui/promise-context'
import { isOwed, type RewardPromise } from '../../domain/gold'
import { formatGold } from '../format'
import '@/shared/ui/rows.css'
import '../sheet.css'
import './promises.css'

/**
 * Promised rewards as a ruled list: the amount first (it is what the table remembers), what else
 * was promised, who promised it, and the action that fits the state. A completed quest with gold
 * still owed leads with "Pay now" and says why; settled promises keep their words and offer the
 * way back (reopen) where the server allows it.
 */
export function PromiseRows({
  promises,
  busy,
  onEdit,
  onStatus,
  onPay,
  showQuest,
}: {
  promises: readonly RewardPromise[]
  busy: boolean
  onEdit: (promise: RewardPromise) => void
  onStatus: (promise: RewardPromise, status: 'open' | 'paid' | 'void') => void
  /** Absent when the reader cannot pay (read-only lists). */
  onPay?: (promise: RewardPromise) => void
  /** Names the quest on each row (the session close lists every quest's promises). */
  showQuest?: boolean
}) {
  const { t, i18n } = useTranslation()
  const tools = usePromiseTools()
  const gp = (value: number) => t('economy.gp', { value: formatGold(value, i18n.language) })
  return (
    <ul className="rows">
      {promises.map((promise) => {
        const owed = isOwed(promise)
        const open = promise.status === 'open'
        const hasGold = promise.gold !== null && promise.gold > 0
        const StatusIcon = open ? CircleDot : promise.status === 'paid' ? Check : Ban
        const what = promise.items_note?.trim()
        const label = hasGold ? gp(promise.gold!) : (what ?? '')
        const body = (
          <>
            <span className="pm-line">
              {hasGold && <span className="pm-amount tabular">{gp(promise.gold!)}</span>}
              {!open && (
                <span className="pm-status">
                  <StatusIcon size={14} aria-hidden="true" />
                  {t(`promises.status.${promise.status}` as 'promises.status.open')}
                </span>
              )}
            </span>
            {what && <span className="pm-what user-copy">{what}</span>}
            <span className="pm-meta user-copy">
              {[
                promise.promised_by ? t('promises.by', { name: promise.promised_by }) : null,
                showQuest
                  ? promise.quest_title
                    ? t('promises.onQuest', { title: promise.quest_title })
                    : t('promises.free')
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </>
        )
        return (
          <li
            key={promise.id}
            className="pm-row"
            data-status={promise.status}
            data-owed={owed || undefined}
          >
            {open ? (
              <UnstyledButton
                className="pm-main pm-edit"
                aria-label={t('promises.editAria', { what: label })}
                disabled={busy}
                onClick={() => onEdit(promise)}
              >
                {body}
                <Pencil size={16} aria-hidden="true" className="pm-pencil" />
              </UnstyledButton>
            ) : (
              <div className="pm-main">{body}</div>
            )}
            {owed && (
              <p className="pm-due" role="note">
                <TriangleAlert size={14} aria-hidden="true" />
                {t('promises.due')}
              </p>
            )}
            <div className="pm-actions">
              {open &&
                (hasGold && onPay && tools ? (
                  <Button
                    variant={owed ? 'light' : 'default'}
                    leftSection={<HandCoins size={18} aria-hidden="true" />}
                    aria-label={t('promises.payNowAria', { what: label })}
                    disabled={busy}
                    onClick={() => onPay(promise)}
                  >
                    {t('promises.payNow')}
                  </Button>
                ) : !hasGold ? (
                  <Button
                    variant={owed ? 'light' : 'default'}
                    leftSection={<Check size={18} aria-hidden="true" />}
                    aria-label={t('promises.deliveredAria', { what: label })}
                    disabled={busy}
                    onClick={() => onStatus(promise, 'paid')}
                  >
                    {t('promises.delivered')}
                  </Button>
                ) : null)}
              {!open && (promise.status === 'void' || !promise.paid_group) && (
                <Button
                  variant="subtle"
                  leftSection={<RotateCcw size={18} aria-hidden="true" />}
                  aria-label={t('promises.reopenAria', { what: label })}
                  disabled={busy}
                  onClick={() => onStatus(promise, 'open')}
                >
                  {t('promises.reopen')}
                </Button>
              )}
              {promise.status === 'paid' && promise.paid_group && (
                <p className="eco-quiet">{t('promises.paidIn')}</p>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
