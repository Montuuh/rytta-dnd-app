import { useTranslation } from 'react-i18next'
import { Scale } from 'lucide-react'
import { useAuth } from '@/features/auth'
import { config } from '@/shared/lib/config'
import { useTreasuryAnalysis } from '../../api'
import {
  impliedRarity,
  isMagic,
  rarityBand,
  rarityRank,
  referencePrice,
} from '../../domain/reference'
import { subjectIds } from '../../domain/fixes'
import { FixAction } from './fix-action'
import { useFixText } from './use-fix-text'
import './fix.css'

/**
 * RYT-209: the storeroom item pane's Treasury lines: the reference price and where it comes from,
 * whether the bonuses fit the rarity, whether the value sits inside the rarity's band, and a Fix
 * for each open finding of the item. DM only: the snapshot refuses everyone else, and a failed or
 * empty read draws nothing.
 */
export function ItemReference({
  campaignId,
  definitionId,
}: {
  campaignId: string
  definitionId: string
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const { query, analysis } = useTreasuryAnalysis(
    campaignId,
    !!state.user && config.VITE_DATA_MODE === 'supabase',
  )
  const words = useFixText()
  const snapshot = query.data
  const definition = snapshot?.definitions.find((entry) => entry.id === definitionId)
  if (!snapshot || !analysis || !definition || definition.archived) return null

  const reference = referencePrice(definition, snapshot.charter, snapshot.pack_bases)
  const magic = isMagic(definition)
  const implied = impliedRarity(definition)
  const rarityLower = words.lower(words.rarity(definition.rarity))
  const baseText =
    reference.baseGp !== undefined
      ? t('economy.baseText', { baseGp: words.gp(reference.baseGp) })
      : ''
  const source =
    reference.source === 'rarity' && reference.consumable
      ? t('fix.item.source.consumable', { rarityLower, baseText })
      : reference.source === 'rarity'
        ? t('fix.item.source.rarity', { rarityLower, baseText })
        : reference.source === 'none'
          ? ''
          : t(`fix.item.source.${reference.source}`, { rarityLower, baseText })

  const lines: string[] = []
  if (implied && rarityRank(implied) > rarityRank(definition.rarity))
    lines.push(
      t('fix.item.rarity.implied', {
        impliedLower: words.lower(words.rarity(implied)),
        rarityLower,
      }),
    )
  else if (implied) lines.push(t('fix.item.rarity.fits', { rarityLower }))
  if (magic && definition.rarity !== 'artifact') {
    const band = rarityBand(definition.rarity, definition)
    const value = definition.value_gp ?? 0
    lines.push(
      value <= 0
        ? t('fix.item.band.none')
        : t(
            value < band.low || value > band.high
              ? 'fix.item.band.outside'
              : 'fix.item.band.within',
            {
              valueGp: words.gp(value),
              rarityLower,
              lowGp: words.gp(Math.round(band.low)),
              highGp: words.gp(Math.round(band.high)),
            },
          ),
    )
  }

  const own = analysis.open.filter((finding) =>
    subjectIds(finding.subject).item.includes(definitionId),
  )
  if (source === '' && lines.length === 0 && own.length === 0) return null
  const heading = `fx-ref-${definitionId}`
  return (
    <section className="fx-reference" aria-labelledby={heading}>
      <h3 id={heading} tabIndex={-1} className="fx-reference-title">
        <Scale size={16} aria-hidden="true" />
        {t('fix.item.title')}
      </h3>
      {source !== '' && (
        <p className="fx-reference-main">
          {reference.gp === null ? source : t('fix.item.line', { refGp: words.gp(reference.gp) })}
        </p>
      )}
      {source !== '' && reference.gp !== null && <p className="fx-reference-line">{source}</p>}
      {lines.map((line) => (
        <p key={line} className="fx-reference-line">
          {line}
        </p>
      ))}
      {own.map((finding) => (
        <div key={finding.key} className="fx-reference-fix">
          <FixAction
            campaignId={campaignId}
            finding={finding}
            onApplied={() => document.getElementById(heading)?.focus()}
          />
        </div>
      ))}
    </section>
  )
}
