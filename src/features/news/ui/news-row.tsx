import { ArrowLeftRight, ArrowUp, CircleCheck, CircleX, Eye, PackageMinus } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { inventoryQuery, ItemThing } from '@/features/inventory'
import { deliveryLeft, newsFamily, type NewsRow } from '../domain/news'
import { newsRoute } from '../domain/route'
import { awayWhen, newsLines, rowTime } from '../domain/text'
import { useNewsText } from './use-news-text'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { BedGlyph } from '@/shared/ui/glyphs/drawings/bed'
import { OpenBookGlyph } from '@/shared/ui/glyphs/drawings/open-book'
import { SackGlyph } from '@/shared/ui/glyphs/drawings/sack'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'
import { ShopGlyph } from '@/shared/ui/glyphs/drawings/shop'

const line = { size: 22, strokeWidth: 1.8 }
const drawn = { size: 24 }

/** The glyph of a row: what kind of thing reached the Player, never its only cue. */
function KindGlyph({ row }: { row: NewsRow }) {
  switch (row.kind) {
    case 'item_received':
      return <ChestGlyph {...drawn} />
    case 'stash_left':
      return <SackGlyph {...drawn} />
    case 'item_revealed':
      return <Eye {...line} />
    case 'item_removed':
    case 'kit_undone':
      return <PackageMinus {...line} />
    case 'gold_changed':
      return <CoinsGlyph {...drawn} />
    case 'trade_invited':
    case 'trade_ended':
      return <ArrowLeftRight {...line} />
    case 'proposal_decided':
    case 'order_decided':
      return row.payload.status === 'rejected' ? <CircleX {...line} /> : <CircleCheck {...line} />
    case 'quest_revealed':
    case 'quest_changed':
      return <ScrollGlyph {...drawn} />
    case 'shop_opened':
      return <ShopGlyph {...drawn} />
    case 'chronicle_revealed':
      return <OpenBookGlyph {...drawn} />
    case 'level_available':
      return <ArrowUp {...line} />
    case 'rest_resolved':
      return <BedGlyph {...drawn} />
  }
}

/**
 * The thing a row is about, to be painted. What was left in the stash comes with its row; what was given
 * is in the satchel, when this device has read it already: the tray asks for nothing more.
 */
function useRowThing(row: NewsRow, campaignId: string) {
  const { state } = useAuth()
  const satchel = useQuery({
    ...inventoryQuery(state.user?.id ?? '', campaignId, row.character_id ?? ''),
    enabled: false,
  })
  const path = row.subject?.picture_path ?? null
  if (row.kind === 'stash_left') return row.subject?.things[0] ?? null
  if (!['item_received', 'item_revealed', 'proposal_decided'].includes(row.kind)) return null
  const id =
    row.kind === 'item_received'
      ? deliveryLeft(row).items[0]?.definition_id
      : row.kind === 'item_revealed'
        ? satchel.data?.stacks.find((stack) => stack.id === row.subject_id)?.definition_id
        : null
  const definition = satchel.data?.definitions.find((entry) => entry.id === id)
  if (path) return { icon: 'package', category: 'gear' as const, basic_key: null, image_path: path }
  return definition ?? null
}

/**
 * One line of the tray (N8: touching it opens the thing and closes the tray). Unseen rows keep a
 * dot of the mark for this opening only; undone rows stay, struck through, with "Deshecho".
 */
export function NewsRowLink({
  row,
  campaignId,
  unseen,
  now,
  showCharacter,
  onOpen,
}: {
  row: NewsRow
  campaignId: string
  unseen: boolean
  now: number
  showCharacter: boolean
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const { say, options, language } = useNewsText()
  const lines = newsLines(row, options)
  const thing = useRowThing(row, campaignId)
  const title = say(lines.title)
  const detail = say(lines.detail)
  const parts = [
    lines.undone && { text: t('news.tray.undone'), strong: true },
    detail && { text: detail },
    row.away && { text: say(awayWhen(row.created_at, now, language)) },
    lines.note && { text: say(lines.note), strong: true },
    showCharacter &&
      row.character_name && { text: t('news.tray.forCharacter', { name: row.character_name }) },
  ].filter((part): part is { text: string; strong?: boolean } => !!part)
  return (
    <li
      className="rows-line nw-entry"
      data-news-row={row.id}
      data-new={unseen || undefined}
      data-undone={lines.undone || undefined}
    >
      <Link className="rows-press nw-row" to={newsRoute(campaignId, row)} onClick={onOpen}>
        <span className="rows-face nw-face-of" data-family={newsFamily(row)} aria-hidden="true">
          {thing ? <ItemThing item={thing} size={40} /> : <KindGlyph row={row} />}
        </span>
        <span className="rows-words nw-text">
          <span className="rows-name nw-title user-copy">
            {lines.undone ? <s>{title}</s> : title}
          </span>
          {parts.length > 0 && (
            <span className="rows-note nw-detail user-copy">
              {parts.map((part, index) => (
                <span key={index} className={part.strong ? 'nw-undone' : undefined}>
                  {index > 0 && ' · '}
                  {part.text}
                </span>
              ))}
            </span>
          )}
        </span>
        <span className="nw-time tabular">
          <time dateTime={row.updated_at}>{rowTime(row.updated_at, now, language)}</time>
          {unseen && (
            <>
              <span className="nw-dot" aria-hidden="true" />
              <span className="visually-hidden">{t('news.tray.unseen')}</span>
            </>
          )}
        </span>
      </Link>
    </li>
  )
}
