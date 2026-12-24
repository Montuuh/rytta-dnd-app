import {
  ArrowLeftRight,
  ArrowUp,
  BookOpen,
  CircleCheck,
  CircleX,
  Coins,
  Map as MapIcon,
  Moon,
  PackageMinus,
  Store,
  Sword,
} from 'lucide-react'
import { SackIcon } from '@/shared/ui/sack-icon'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ItemIcon } from '@/features/inventory'
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/shared/ui/kit/item'
import { newsFamily, type NewsRow } from '../domain/news'
import { newsRoute } from '../domain/route'
import { awayWhen, newsLines, rowTime } from '../domain/text'
import { useNewsText } from './use-news-text'

const glyph = { size: 16, strokeWidth: 1.8 }

/** The glyph of a row: what kind of thing reached the Player, never its only cue. */
function KindGlyph({ row }: { row: NewsRow }) {
  switch (row.kind) {
    case 'item_received':
      return <Sword {...glyph} />
    case 'stash_left':
      return <SackIcon {...glyph} />
    case 'item_removed':
    case 'kit_undone':
      return <PackageMinus {...glyph} />
    case 'gold_changed':
      return <Coins {...glyph} />
    case 'trade_invited':
    case 'trade_ended':
      return <ArrowLeftRight {...glyph} />
    case 'proposal_decided':
    case 'order_decided':
      return row.payload.status === 'rejected' ? <CircleX {...glyph} /> : <CircleCheck {...glyph} />
    case 'quest_revealed':
    case 'quest_changed':
      return <MapIcon {...glyph} />
    case 'shop_opened':
      return <Store {...glyph} />
    case 'chronicle_revealed':
      return <BookOpen {...glyph} />
    case 'level_available':
      return <ArrowUp {...glyph} />
    case 'rest_resolved':
      return <Moon {...glyph} />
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
