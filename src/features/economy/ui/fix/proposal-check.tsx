import { useMemo } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTreasuryAnalysis } from '../../api'
import { checkLoot, checkStock } from '../../domain/proposals'
import type { TableProposal } from '@/shared/ui/ai-tools-context'
import { useTreasury } from '@/shared/ui/treasury-context'
import { useFixText } from './use-fix-text'
import './fix.css'

/**
 * RYT-209: what a Forge stock or loot proposal breaks in the charter, as quiet warn-toned lines
 * (icon and words, no box) before "Use": three rare items at level 4, a price outside its rarity,
 * an item far above the tier. Read-only; a proposal with nothing to flag, or any other kind,
 * draws nothing.
 */
export function ProposalCheck({
  proposal,
}: {
  proposal: TableProposal
  /** The shop the stock is for; the checks read the whole campaign either way. */
  shopId?: string
}) {
  const treasury = useTreasury()
  const { query } = useTreasuryAnalysis(treasury?.campaignId ?? '', !!treasury)
  const { t } = useTranslation()
  const words = useFixText()
  const issues = useMemo(() => {
    if (!query.data) return []
    if (proposal.kind === 'shop') return checkStock(query.data, proposal.itemIds)
    if (proposal.kind === 'loot') return checkLoot(query.data, proposal.items)
    return []
  }, [query.data, proposal])
  if (issues.length === 0) return null
  return (
    <div
      role="note"
      aria-label={t('fix.proposal.title', { count: issues.length })}
      className="fx-proposal-check"
    >
      {issues.map((issue, index) => (
        <p key={index} className="fx-hint" data-tone="warn">
          <TriangleAlert size={16} aria-hidden="true" />
          <span className="user-copy">{words.issue(issue)}</span>
        </p>
      ))}
    </div>
  )
}
