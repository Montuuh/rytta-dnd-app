import { useState, type ReactNode } from 'react'
import { Button, Modal, Text } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { inventoryQuery, ItemThing } from '@/features/inventory'
import { formatGp } from '@/shared/lib/money'
import { ModalRoot } from '@/shared/ui/overlays'
import type { LootCard, StashLeft } from '../domain/card'
import { deliveryLeft } from '../domain/news'
import { newsRoute } from '../domain/route'
import { awayWhen, newsWhen, signedGold, stashActor, stashLabel } from '../domain/text'
import { useNewsText } from './use-news-text'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import '@/shared/ui/wood.css'
import './news.css'

/** Only its picture is known. */
const unknown = { icon: 'package', category: 'gear', basic_key: null, image_path: null } as const
/** The painted pouch that stands for the gold. */
const purse = { icon: 'coins', category: 'treasure', basic_key: 'pouch', image_path: null } as const

type Of<K extends LootCard['kind']> = Extract<LootCard, { kind: K }>

/**
 * N4: loot that arrived while the app was closed, once, with the item's picture. RYT-265: what the
 * DM leaves in the stash and what waited for somebody who was away, also as they arrive. Either
 * button ends it: it never shows again for these rows.
 */
export function LootCardDialog({
  card,
  campaignId,
  onDone,
}: {
  card: LootCard | null
  campaignId: string
  /** Closed by any means; `leaving` when a button navigates. */
  onDone: (card: LootCard, leaving: boolean) => void
}) {
  const reduce = useReducedMotion()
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
          {card?.kind === 'mine' && (
            <MineCard card={card} campaignId={campaignId} onDone={(away) => onDone(card, away)} />
          )}
          {card?.kind === 'stash' && (
            <StashCard card={card} campaignId={campaignId} onDone={(away) => onDone(card, away)} />
          )}
        </Modal.Body>
      </Modal.Content>
    </ModalRoot>
  )
}

/** The dialog's name: who gives it and what it is. */
function CardTitle({ actor, from, name }: { actor: string | null; from: string; name: string }) {
  return (
    <Modal.Title className="nw-loot-title">
      <span className="nw-loot-from">
        {actor && (
          <span className="nw-face" data-letter={[...actor][0]?.toUpperCase()} aria-hidden="true" />
        )}
        {from}
      </span>{' '}
      <span className="nw-loot-name user-copy">{name}</span>
    </Modal.Title>
  )
}

function MineCard({
  card,
  campaignId,
  onDone,
}: {
  card: Of<'mine'>
  campaignId: string
  onDone: (leaving: boolean) => void
}) {
  const { t } = useTranslation()
  const { say, language } = useNewsText()
  const { state } = useAuth()
  const [now] = useState(() => Date.now())
  const { row, gold } = card
  const { items } = deliveryLeft(row)
  const first = items[0]!
  const actor = row.actor_name?.trim() || null
  const picture = row.subject?.picture_path ?? null
  // Without a painting the item's own kind (its category painting or glyph) stands in; the
  // character's satchel already knows it, and it is read only while the card is up.
  const satchel = useQuery({
    ...inventoryQuery(state.user?.id ?? '', campaignId, row.character_id ?? ''),
    enabled: !picture && !!row.character_id && !!state.user,
  })
  const definition = satchel.data?.definitions.find((entry) => entry.id === first.definition_id)
  const from = actor
    ? t(row.away ? 'news.card.fromAway' : 'news.card.from', { actor })
    : t(row.away ? 'news.card.fromSomeoneAway' : 'news.card.fromSomeone')
  return (
    <>
      <div className="wood nw-loot-art" data-count={1} aria-hidden="true">
        {picture || definition ? (
          <ItemThing item={definition ?? unknown} image={picture} glow />
        ) : satchel.isLoading ? null : (
          <ChestGlyph size={96} />
        )}
      </div>
      <CardTitle
        actor={actor}
        from={from}
        name={
          Math.abs(first.quantity) > 1 ? `${first.name} ×${Math.abs(first.quantity)}` : first.name
        }
      />
      <Text className="nw-loot-meta">
        {row.away
          ? say(awayWhen(row.created_at, now, language))
          : t('news.card.when', { when: say(newsWhen(row.created_at, now, language)) })}
      </Text>
      {gold && <GoldLine amount={signedGold(gold.delta, language)} reason={gold.reason} />}
      {card.more > 0 && (
        <Text className="nw-loot-more">{t('news.card.more', { count: card.more })}</Text>
      )}
      {card.stash && <InStash stash={card.stash} />}
      <div className="nw-loot-actions">
        <Button
          variant="default"
          size="md"
          component={Link}
          to={newsRoute(campaignId, row)}
          onClick={() => onDone(true)}
        >
          {t('news.card.view')}
        </Button>
        <Button size="md" data-autofocus onClick={() => onDone(false)}>
          {t('news.card.keep')}
        </Button>
      </div>
    </>
  )
}

function GoldLine({ amount, reason }: { amount: string; reason: string | null | undefined }) {
  const { t } = useTranslation()
  return (
    <Text className="nw-loot-gold tabular user-copy">
      {reason?.trim()
        ? t('news.gold.reason', { amount, reason: reason.trim() })
        : t('news.gold.amount', { amount })}
    </Text>
  )
}

const namedInLine = 3
/** "En el alijo: Poción de curación ×3 y 120 po", under what is one's own. */
function InStash({ stash }: { stash: StashLeft }) {
  const { t } = useTranslation()
  const { language } = useNewsText()
  const rest = Math.max(0, stash.things.length - namedInLine) + stash.more
  const parts = [
    ...stash.things.slice(0, namedInLine).map((entry) => stashLabel(entry, entry.thing, language)),
    ...(rest > 0 ? [t('news.card.moreThings', { count: rest })] : []),
    ...(stash.gold > 0 ? [t('news.card.gold', { amount: formatGp(stash.gold, language) })] : []),
  ]
  return (
    <Text className="nw-loot-stash user-copy">
      {t('news.card.inStash', {
        things: new Intl.ListFormat(language, { type: 'conjunction' }).format(parts),
      })}
    </Text>
  )
}

const linesInCard = 4

function StashCard({
  card,
  campaignId,
  onDone,
}: {
  card: Of<'stash'>
  campaignId: string
  onDone: (leaving: boolean) => void
}) {
  const { t } = useTranslation()
  const { say, language } = useNewsText()
  const [now] = useState(() => Date.now())
  const { row, stash } = card
  const who = stashActor(row)
  const actor = typeof who === 'string' ? who : say(who)
  const labels = stash.things.map((entry) => stashLabel(entry, entry.thing, language))
  const [first, ...others] = labels
  const gold = t('news.card.gold', { amount: formatGp(stash.gold, language) })
  // The reason belongs to one batch's gold: several batches read as their sum alone.
  const reason = row.payload.gold?.delta === stash.gold ? row.payload.gold.reason?.trim() : null
  const lines = others.slice(0, linesInCard)
  const rest = others.length - lines.length + stash.more
  const goldText = reason ? `${gold} · ${reason}` : gold
  return (
    <>
      <StashArt stash={stash} />
      <CardTitle actor={actor} from={t('news.card.stash', { actor })} name={first ?? gold} />
      <Text className="nw-loot-meta">{say(newsWhen(row.created_at, now, language))}</Text>
      {card.gold && (
        <Text className="nw-loot-gold tabular">
          {t('news.card.forYou', { amount: formatGp(card.gold.delta, language) })}
        </Text>
      )}
      {(lines.length > 0 || (first && stash.gold > 0)) && (
        <ul className="nw-loot-lines user-copy">
          {lines.map((label, at) => (
            <li key={at}>{label}</li>
          ))}
          {rest > 0 && <li>{t('news.card.more', { count: rest })}</li>}
          {first && stash.gold > 0 && <li className="tabular">{goldText}</li>}
        </ul>
      )}
      {!first && reason && <Text className="nw-loot-more user-copy">{reason}</Text>}
      <div className="nw-loot-actions">
        <Button variant="default" size="md" data-autofocus onClick={() => onDone(false)}>
          {t('news.card.close')}
        </Button>
        <Button
          size="md"
          component={Link}
          to={newsRoute(campaignId, row)}
          onClick={() => onDone(true)}
        >
          {t('news.card.seeStash')}
        </Button>
      </div>
    </>
  )
}

/** Up to three paintings on the table's wood, the first thing in the middle and larger. */
function StashArt({ stash }: { stash: StashLeft }) {
  const pictures: ReactNode[] = stash.things
    .flatMap(({ thing }) => (thing ? [thing] : []))
    .slice(0, 3)
    .map((thing, at) => (
      <ItemThing key={at} item={thing} className={at === 0 ? 'nw-loot-lead' : undefined} />
    ))
  if (stash.gold > 0 && pictures.length < 3)
    pictures.push(
      <ItemThing
        key="purse"
        item={purse}
        className={pictures.length === 0 ? 'nw-loot-lead' : undefined}
      />,
    )
  const [lead, second, third] = pictures
  return (
    <div className="wood nw-loot-art" data-count={pictures.length} aria-hidden="true">
      {third ? [second, lead, third] : [lead, second]}
    </div>
  )
}
