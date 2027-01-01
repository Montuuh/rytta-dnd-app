import { ArrowDown, ArrowUp, Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@mantine/core'
import type { Purse } from '../domain/engine'
import type { Finding } from '../domain/findings'
import { PartyFace } from '@/features/characters'
import { useCampaignPortraits } from '@/features/inventory'
import { formatNumber } from './format'
import { ceilPower, floorPower, logAxis } from './scale'
import { useFindingText } from './use-finding-text'

/**
 * Each purse on its band (hand-built, after the inventory Balanza: a track with a role="meter",
 * a notch for the target and a round token). The scale is logarithmic so 240 gp and 9,000 gp share
 * a line; the band is shaded between its edges; a token outside the band is a diamond and the
 * status is always written ("Above: 2.4 times what is expected"), so colour is never the only signal.
 */
export function PurseBands({
  campaignId,
  purses,
  stash,
  level,
  findings,
  onAccept,
}: {
  campaignId: string
  purses: Purse[]
  /** RYT-265: the group's stash is nobody's purse: its worth, with no band and no verdict. */
  stash: { gold: number; things: number }
  level: number
  /** The findings about one purse (D1, D2 on wealth): told on its row, not as slips. */
  findings: Finding[]
  onAccept: (finding: Finding, trigger: HTMLElement) => void
}) {
  const { t, i18n } = useTranslation()
  const { gp, text } = useFindingText()
  const portraits = useCampaignPortraits(campaignId)
  const first = purses[0]!
  // Rounded apart, so the sum is the one the reader can make.
  const stashGold = Math.round(stash.gold)
  const stashThings = Math.round(stash.things)
  const min = floorPower(
    Math.min(first.lowGp / 2, ...purses.filter((p) => p.wealthGp > 0).map((p) => p.wealthGp)),
  )
  const max = ceilPower(Math.max(first.highGp * 2, ...purses.map((p) => p.wealthGp)))
  const at = logAxis(Math.max(1, min), Math.max(10, max))
  const status = (purse: Purse) =>
    purse.status === 'in'
      ? t('economy.purse.in')
      : purse.status === 'above'
        ? t('economy.purse.above', {
            times: formatNumber(purse.times, i18n.language, 1),
          })
        : t('economy.purse.below', { percent: Math.max(1, Math.round(purse.times * 100)) })
  return (
    <div className="tr-purses">
      <ul className="tr-purse-list">
        {purses.map((purse) => {
          const word = status(purse)
          // D1 (the status line's own sentence) first, then D2.
          const own = findings
            .filter((finding) => finding.subject.split('|')[0] === `char:${purse.id}`)
            .sort((a, b) => a.rule.localeCompare(b.rule))
          const StatusIcon =
            purse.status === 'above' ? ArrowUp : purse.status === 'below' ? ArrowDown : Check
          return (
            <li
              key={purse.id}
              className="tr-purse"
              data-status={purse.status}
              data-absent={purse.absent || undefined}
            >
              <div className="tr-purse-head">
                <span aria-hidden="true">
                  <PartyFace
                    campaignId={campaignId}
                    characterId={purse.id}
                    name={purse.name}
                    path={portraits.get(purse.id)}
                    size={32}
                  />
                </span>
                <span className="tr-purse-name user-copy">
                  {purse.absent ? t('economy.purse.absent', { name: purse.name }) : purse.name}
                </span>
                <span className="tr-purse-gold tabular">{gp(Math.round(purse.wealthGp))}</span>
              </div>
              <div
                className="eco-bed"
                role="meter"
                aria-label={t('economy.purse.name', { name: purse.name })}
                aria-valuemin={Math.max(1, min)}
                aria-valuemax={Math.max(10, max)}
                aria-valuenow={Math.min(Math.max(10, max), Math.max(1, purse.wealthGp))}
                aria-valuetext={t('economy.purse.value', {
                  gold: gp(Math.round(purse.wealthGp)),
                  status: word,
                  low: gp(Math.round(purse.lowGp)),
                  high: gp(Math.round(purse.highGp)),
                })}
              >
                <span
                  className="eco-bed-band"
                  style={{
                    left: `${at(purse.lowGp)}%`,
                    width: `${at(purse.highGp) - at(purse.lowGp)}%`,
                  }}
                />
                <span className="eco-bed-target" style={{ left: `${at(purse.targetGp)}%` }} />
                <span
                  className="eco-bed-token"
                  style={{ left: `${at(Math.max(1, purse.wealthGp))}%` }}
                />
              </div>
              <p className="tr-purse-status">
                <StatusIcon size={14} aria-hidden="true" />
                {word}
              </p>
              {own.map((finding) => {
                const words = text(finding)
                return (
                  <article
                    key={finding.key}
                    aria-label={words.headline}
                    className="tr-purse-fix"
                    data-key={finding.key}
                    data-severity={finding.severity}
                  >
                    <p className="tr-purse-headline user-copy">{words.headline}</p>
                    {finding.rule === 'D2' && (
                      <p className="tr-purse-sentence tr-purse-evidence user-copy tabular">
                        {words.evidence}
                      </p>
                    )}
                    <p className="tr-purse-sentence user-copy">
                      <strong>{t('economy.slip.fix')}.</strong> {words.fix}
                    </p>
                    {finding.changed && (
                      <p className="tr-slip-changed" role="note">
                        {t('economy.slip.changed')}
                      </p>
                    )}
                    <div className="tr-slip-actions">
                      <Button
                        variant="subtle"
                        aria-label={t(
                          finding.changed
                            ? 'economy.slip.intendedAgainAria'
                            : 'economy.slip.intendedAria',
                          { headline: words.headline },
                        )}
                        onClick={(event) => onAccept(finding, event.currentTarget)}
                      >
                        {t(
                          finding.changed ? 'economy.slip.intendedAgain' : 'economy.slip.intended',
                        )}
                      </Button>
                    </div>
                  </article>
                )
              })}
            </li>
          )
        })}
      </ul>
      <div className="tr-axis" aria-hidden="true">
        <span style={{ left: `${at(first.lowGp)}%` }}>
          {formatNumber(Math.round(first.lowGp), i18n.language, 0)}
        </span>
        <span style={{ left: `${at(first.highGp)}%` }}>
          {formatNumber(Math.round(first.highGp), i18n.language, 0)}
        </span>
      </div>
      <p className="eco-quiet tabular">
        {t('economy.purses.band', {
          level,
          low: gp(Math.round(first.lowGp)),
          high: gp(Math.round(first.highGp)),
        })}
      </p>
      {stashGold + stashThings > 0 && (
        <p className="tr-purse-stash">
          <span className="tr-purse-name">{t('stash.title')}</span>
          <span className="tr-purse-gold tabular">{gp(stashGold + stashThings)}</span>
          {stashThings > 0 && (
            <span className="tr-purse-holds tabular">
              {t('economy.purse.stashHolds', { gold: gp(stashGold), things: gp(stashThings) })}
            </span>
          )}
        </p>
      )}
    </div>
  )
}
