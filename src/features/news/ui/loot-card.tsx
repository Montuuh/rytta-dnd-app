import { useState } from 'react'
import { Button, Group, Text } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ItemIcon } from '@/features/inventory'
import { Modal } from '@/shared/ui/overlays'
import type { LootCard } from '../domain/card'
import { deliveryLeft } from '../domain/news'
import { newsRoute } from '../domain/route'
import { newsWhen, signedGold } from '../domain/text'
import { useNewsText } from './use-news-text'
import './news.css'

/**
 * N4: loot that arrived while the app was closed, once, with the item's picture (or its icon
 * plate). "Ver" opens the item; the filled "Guardar en la mochila" closes. Either way it never
 * shows again for these rows.
 */
export function LootCardDialog({
  card,
  campaignId,
  onDone,
}: {
  card: LootCard | null
  campaignId: string
  /** Closed by any means; `leaving` when "Ver" navigates to the item. */
  onDone: (card: LootCard, leaving: boolean) => void
}) {
  const { t } = useTranslation()
  const { say, language } = useNewsText()
  const reduce = useReducedMotion()
  const [now] = useState(() => Date.now())
  const row = card?.row
  const left = row ? deliveryLeft(row) : null
  const first = left?.items[0]
  const quantity = first && Math.abs(first.quantity) > 1 ? ` ×${Math.abs(first.quantity)}` : ''
  const actor = row?.actor_name?.trim() || null
  const gold = left?.gold
  return (
    <Modal
      opened={!!card}
      onClose={() => card && onDone(card, false)}
      centered
      withCloseButton={false}
      size="sm"
      transitionProps={reduce ? { duration: 0 } : { transition: 'pop' }}
      attributes={{ content: { 'aria-label': first ? first.name : t('news.card.label') } }}
      classNames={{ content: 'nw-loot', body: 'nw-loot-body' }}
    >
      {card && row && first && (
        <>
          <div className="nw-loot-art">
            <ItemIcon
              icon=""
              imagePath={row.subject?.picture_path ?? null}
              size={160}
              frame="nw-loot-frame"
            />
          </div>
          <p className="nw-loot-from">
            {actor ? t('news.card.from', { actor }) : t('news.card.fromSomeone')}
          </p>
          <h2 id="nw-loot-name" className="nw-loot-name user-copy">
            {first.name}
            {quantity}
          </h2>
          <Text className="nw-loot-meta">
            {t('news.card.when', { when: say(newsWhen(row.created_at, now, language)) })}
          </Text>
          {gold && (
            <Text className="nw-loot-gold tabular user-copy">
              {gold.reason?.trim()
                ? t('news.gold.reason', {
                    amount: signedGold(gold.delta, language),
                    reason: gold.reason.trim(),
                  })
                : t('news.gold.amount', { amount: signedGold(gold.delta, language) })}
            </Text>
          )}
          {card.more > 0 && (
            <Text className="nw-loot-more">{t('news.card.more', { count: card.more })}</Text>
          )}
          <Group className="nw-loot-actions" grow wrap="nowrap">
            <Button
              variant="default"
              size="md"
              component={Link}
              to={newsRoute(campaignId, row)}
              onClick={() => onDone(card, true)}
            >
              {t('news.card.view')}
            </Button>
            <Button size="md" data-autofocus onClick={() => onDone(card, false)}>
              {t('news.card.keep')}
            </Button>
          </Group>
        </>
      )}
    </Modal>
  )
}
