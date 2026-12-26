import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import {
  ChargeGoldSheet,
  GiveGoldSheet,
  JournalSheet,
  PromiseThis,
  QuestPromises,
  SessionPromises,
  type GivePrefill,
} from '@/features/economy'
import {
  PromiseContext,
  type PromiseThisProps,
  type PromiseTools,
  type QuestPromisesProps,
  type SessionPromisesProps,
} from '@/shared/ui/promise-context'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'
import { openerOf } from '@/shared/ui/opener'

// The slots are lazy: each wrapper brings its own Suspense and failure line, so a screen renders them
// like any component.
const Quest = (props: QuestPromisesProps) => (
  <PartBoundary look="line">
    <Suspense fallback={null}>
      <QuestPromises {...props} />
    </Suspense>
  </PartBoundary>
)
const Session = (props: SessionPromisesProps) => (
  <PartBoundary look="line">
    <Suspense fallback={null}>
      <SessionPromises {...props} />
    </Suspense>
  </PartBoundary>
)
const This = (props: PromiseThisProps) => (
  <PartBoundary look="line">
    <Suspense fallback={null}>
      <PromiseThis {...props} />
    </Suspense>
  </PartBoundary>
)

type Open = { kind: 'give'; prefill: GivePrefill | null } | { kind: 'charge' } | { kind: 'journal' }

/**
 * RYT-211: the DM's gold tools, available on every campaign page: Give gold, Charge gold and the
 * gold journal. Pages ask for them through `PromiseContext` (quests, the session close, the reward
 * sheet) or the address (`?do=give`, `?do=charge`, `?do=journal`, the same way `?do=reward` works),
 * so none of those places imports the economy. `campaignId` is null unless the reader is the DM.
 */
export function GoldHost({
  campaignId,
  children,
}: {
  campaignId: string | null
  children: ReactNode
}) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState<Open | null>(null)
  const asked = campaignId === null ? null : params.get('do')
  const fromAddress: Open | null =
    asked === 'give'
      ? { kind: 'give', prefill: null }
      : asked === 'charge'
        ? { kind: 'charge' }
        : asked === 'journal'
          ? { kind: 'journal' }
          : null
  // Set while rendering (not in an effect): the sheet opens on the same paint as the link.
  if (fromAddress && open === null) setOpen(fromAddress)
  if (campaignId === null && open !== null) setOpen(null)
  useEffect(() => {
    if (!fromAddress) return
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('do')
        return next
      },
      { replace: true },
    )
  }, [fromAddress?.kind, setParams]) // eslint-disable-line react-hooks/exhaustive-deps

  // The control that opened the first sheet: a sheet that unmounts cannot return focus itself, so
  // the host gives it back once the sheet is gone (also after a confirm, so the Undo notice is near).
  const opener = useRef<HTMLElement | null>(null)
  const current = useRef<Open | null>(null)
  useEffect(() => {
    current.current = open
  })
  const show = useCallback((next: Open) => {
    if (current.current === null) {
      opener.current = openerOf()
    }
    setOpen(next)
  }, [])
  const give = useCallback(
    (prefill?: GivePrefill) => show({ kind: 'give', prefill: prefill ?? null }),
    [show],
  )
  const tools = useMemo<PromiseTools | null>(
    () =>
      campaignId
        ? {
            campaignId,
            giveOpen: open?.kind === 'give',
            give,
            charge: () => show({ kind: 'charge' }),
            journal: () => show({ kind: 'journal' }),
            QuestPromises: Quest,
            SessionPromises: Session,
            PromiseThis: This,
          }
        : null,
    [campaignId, open?.kind, give, show],
  )
  const close = () => {
    const back = opener.current
    // A control that left the page (a paid promise's row) hands focus to its list's own rule.
    // A sheet opened by address (the campaign search's ?do=give) had no opener: the page takes it.
    focusWhenReady(
      () => (back ? (back.isConnected ? back : null) : document.getElementById('main-content')),
      { preventScroll: true },
    )
    opener.current = null
    setOpen(null)
  }
  return (
    <PromiseContext.Provider value={tools}>
      {children}
      {campaignId && open && (
        <PartBoundary look="sheet" name={t(`gold.${open.kind}.title`)} onClose={close}>
          <Suspense fallback={null}>
            {open.kind === 'give' && (
              <GiveGoldSheet
                campaignId={campaignId}
                opened
                prefill={open.prefill}
                onClose={close}
              />
            )}
            {open.kind === 'charge' && (
              <ChargeGoldSheet campaignId={campaignId} opened onClose={close} />
            )}
            {open.kind === 'journal' && (
              <JournalSheet
                campaignId={campaignId}
                opened
                onClose={close}
                onGive={() => void afterOverlayEntriesSettle().then(() => give())}
                onCharge={() =>
                  void afterOverlayEntriesSettle().then(() => show({ kind: 'charge' }))
                }
              />
            )}
          </Suspense>
        </PartBoundary>
      )}
    </PromiseContext.Provider>
  )
}
