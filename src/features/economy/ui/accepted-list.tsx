import { useRef, useState } from 'react'
import { Alert, Button } from '@mantine/core'
import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import type { useRevoke } from '../api'
import { classOf, type Finding, type RuleId } from '../domain/findings'
import type { Acknowledgement } from '../domain/snapshot'
import { inDialog } from './in-dialog'
import { useFindingText } from './use-finding-text'

/**
 * "Accepted": what the DM marked as intended, each with its note and a way back. A finding no
 * rule raises any more still has its row, so the acceptance can be revoked.
 */
export function AcceptedList({
  revoke,
  accepted,
  orphans,
  onRevoked,
}: {
  /** The panel's: this list goes with its fold, and the answer must still be heard. */
  revoke: ReturnType<typeof useRevoke>
  accepted: Finding[]
  orphans: Acknowledgement[]
  /** The finding that comes back is null where no rule raises it any more. */
  onRevoked: (revoked: { id: string; findingKey: string | null; button: HTMLElement }) => void
}) {
  const { t } = useTranslation()
  const { text } = useFindingText()
  const attempts = useRef(new Map<string, string>())
  const [failed, setFailed] = useState(false)
  const total = accepted.length + orphans.length
  if (total === 0) return null
  const run = (id: string, findingKey: string | null, button: HTMLElement) => {
    const requestId = attempts.current.get(id) ?? crypto.randomUUID()
    attempts.current.set(id, requestId)
    setFailed(false)
    revoke.mutate(
      { id, requestId },
      {
        onSuccess: () => {
          attempts.current.delete(id)
          onRevoked({ id, findingKey, button })
        },
        onError: () => {
          setFailed(true)
          // Disabled while it waited, it lost the keyboard; whoever has moved on keeps it.
          if (!inDialog()) focusWhenReady(() => button, { from: button })
        },
      },
    )
  }
  const kindOf = (rule: string) => {
    const kind = classOf[rule as RuleId]
    return kind ? t(`economy.class.${kind}`) : rule
  }
  return (
    <section aria-labelledby="tr-accepted" className="tr-group tr-accepted">
      <h3 id="tr-accepted" className="eco-h">
        {t('economy.accepted.title', { count: total })}
      </h3>
      {failed && (
        <Alert color="red" role="alert" icon={<TriangleAlert size={18} aria-hidden="true" />}>
          {t('economy.accepted.error')}
        </Alert>
      )}
      <ul className="rows">
        {accepted.map((finding) => {
          const headline = text(finding).headline
          return (
            <li key={finding.key} className="rows-line">
              <div className="rows-words tr-accepted-text">
                <p className="user-copy">{headline}</p>
                {finding.note && <p className="tr-accepted-note user-copy">{finding.note}</p>}
              </div>
              <Button
                variant="subtle"
                loading={revoke.isPending && revoke.variables?.id === finding.acknowledgementId}
                aria-label={t('economy.accepted.revokeAria', { what: headline })}
                onClick={({ currentTarget }) =>
                  finding.acknowledgementId &&
                  run(finding.acknowledgementId, finding.key, currentTarget)
                }
              >
                {t('economy.accepted.revoke')}
              </Button>
            </li>
          )
        })}
        {orphans.map((ack) => {
          const what = t('economy.accepted.orphan', { kind: kindOf(ack.rule) })
          return (
            <li key={ack.id} className="rows-line">
              <div className="rows-words tr-accepted-text">
                <p>{what}</p>
                {ack.note && <p className="tr-accepted-note user-copy">{ack.note}</p>}
              </div>
              <Button
                variant="subtle"
                loading={revoke.isPending && revoke.variables?.id === ack.id}
                aria-label={t('economy.accepted.revokeAria', { what })}
                onClick={({ currentTarget }) => run(ack.id, null, currentTarget)}
              >
                {t('economy.accepted.revoke')}
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
