import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Button } from '@mantine/core'
import { Check, Copy, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { dmPlaceHref, partyLevelHref } from '@/features/campaigns'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shared/ui/kit/empty'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Drawer } from '@/shared/ui/overlays'
import { rewardHint, type RewardSource } from '@/shared/ui/reward-context'
import { useEscapeFirst } from '@/shared/ui/use-escape-first'
import { usePhone } from '@/shared/ui/use-viewport'
import { coinKey, type RewardMagic, type RewardReady } from '../../domain/reward'
import { amount as gold } from './format'
import { ImpactRows } from './impact-rows'
import { MomentChoice } from './moment-choice'
import { Recipients } from './recipients'
import { RewardBasis, RewardResult, type Rolled } from './reward-result'
import { useRewardPlan } from './use-reward-plan'
import { openerOf } from '@/shared/ui/opener'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { GiftGlyph } from '@/shared/ui/glyphs/drawings/gift'
import '@/shared/ui/choice-key.css'
import '@/shared/ui/rows.css'
import '../sheet.css'
import './reward.css'

function MagicLine({ magic, plan }: { magic: RewardMagic; plan: RewardReady }) {
  const { t, i18n } = useTranslation()
  if (magic.kind === 'none') return <p className="rw-magic">{t('reward.magic.none')}</p>
  const rarity = t(`inventory.rarity.${magic.rarity}`).toLocaleLowerCase(i18n.language)
  return (
    <p className="rw-magic">
      {magic.kind === 'item'
        ? t('reward.magic.item', {
            count: magic.left,
            rarity,
            from: plan.tierRange[0],
            to: plan.tierRange[1],
          })
        : t('reward.magic.consumable', { rarity })}
    </p>
  )
}

/** Above the curve: no coin, and three ways to reward that cost the party nothing it holds. */
function OverTheCurve({ level, ideas }: { level: number; ideas: RewardReady['ideas'] }) {
  const { t } = useTranslation()
  return (
    <section className="rw-over" aria-labelledby="rw-over-title">
      <h3 id="rw-over-title" className="rw-over-title">
        {t('reward.over.title')}
      </h3>
      <p>{t('reward.over.body', { level })}</p>
      <ul className="rw-ideas">
        {ideas.map((idea) => (
          <li key={idea}>{t(`reward.idea.${idea}`)}</li>
        ))}
      </ul>
    </section>
  )
}

/** What the sheet suggests, for the action that hands it out (RYT-211 Give gold). */
export type RewardSuggestion = {
  amount: number
  recipients: string[]
  /** The moment the DM chose: the suffix of `reward.moment.*`. */
  moment: string
  /** Closes the sheet; the action calls it before opening another overlay. */
  close: () => void
}

/**
 * RYT-210: the reward sheet (`?do=reward`, the loot drawer, the end of combat). A bottom sheet on
 * phones and a side drawer from 48em. It reads the DM's economy snapshot, writes nothing, and ends
 * in the existing actions: add items through the loot drawer, and copy the amount. `giveSlot` is
 * where RYT-211's "Give gold" joins the closing actions.
 */
export function RewardSheet({
  campaignId,
  opened,
  source,
  onClose,
  onOpenLoot,
  giveSlot,
}: {
  campaignId: string
  opened: boolean
  source: RewardSource | null
  onClose: () => void
  /** Opens the loot drawer; from the loot drawer itself the sheet only closes. */
  onOpenLoot: () => void
  /** RYT-211: Give gold; a function receives what the sheet suggests (amount and who is ticked). */
  giveSlot?: ReactNode | ((suggestion: RewardSuggestion) => ReactNode)
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const { query, plan, moment, setMoment, active, selected, toggle } = useRewardPlan(
    campaignId,
    opened,
    source === 'combat' ? rewardHint() : null,
  )
  const [rolled, setRolled] = useState<Rolled | null>(null)
  const [copy, setCopy] = useState<'ok' | 'failed' | null>(null)
  useEscapeFirst(opened, onClose)
  // The host unmounts the sheet when it closes, so focus goes back to the control that opened it
  // (the entry in the loot drawer or the ended fight), unless the sheet leaves for the loot drawer.
  const leavingForLoot = useRef(false)
  useEffect(() => {
    const opener = openerOf()
    return () => {
      if (opener?.isConnected && !leavingForLoot.current) focusWhenReady(() => opener)
    }
  }, [])

  const ready = plan?.status === 'ready' ? plan : null
  const coin = ready?.coin ?? null
  const live = coin && rolled && rolled.key === coinKey(coin) ? rolled : null
  const amount = coin ? (live ? live.gold : coin.mid) : 0
  const purses = useMemo(
    () => new Map((plan && 'purses' in plan ? plan.purses : []).map((p) => [p.id, p.gp])),
    [plan],
  )
  const n = (value: number) => gold(value, i18n.language)
  const loot = source === 'loot'

  const copyAmount = async () => {
    try {
      await navigator.clipboard.writeText(String(amount))
      setCopy('ok')
    } catch {
      setCopy('failed')
    }
  }
  // What the slot renders, not the slot itself: a slot with nothing to give is no primary action.
  const give =
    typeof giveSlot === 'function'
      ? coin
        ? giveSlot({ amount, recipients: selected, moment, close: onClose })
        : null
      : (giveSlot ?? null)
  const items = (
    <Button
      variant={give ? 'default' : 'filled'}
      leftSection={<GiftGlyph size={20} aria-hidden="true" />}
      onClick={() => {
        leavingForLoot.current = !loot
        onClose()
        if (!loot) onOpenLoot()
      }}
    >
      {t(loot ? 'reward.actions.backToLoot' : 'reward.actions.items')}
    </Button>
  )

  let body: ReactNode
  if (query.isPending)
    body = (
      <div role="status" className="eco-loading">
        <span className="visually-hidden">{t('reward.state.loading')}</span>
        <Skeleton className="tw:h-24 tw:w-full" />
        <Skeleton className="tw:h-20 tw:w-full" />
        <Skeleton className="tw:h-40 tw:w-full" />
      </div>
    )
  else if (!plan)
    body = (
      <Alert color="red" role="alert" icon={<TriangleAlert size={18} aria-hidden="true" />}>
        <p>
          {t(
            query.error?.message === 'forbidden' ? 'reward.state.forbidden' : 'reward.state.error',
          )}
        </p>
        {query.error?.message !== 'forbidden' && (
          <Button variant="default" mt="sm" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </Button>
        )}
      </Alert>
    )
  else if (plan.status === 'no-characters')
    body = (
      <Empty className="eco-empty">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CoinsGlyph aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{t('reward.state.noCharactersTitle')}</EmptyTitle>
          <EmptyDescription>{t('reward.state.noCharactersBody')}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button component={Link} to={dmPlaceHref(campaignId, 'members')} onClick={onClose}>
            {t('reward.state.noCharactersAction')}
          </Button>
        </EmptyContent>
      </Empty>
    )
  else if (plan.status === 'no-level')
    body = (
      <Alert color="yellow" role="status" icon={<TriangleAlert size={18} aria-hidden="true" />}>
        <p>{t('reward.state.noLevel')}</p>
        <Button
          component={Link}
          to={partyLevelHref(campaignId)}
          onClick={onClose}
          variant="default"
          mt="sm"
        >
          {t('reward.state.noLevelAction')}
        </Button>
      </Alert>
    )
  else {
    const partial = plan.status === 'ready' ? plan.partial : (query.data?.partial ?? [])
    const what = new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' }).format(
      partial.map((part) => t(`economy.partialPart.${part}` as 'economy.partialPart.history')),
    )
    body = (
      <>
        {partial.length > 0 && (
          <Alert color="yellow" role="status" icon={<TriangleAlert size={18} aria-hidden="true" />}>
            {t('reward.state.partial', { what })}
          </Alert>
        )}
        <MomentChoice value={moment} onChange={setMoment} />
        {ready && coin && (
          <RewardResult
            campaignId={campaignId}
            coin={coin}
            rolled={rolled}
            onRolled={(next) => {
              setRolled(next)
              setCopy(null)
            }}
            onReset={() => {
              setRolled(null)
              setCopy(null)
            }}
            copyAction={
              <Button
                className="rw-copy"
                variant="subtle"
                aria-label={t('reward.actions.copy', { value: n(amount) })}
                leftSection={
                  copy === 'ok' ? (
                    <Check size={18} aria-hidden="true" />
                  ) : (
                    <Copy size={18} aria-hidden="true" />
                  )
                }
                onClick={() => void copyAmount()}
              >
                {t(copy === 'ok' ? 'reward.actions.copiedShort' : 'reward.actions.copyShort')}
              </Button>
            }
            copyNote={
              copy
                ? {
                    text: t(copy === 'ok' ? 'reward.actions.copied' : 'reward.actions.copyFailed', {
                      value: n(amount),
                    }),
                    failed: copy === 'failed',
                  }
                : null
            }
          />
        )}
        {ready && !coin && <OverTheCurve level={ready.level} ideas={ready.ideas} />}
        <Recipients
          campaignId={campaignId}
          characters={active}
          selected={selected}
          purses={purses}
          onToggle={toggle}
        />
        {plan.status === 'nobody' && <p className="rw-note">{t('reward.nobody')}</p>}
        {ready && coin && <RewardBasis plan={ready} />}
        {ready && <MagicLine magic={ready.magic} plan={ready} />}
        {ready && <ImpactRows plan={ready} amount={amount} />}
      </>
    )
  }

  const footer = ready && (
    <div className="eco-actions">
      <div className="rw-buttons">
        {give}
        {items}
      </div>
    </div>
  )

  const shared = {
    opened,
    onClose,
    title: t('reward.title'),
    closeOnEscape: false,
    closeButtonProps: { 'aria-label': t('common.close'), size: 44 },
    classNames: { content: 'eco-drawer', body: 'eco-drawer-body' },
  }
  const inner = (
    <>
      <div className="eco-scroll">{body}</div>
      {footer}
    </>
  )
  return phone ? (
    <Drawer {...shared} position="bottom" size="auto">
      {inner}
    </Drawer>
  ) : (
    <Drawer {...shared} position="right" size="30rem">
      {inner}
    </Drawer>
  )
}
