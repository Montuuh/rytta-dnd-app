import { TrendingUp, type LucideIcon } from 'lucide-react'
import type { TFunction } from 'i18next'
import { formatGp } from '@/shared/lib/money'
import { relativeTime } from '@/shared/lib/relative-time'
import type { DmHomeOrder, HeldDecision, HeldState, WaitingRow } from '../../domain/dm-home'
import { CampfireGlyph } from '@/shared/ui/glyphs/drawings/campfire'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { HourglassGlyph } from '@/shared/ui/glyphs/drawings/hourglass'
import { BedGlyph } from '@/shared/ui/glyphs/drawings/bed'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import { PersonGlyph } from '@/shared/ui/glyphs/drawings/person'
import { ShopGlyph } from '@/shared/ui/glyphs/drawings/shop'

export type WaitingHrefs = {
  shops: string
  items: string
  invitations: string
  treasury: string
  below: string
  members: string
}

export type SettleHandlers = {
  held: HeldState
  settle: (key: string, decision: HeldDecision) => void
  undo: (key: string) => void
  retry: (key: string) => void
  /** Says the result of a settled row in the page's polite live region. */
  announce: (text: string) => void
}

export const decisionOf = (row: WaitingRow, yes: boolean): HeldDecision | null => {
  if (row.kind === 'join') return { kind: 'join', accept: yes }
  if (row.kind === 'rest') return { kind: 'rest', grant: yes }
  if (row.kind === 'order') return { kind: 'order', approve: yes }
  return null
}
export const accepted = (decision: HeldDecision) =>
  decision.kind === 'join'
    ? decision.accept
    : decision.kind === 'rest'
      ? decision.grant
      : decision.approve

function itemName(order: DmHomeOrder, language: string) {
  const translations = order.first_item_translations
  if (translations && typeof translations === 'object') {
    const own = (translations as Record<string, unknown>)[language.slice(0, 2)]
    if (own && typeof own === 'object' && 'name' in own && typeof own.name === 'string' && own.name)
      return own.name
  }
  return order.first_item ?? ''
}

export type RowCopy = {
  icon: LucideIcon
  title: string
  meta?: string
  /** In place: the accept label, the refuse button's accessible name and the settled copy. */
  settle?: {
    accept: string
    refuse: string
    done: (yes: boolean) => { title: string; meta?: string }
  }
  href?: string
}

/** What a row says, by kind. A count is always written as its sentence, never a bare number. */
export function waitingCopy(
  row: WaitingRow,
  t: TFunction,
  language: string,
  hrefs: WaitingHrefs,
  now: number,
): RowCopy {
  switch (row.kind) {
    case 'join': {
      const ago = relativeTime(Date.parse(row.at), now, language)
      return {
        icon: PersonGlyph,
        title: t('centre.waiting.join', { name: row.name }),
        meta: ago ? t('centre.waiting.joinMeta', { ago }) : undefined,
        settle: {
          accept: t('centre.waiting.accept'),
          refuse: t('centre.waiting.refuseJoin', { name: row.name }),
          done: (yes) =>
            yes
              ? {
                  title: t('centre.waiting.joinDone', { name: row.name }),
                  meta: t('centre.waiting.joinDoneMeta'),
                }
              : { title: t('centre.waiting.joinRefused', { name: row.name }) },
        },
      }
    }
    case 'rest':
      return {
        icon: row.restKind === 'short' ? CampfireGlyph : BedGlyph,
        title: t(row.restKind === 'short' ? 'centre.waiting.restShort' : 'centre.waiting.restLong'),
        meta: [
          row.requester ? t('centre.waiting.restBy', { name: row.requester }) : null,
          row.voters > 0 ? t('centre.waiting.votes', { yes: row.yes, total: row.voters }) : null,
        ]
          .filter(Boolean)
          .join(' · '),
        settle: {
          accept: t('centre.waiting.grant'),
          refuse: t('centre.waiting.refuseRest'),
          done: (yes) => ({
            title: t(yes ? 'centre.waiting.restDone' : 'centre.waiting.restRefused'),
          }),
        },
      }
    case 'order':
    case 'offer': {
      const character = row.order.character_name ?? ''
      const item = itemName(row.order, language)
      const meta = t('centre.waiting.orderMeta', {
        shop: row.order.shop_name,
        total: t('economy.gp', { value: formatGp(row.order.total, language) }),
      })
      if (row.kind === 'offer')
        return {
          icon: ShopGlyph,
          title: t('centre.waiting.offer', { character }),
          meta,
          href: hrefs.shops,
        }
      return {
        icon: ShopGlyph,
        title:
          row.order.line_count > 1
            ? t('centre.waiting.orderMore', {
                character,
                item,
                count: row.order.line_count - 1,
              })
            : t('centre.waiting.order', { character, item }),
        meta,
        settle: {
          accept: t('centre.waiting.approve'),
          refuse: t('centre.waiting.refuseOrder', { name: character }),
          done: (yes) => ({
            title: t(yes ? 'centre.waiting.orderDone' : 'centre.waiting.orderRefused'),
          }),
        },
      }
    }
    case 'more-orders':
      return {
        icon: ShopGlyph,
        title: t('centre.waiting.moreOrders', { count: row.count }),
        href: hrefs.shops,
      }
    case 'proposals':
      return {
        icon: ChestGlyph,
        title: t('centre.waiting.proposals', { count: row.count }),
        href: hrefs.items,
      }
    case 'invitations':
      return {
        icon: HourglassGlyph,
        title: t('centre.waiting.invitations', { count: row.count }),
        href: hrefs.invitations,
      }
    case 'treasury':
      return {
        icon: CoinsGlyph,
        title: t('centre.waiting.treasury', { count: row.count }),
        href: hrefs.treasury,
      }
    case 'below':
      return {
        icon: TrendingUp,
        title: t('centre.waiting.below', { count: row.count }),
        href: hrefs.below,
      }
    case 'unlinked':
      return {
        icon: PersonGlyph,
        title: t('centre.waiting.unlinked', { count: row.count }),
        href: hrefs.members,
      }
  }
}

/**
 * A row is drawn while it waits, while its decision is held (with Deshacer) and when sending it
 * failed (with Reintentar). Once the decision is sent the row leaves, and a request that was no
 * longer pending ("gone") leaves too: the result is said in the live region instead.
 */
export function drawnRows(rows: readonly WaitingRow[], held: HeldState) {
  return rows.filter((row) => {
    const entry = held[row.key]
    if (!entry) return true
    if (entry.phase === 'held') return true
    return entry.phase === 'failed' && entry.reason !== 'gone'
  })
}
