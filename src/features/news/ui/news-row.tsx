import { ArrowLeftRight, ArrowUp, CircleCheck, CircleX, PackageMinus } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ItemIcon } from '@/features/inventory'
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/shared/ui/kit/item'
import { newsFamily, type NewsRow } from '../domain/news'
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

const glyph = { size: 16, strokeWidth: 1.8 }
/** A silhouette is smaller inside its square than a line icon. */
const thing = { size: 18 }

/** The glyph of a row: what kind of thing reached the Player, never its only cue. */
function KindGlyph({ row }: { row: NewsRow }) {
  switch (row.kind) {
    case 'item_received':
      return <ChestGlyph {...thing} />
    case 'stash_left':
      return <SackGlyph {...thing} />
    case 'item_removed':
    case 'kit_undone':
      return <PackageMinus {...glyph} />
    case 'gold_changed':
      return <CoinsGlyph {...thing} />
    case 'trade_invited':
    case 'trade_ended':
      return <ArrowLeftRight {...glyph} />
    case 'proposal_decided':
    case 'order_decided':
      return row.payload.status === 'rejected' ? <CircleX {...glyph} /> : <CircleCheck {...glyph} />
    case 'quest_revealed':
    case 'quest_changed':
      return <ScrollGlyph {...thing} />
    case 'shop_opened':
      return <ShopGlyph {...thing} />
    case 'chronicle_revealed':
      return <OpenBookGlyph {...thing} />
    case 'level_available':
      return <ArrowUp {...glyph} />
    case 'rest_resolved':
      return <BedGlyph {...thing} />
  }
}

/**
 * One line of the tray (N8: touching it opens the thing and closes the tray). Unseen rows keep a
 * quiet gold mark for this opening only; undone rows stay, struck through, with "Deshecho".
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
  const picture =
    (row.kind === 'item_received' ||
      row.kind === 'stash_left' ||
      row.kind === 'proposal_decided') &&
    row.subject?.picture_path
      ? row.subject.picture_path
      : null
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
      className="nw-entry"
      data-news-row={row.id}
      data-new={unseen || undefined}
      data-undone={lines.undone || undefined}
    >
      <Item className="nw-row" render={<Link to={newsRoute(campaignId, row)} onClick={onOpen} />}>
        <ItemMedia className="nw-chip" data-family={newsFamily(row)} aria-hidden="true">
          {picture ? (
            <ItemIcon icon="" imagePath={picture} size={28} frame="nw-thumb" />
          ) : (
            <KindGlyph row={row} />
          )}
        </ItemMedia>
        <ItemContent className="nw-text">
          <ItemTitle className="nw-title user-copy">
            {lines.undone ? <s>{title}</s> : title}
          </ItemTitle>
          {parts.length > 0 && (
            <ItemDescription className="nw-detail user-copy">
              {parts.map((part, index) => (
                <span key={index} className={part.strong ? 'nw-undone' : undefined}>
                  {index > 0 && ' · '}
                  {part.text}
                </span>
              ))}
            </ItemDescription>
          )}
        </ItemContent>
        <span className="nw-time tabular">
          <time dateTime={row.updated_at}>{rowTime(row.updated_at, now, language)}</time>
          {unseen && (
            <>
              <span className="nw-dot" aria-hidden="true" />
              <span className="visually-hidden">{t('news.tray.unseen')}</span>
            </>
          )}
        </span>
      </Item>
    </li>
  )
}
