import { Scale, TriangleAlert } from 'lucide-react'
import { useTreasuryAnalysis } from '../../api'
import { listingMarks, type MarkKind } from '../../domain/marks'
import { listingMarkId, useTreasury } from '@/shared/ui/treasury-context'
import { FixAction } from './fix-action'
import { useFixText } from './use-fix-text'
import './fix.css'

const money = (kind: MarkKind) => kind === 'M1' || kind === 'M2' || kind === 'M3'

/**
 * RYT-209: the quiet words beside a listing's price when an open finding touches it. Plain text
 * inside the row's toggle button, so the row's name stays "item, stock, price" and the mark is its
 * description (`aria-describedby`). It renders an empty hidden span when nothing touches the listing.
 */
export function ListingMark({ listingId }: { listingId: string }) {
  const treasury = useTreasury()
  const { query, analysis } = useTreasuryAnalysis(treasury?.campaignId ?? '', !!treasury)
  const words = useFixText()
  const first =
    query.data && analysis ? (listingMarks(query.data, analysis, listingId)[0] ?? null) : null
  if (!first) return <span id={listingMarkId(listingId)} hidden />
  const Icon = money(first.kind) ? TriangleAlert : Scale
  return (
    <span id={listingMarkId(listingId)} className="fx-mark" data-tone="warn" aria-hidden="true">
      <Icon size={14} aria-hidden="true" />
      <span className="user-copy">{words.mark(first)}</span>
    </span>
  )
}

/**
 * In the open editor: each finding that touches the listing, in words with its evidence, and the
 * one-tap fix. Nothing is drawn for a listing no finding touches.
 */
export function ListingFix({ listingId, onFixed }: { listingId: string; onFixed?: () => void }) {
  const treasury = useTreasury()
  const { query, analysis } = useTreasuryAnalysis(treasury?.campaignId ?? '', !!treasury)
  const words = useFixText()
  if (!treasury || !query.data || !analysis) return null
  const marks = listingMarks(query.data, analysis, listingId)
  if (marks.length === 0) return null
  return (
    <div className="fx-notes">
      {marks.map((mark) => {
        const Icon = money(mark.kind) ? TriangleAlert : Scale
        const sentence = words.mark(mark)
        return (
          <div key={mark.finding.key} className="fx-note" data-tone="warn">
            <p className="fx-note-text">
              <Icon size={16} aria-hidden="true" />
              <span className="user-copy">{sentence}</span>
            </p>
            <p className="fx-note-evidence user-copy">{words.text(mark.finding).evidence}</p>
            <FixAction
              campaignId={treasury.campaignId}
              finding={mark.finding}
              what={sentence}
              onApplied={onFixed}
            />
          </div>
        )
      })}
    </div>
  )
}
