import { useState } from 'react'
import { Button, Group, Modal, Text } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { inventoryQuery, ItemIcon } from '@/features/inventory'
import { ModalRoot } from '@/shared/ui/overlays'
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
  const { state } = useAuth()
  const picture = row?.subject?.picture_path ?? null
  // Without a painting the item's own kind (its category painting or glyph) stands in; the
  // character's satchel already knows it, and it is read only while the card is up.
  const satchel = useQuery({
    ...inventoryQuery(state.user?.id ?? '', campaignId, row?.character_id ?? ''),
    enabled: !!card && !picture && !!row?.character_id && !!state.user,
  })
  const definition = first?.definition_id
    ? satchel.data?.definitions.find((entry) => entry.id === first.definition_id)
    : undefined
  return (
    <ModalRoot
      opened={!!card}
      onClose={() => card && onDone(card, false)}
      centered
      size="sm"
      transitionProps={reduce ? { duration: 0 } : { transition: 'pop' }}
      // Focus is placed by the layer: it opened by itself, so there is nothing to return to.
      returnFocus={false}
      // Through classNames: a className on Modal.Content would also style Mantine's full-screen
      // inner wrapper and hide the page behind the scrim.
      classNames={{ content: 'nw-loot', body: 'nw-loot-body' }}
    >
      <Modal.Overlay />
      <Modal.Content>
        <Modal.Body>
          {card && row && first && (
            <>
              <div
                className="nw-loot-art"
                data-painted={picture || definition?.image_path ? '' : undefined}
              >
                {picture ? (
                  <ItemIcon icon="" imagePath={picture} size={160} frame="nw-loot-frame" />
                ) : (
                  <ItemIcon
                    icon={definition?.icon ?? 'sword'}
                    imagePath={definition?.image_path ?? null}
                    category={definition?.category}
                    basicKey={definition?.basic_key ?? null}
                    size={96}
                    frame="nw-loot-plate"
                  />
                )}
              </div>
              {/* The dialog's name: who gives it and what it is. */}
              <Modal.Title className="nw-loot-title">
                <span className="nw-loot-from">
                  {actor && (
                    <span className="nw-face" aria-hidden="true">
                      {actor.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  {actor ? t('news.card.from', { actor }) : t('news.card.fromSomeone')}
                </span>{' '}
                <span className="nw-loot-name user-copy">
                  {first.name}
                  {quantity}
                </span>
              </Modal.Title>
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
        </Modal.Body>
      </Modal.Content>
    </ModalRoot>
  )
}
