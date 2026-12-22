import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from '@mantine/core'
import { HandCoins } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { dmPlaceHref } from '@/features/campaigns'
import { RewardSheet } from '@/features/economy'
import { formatGp } from '@/shared/lib/money'
import { usePromiseTools } from '@/shared/ui/promise-context'
import { RewardContext, type RewardSource } from '@/shared/ui/reward-context'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'
import { GoldHost } from './gold-host'
import { openerOf } from '@/shared/ui/opener'

/**
 * RYT-210: the DM's reward sheet, available on every campaign page. The loot drawer and the end of
 * combat ask for it through `RewardContext` and the campaign search through `?do=reward`, so none of
 * those places imports the economy. `campaignId` is null unless the reader is the campaign DM.
 */
export function RewardHost({
  campaignId,
  children,
}: {
  campaignId: string | null
  children: ReactNode
}) {
  // RYT-211: the gold tools wrap the reward sheet, which hands its suggestion to Give gold.
  return (
    <GoldHost campaignId={campaignId}>
      <RewardLayer campaignId={campaignId}>{children}</RewardLayer>
    </GoldHost>
  )
}

function RewardLayer({ campaignId, children }: { campaignId: string | null; children: ReactNode }) {
  const { t, i18n } = useTranslation()
  const gold = usePromiseTools()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [source, setSource] = useState<RewardSource | null>(null)
  const asked = campaignId !== null && params.get('do') === 'reward'
  // Set while rendering (not in an effect): the sheet opens on the same paint as the link.
  if (asked && source === null) setSource('switcher')
  if (campaignId === null && source !== null) setSource(null)
  useEffect(() => {
    if (!asked) return
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('do')
        return next
      },
      { replace: true },
    )
  }, [asked, setParams])
  // The sheet unmounts on close, so Mantine cannot return focus: the host does, to the control that
  // opened it, or to the page when that control is gone (the campaign search closes behind it).
  const opener = useRef<HTMLElement | null>(null)
  const tools = useMemo(
    () =>
      campaignId
        ? {
            open: (next: RewardSource) => {
              opener.current = openerOf()
              setSource(next)
            },
          }
        : null,
    [campaignId],
  )
  const close = () => {
    const back = opener.current
    opener.current = null
    setSource(null)
    focusWhenReady(() => (back?.isConnected ? back : document.getElementById('main-content')), {
      preventScroll: true,
    })
  }
  return (
    <RewardContext.Provider value={tools}>
      {children}
      {campaignId && source && (
        <PartBoundary look="sheet" name={t('reward.title')} onClose={close}>
          <Suspense fallback={null}>
            <RewardSheet
              campaignId={campaignId}
              opened
              source={source}
              onClose={close}
              giveSlot={
                gold
                  ? (suggestion) => (
                      <Button
                        leftSection={<HandCoins size={18} aria-hidden="true" />}
                        onClick={() => {
                          // Give gold returns focus to what opened the reward sheet, not to this
                          // button, which leaves with the sheet.
                          const back = opener.current
                          suggestion.close()
                          void afterOverlayEntriesSettle().then(() => {
                            if (back?.isConnected) back.focus({ preventScroll: true })
                            gold.give({
                              amount: suggestion.amount,
                              characterIds: suggestion.recipients,
                              reason: t(
                                `reward.moment.${suggestion.moment}` as 'reward.moment.low',
                              ),
                            })
                          })
                        }}
                      >
                        {t('gold.reward.give', {
                          value: t('economy.gp', {
                            value: formatGp(suggestion.amount, i18n.language),
                          }),
                        })}
                      </Button>
                    )
                  : undefined
              }
              onOpenLoot={() =>
                void afterOverlayEntriesSettle().then(() =>
                  navigate(dmPlaceHref(campaignId, 'items', 'loot')),
                )
              }
            />
          </Suspense>
        </PartBoundary>
      )}
    </RewardContext.Provider>
  )
}
