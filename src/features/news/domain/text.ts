import type { newsEn } from '@/shared/i18n/news-en'
import { formatGp } from '@/shared/lib/money'
import { thingOf } from './card'
import { localDay, type NewsGroup } from './group'
import {
  deliveryLeft,
  type NewsItem,
  type NewsModule,
  type NewsRow,
  type NewsRowOf,
  type NewsThing,
} from './news'
import { MINUS } from '@/shared/lib/signed'
import { localizedName } from '@/shared/lib/translations'

type CatalogKey = keyof typeof newsEn
/** A news catalogue key as `t` takes it: plural keys without their `_one`/`_other` suffix. */
export type NewsKey = CatalogKey extends infer K
  ? K extends `${infer Base}_${'one' | 'other'}`
    ? Base
    : K
  : never
/** A catalogue key and its parameters; a parameter may itself be a text, said first. */
export type NewsText = { key: NewsKey; params: Record<string, string | number | NewsText> }

/** The two lines of a row (or of a single-arrival notice) and how to draw it. */
export type NewsLines = {
  title: NewsText
  /** Second line: the gold reason and balance, a decision, where it happened. */
  detail: NewsText | null
  /** Undone by the DM (Q4): drawn struck through with "Deshecho", never counted again. */
  undone: boolean
  /** Part of a delivery the DM undid while the rest stands: "1 cosa deshecha". */
  note: NewsText | null
}

export type NewsTextOptions = {
  language: string
  /** The localized "someone", for an actor whose account is gone. */
  someone: string
}

const line = (key: NewsKey, params: NewsText['params'] = {}): NewsText => ({ key, params })

/** "+50", "−20" (a true minus sign) in the reader's locale. */
export function signedGold(delta: number, language: string) {
  const value = formatGp(Math.abs(delta), language)
  return delta < 0 ? `${MINUS}${value}` : `+${value}`
}

const itemLabel = (item: Pick<NewsItem, 'name' | 'quantity'>) =>
  Math.abs(item.quantity) > 1 ? `${item.name} ×${Math.abs(item.quantity)}` : item.name

/** A thing of the stash in the reader's language, with how many: "Poción de curación ×3". */
export const stashLabel = (
  item: Pick<NewsItem, 'name' | 'quantity'>,
  thing: NewsThing | null,
  language: string,
) => itemLabel({ ...item, name: thing ? localizedName(thing, language) : item.name })

/** Who left something in the stash: only the DM's loot is news there. */
export const stashActor = (row: NewsRowOf<'stash_left'>): string | NewsText =>
  row.actor_name?.trim() || line('news.stash.dm')

const goldLine = (gold: { delta: number; reason: string | null }, language: string): NewsText => {
  const amount = signedGold(gold.delta, language)
  const reason = gold.reason?.trim()
  return reason
    ? line('news.gold.reason', { amount, reason })
    : line('news.gold.amount', { amount })
}

const moduleLine = (module: NewsModule) => line(`news.module.${module}`)

const decisionLine = (
  status: 'accepted' | 'merged' | 'rejected' | 'completed' | 'countered' | 'reverted',
  note: string | null,
  money: { total: number | null; refunded: number | null },
  language: string,
): NewsText => {
  const trimmed = note?.trim() || null
  const withNote = (plain: NewsKey, noted: NewsKey, params: NewsText['params'] = {}) =>
    trimmed ? line(noted, { ...params, note: trimmed }) : line(plain, params)
  switch (status) {
    case 'accepted':
    case 'merged':
    case 'completed':
      return withNote('news.decision.accepted', 'news.decision.acceptedNote')
    case 'rejected':
      return withNote('news.decision.rejected', 'news.decision.rejectedNote')
    case 'countered':
      return withNote('news.decision.countered', 'news.decision.counteredNote', {
        total: formatGp(money.total ?? 0, language),
      })
    case 'reverted':
      return withNote('news.decision.reverted', 'news.decision.revertedNote', {
        refunded: formatGp(money.refunded ?? 0, language),
      })
  }
}

/** Chooses the catalogue keys and parameters of a row; the screens only call `t`. */
export function newsLines(row: NewsRow, options: NewsTextOptions): NewsLines {
  const { language } = options
  const actor = row.actor_name?.trim() || options.someone
  const title = row.subject?.title?.trim() || null
  const lines = (
    head: NewsText,
    detail: NewsText | null,
    note: NewsText | null = null,
  ): NewsLines => ({
    title: head,
    detail,
    undone: row.undone,
    note,
  })
  switch (row.kind) {
    case 'item_received':
    case 'item_removed': {
      // What the DM undid since is not named as given; it is counted apart.
      const left = deliveryLeft(row)
      const [first, ...rest] = left.items.length > 0 ? left.items : row.payload.items
      const more = (left.items.length > 0 ? rest.length : 0) + left.unlisted
      const item = first ? itemLabel(first) : ''
      const received = row.kind === 'item_received'
      const head =
        more > 0
          ? line(received ? 'news.item.receivedMore' : 'news.item.removedMore', {
              actor,
              item,
              count: more,
            })
          : line(received ? 'news.item.received' : 'news.item.removed', { actor, item })
      const gold = received ? left.gold : null
      return lines(
        head,
        gold ? goldLine(gold, language) : moduleLine(row.module),
        !row.undone && left.undone > 0
          ? line('news.item.partUndone', { count: left.undone })
          : null,
      )
    }
    case 'item_revealed':
      return lines(
        title ? line('news.item.revealed', { item: title }) : line('news.item.revealedGone'),
        moduleLine(row.module),
      )
    case 'stash_left': {
      const left = deliveryLeft(row)
      const [first] = left.items
      const actor = stashActor(row)
      if (!first)
        return lines(
          line('news.stash.leftGold', { actor, amount: formatGp(left.gold?.delta ?? 0, language) }),
          left.gold?.reason?.trim()
            ? line('news.notice.subject', { subject: left.gold.reason.trim() })
            : moduleLine(row.module),
        )
      const item = stashLabel(first, thingOf(row, 0), language)
      const count = left.items.length - 1 + left.unlisted
      return lines(
        count > 0
          ? line('news.stash.leftMore', { actor, item, count })
          : line('news.stash.left', { actor, item }),
        left.gold ? goldLine(left.gold, language) : moduleLine(row.module),
      )
    }
    case 'gold_changed': {
      const balance =
        row.payload.balance_after === null ? null : formatGp(row.payload.balance_after, language)
      const from = row.actor_name?.trim() || null
      if (row.payload.movement === 'stash_share')
        return lines(
          line('news.gold.fromStash', { amount: signedGold(row.payload.delta, language) }),
          from && balance !== null
            ? line('news.gold.shared', { actor: from, balance })
            : balance !== null
              ? line('news.gold.balance', { balance })
              : null,
        )
      const detail =
        from && balance !== null
          ? line('news.gold.from', { actor: from, balance })
          : from
            ? line('news.gold.fromOnly', { actor: from })
            : balance !== null
              ? line('news.gold.balance', { balance })
              : null
      return lines(goldLine(row.payload, language), detail)
    }
    case 'kit_undone': {
      const { items_back: count, gold_back: back } = row.payload
      const gold = formatGp(back, language)
      const detail =
        count > 0 && back > 0
          ? line('news.kit.itemsGold', { count, gold })
          : count > 0
            ? line('news.kit.items', { count })
            : back > 0
              ? line('news.kit.gold', { gold })
              : null
      return lines(line('news.kit.undone', { actor }), detail)
    }
    case 'order_decided': {
      const { payload } = row
      return lines(
        line(payload.order_kind === 'sale' ? 'news.order.sale' : 'news.order.purchase', {
          shop: payload.shop_name ?? title ?? '',
        }),
        decisionLine(payload.status, payload.dm_note, payload, language),
      )
    }
    case 'proposal_decided': {
      const { payload } = row
      return lines(
        line(payload.proposal_kind === 'change' ? 'news.proposal.change' : 'news.proposal.new', {
          item: payload.item_name ?? title ?? '',
        }),
        decisionLine(payload.status, payload.dm_note, { total: null, refunded: null }, language),
      )
    }
    case 'trade_invited':
      return lines(
        line('news.trade.invited', { actor: row.payload.partner_name ?? title ?? actor }),
        moduleLine('party'),
      )
    case 'trade_ended': {
      const { payload } = row
      const head = line(`news.trade.${payload.status}`, {
        actor: payload.partner_name ?? title ?? actor,
      })
      if (payload.status !== 'completed') return lines(head, null)
      const things = new Intl.ListFormat(language, { type: 'conjunction' }).format(
        payload.got.map(itemLabel),
      )
      const gold = formatGp(payload.gold_in, language)
      const detail =
        payload.got.length > 0 && payload.gold_in > 0
          ? line('news.trade.gotGold', { things, gold })
          : payload.got.length > 0
            ? line('news.trade.got', { things })
            : payload.gold_in > 0
              ? line('news.trade.gold', { gold })
              : payload.gold_out > 0
                ? line('news.trade.gave', { gold: formatGp(payload.gold_out, language) })
                : null
      return lines(head, detail)
    }
    case 'quest_revealed':
    case 'quest_changed':
      return lines(
        title
          ? line(row.kind === 'quest_revealed' ? 'news.quest.revealed' : 'news.quest.changed', {
              title,
            })
          : line('news.quest.untitled'),
        moduleLine('quests'),
      )
    case 'shop_opened':
      return lines(
        title ? line('news.shop.opened', { shop: title }) : line('news.shop.untitled'),
        moduleLine('shops'),
      )
    case 'chronicle_revealed': {
      const more = row.payload.subjects.length - 1
      const head = !title
        ? line('news.chronicle.untitled')
        : more > 0
          ? line('news.chronicle.many', { title, count: more })
          : line('news.chronicle.one', { title })
      return lines(head, line('news.chronicle.revealed'))
    }
    case 'level_available':
      return lines(line('news.level.party', { level: row.payload.level }), line('news.level.you'))
    case 'rest_resolved': {
      const { rest_kind: kind, status } = row.payload
      const key: NewsKey =
        kind === 'long'
          ? status === 'done'
            ? 'news.rest.longDone'
            : 'news.rest.longRejected'
          : status === 'done'
            ? 'news.rest.shortDone'
            : 'news.rest.shortRejected'
      return lines(line(key), moduleLine('party'))
    }
  }
}

const timeOf = (at: Date, language: string, timeZone?: string) =>
  new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit', timeZone }).format(at)
const dateOf = (at: Date, language: string, timeZone?: string) =>
  new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short', timeZone })
    .format(at)
    .replace(/\.$/, '')

const dayDistance = (day: string, now: number, timeZone?: string) => {
  const today = localDay(now, timeZone)
  return Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000,
  )
}

/** "hoy, 20:42", "ayer, 09:05", "14 dic, 20:42": when something arrived (loot card, rows). */
export function newsWhen(at: string, now: number, language: string, timeZone?: string): NewsText {
  const when = new Date(at)
  const time = timeOf(when, language, timeZone)
  const distance = dayDistance(localDay(when, timeZone), now, timeZone)
  if (distance === 0) return line('news.when.today', { time })
  if (distance === 1) return line('news.when.yesterday', { time })
  return line('news.when.day', { date: dateOf(when, language, timeZone), time })
}

/** "el 23 dic, cuando no estabas": the day something was given to a character who was away. */
export function awayWhen(at: string, now: number, language: string, timeZone?: string): NewsText {
  const when = new Date(at)
  const distance = dayDistance(localDay(when, timeZone), now, timeZone)
  if (distance === 0) return line('news.away.today')
  if (distance === 1) return line('news.away.yesterday')
  return line('news.away.day', { date: dateOf(when, language, timeZone) })
}

/** The heading of a group: "Sesión del 14 dic", "Hoy", "Ayer" or the date. */
export function groupHeading(
  group: NewsGroup,
  now: number,
  language: string,
  timeZone?: string,
): NewsText {
  if (group.kind === 'session')
    return line('news.group.session', {
      date: dateOf(new Date(group.openedAt), language, timeZone),
    })
  const distance = dayDistance(group.day, now, timeZone)
  if (distance === 0) return line('news.group.today')
  if (distance === 1) return line('news.group.yesterday')
  return line('news.group.day', {
    date: dateOf(new Date(`${group.day}T12:00:00Z`), language, 'UTC'),
  })
}

/** Accessible name of the bell; the visible count caps at "9+". */
export function bellLabel(unseen: number): NewsText {
  return unseen > 0 ? line('news.bell.unseen', { count: unseen }) : line('news.bell.label')
}
export const bellCount = (unseen: number) => (unseen > 9 ? '9+' : unseen > 0 ? String(unseen) : '')

/** "3 novedades" under a campaign in the hub (N11); null without any. */
export const hubCount = (unseen: number): NewsText | null =>
  unseen > 0 ? line('news.hub.count', { count: unseen }) : null

/** The time at the right of a row: "20:42" today, "14 dic" before. */
export function rowTime(at: string, now: number, language: string, timeZone?: string) {
  const when = new Date(at)
  return dayDistance(localDay(when, timeZone), now, timeZone) === 0
    ? timeOf(when, language, timeZone)
    : dateOf(when, language, timeZone)
}

/** The end of the tray (N10): "Hasta el 21 nov. Lo anterior sigue en…". */
export function trayEnd(now: number, language: string, timeZone?: string): NewsText {
  return line('news.tray.end', {
    date: dateOf(new Date(now - 30 * 86_400_000), language, timeZone),
  })
}

/** A few words for a row inside a longer sentence: the item, the amount, the title. */
export function shortSubject(row: NewsRow, options: NewsTextOptions): NewsText {
  switch (row.kind) {
    case 'item_received':
    case 'item_removed': {
      const first = deliveryLeft(row).items[0] ?? row.payload.items[0]
      if (first) return line('news.notice.subject', { subject: itemLabel(first) })
      break
    }
    case 'stash_left': {
      const [first] = deliveryLeft(row).items
      if (first)
        return line('news.notice.subject', {
          subject: stashLabel(first, thingOf(row, 0), options.language),
        })
      break
    }
    case 'gold_changed':
      return line('news.gold.amount', { amount: signedGold(row.payload.delta, options.language) })
    case 'item_revealed':
    case 'quest_revealed':
    case 'quest_changed':
    case 'shop_opened':
    case 'chronicle_revealed': {
      const title = row.subject?.title?.trim()
      if (title) return line('news.notice.subject', { subject: title })
      break
    }
  }
  return newsLines(row, options).title
}

/**
 * The Mantine notice of a fold: one arrival says what it is; several say how many, led by the
 * loot when there is some ("Espada larga +1 y 2 novedades más").
 */
export function noticeLines(
  notice: { kind: 'one'; row: NewsRow } | { kind: 'many'; count: number; rows: readonly NewsRow[] },
  options: NewsTextOptions,
): { title: NewsText; message: NewsText | null } {
  if (notice.kind === 'one') {
    const lines = newsLines(notice.row, options)
    return { title: lines.title, message: lines.detail }
  }
  const lead =
    notice.rows.find((row) => row.kind === 'item_received') ??
    notice.rows.find((row) => row.kind === 'stash_left') ??
    notice.rows[0]
  return {
    title: line('news.notice.many', { count: notice.count }),
    message: lead
      ? line('news.notice.mixed', {
          lead: shortSubject(lead, options),
          count: notice.count - 1,
        })
      : null,
  }
}
