import { useId } from 'react'
import { Text, Title } from '@mantine/core'
import { ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Combatant, Encounter, SummaryRow } from '../domain/combat'
import { CombatantToken, Token } from './token'
import { BrokenHeartGlyph } from '@/shared/ui/glyphs/drawings/broken-heart'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { SkullGlyph } from '@/shared/ui/glyphs/drawings/skull'
import { LedgerFrame } from '@/shared/ui/ledger-frame'

const sides = ['party', 'ally', 'enemy'] as const
const stats = ['dealt', 'taken', 'healed'] as const
const amounts = { dealt: 'damage_dealt', taken: 'damage_taken', healed: 'healing' } as const
type Fate = 'standing' | 'downed' | 'defeated' | 'dead'

const fateOf = (row: SummaryRow): Fate =>
  row.defeated
    ? row.kind === 'character'
      ? 'dead'
      : 'defeated'
    : row.downed
      ? 'downed'
      : 'standing'

const FateIcon = ({ fate }: { fate: Fate }) => {
  const Icon = fate === 'standing' ? ShieldCheck : fate === 'downed' ? BrokenHeartGlyph : SkullGlyph
  return <Icon size={18} aria-hidden="true" />
}

/**
 * End-of-combat recap (RYT-042): the rounds fought, who hit hardest, then each side as a ledger of
 * damage dealt, taken and healed with each combatant's fate. Shown in the table view to Players
 * and the DM, and in the DM console. Players and the table receive only visible combatants.
 */
export function CombatSummary({
  encounter,
  combatants,
  large = false,
}: {
  encounter: Encounter
  /** The projection's combatants: their tokens sit beside the names (RYT-043). */
  combatants: readonly Combatant[]
  large?: boolean
}) {
  const { t } = useTranslation()
  // Both views may be mounted at once (DM): ids stay unique per summary.
  const baseId = useId()
  const summary = encounter.summary
  if (!summary) return null
  const byId = new Map(combatants.map((c) => [c.id, c]))
  const rows = summary.combatants.filter((row) => row.kind !== 'lair')
  const top = rows
    .filter((row) => row.side !== 'enemy' && row.damage_dealt > 0)
    .reduce<SummaryRow | null>(
      (best, row) => (!best || row.damage_dealt > best.damage_dealt ? row : best),
      null,
    )
  return (
    <section
      className={`combat-recap${large ? ' is-large' : ''}`}
      aria-labelledby={`${baseId}-title`}
    >
      <header className="combat-recap-head">
        {/* Focus lands here when the fight ends while a dialog was open (RYT-042 R2-2). */}
        <Title order={2} id={`${baseId}-title`} className="combat-recap-title" tabIndex={-1}>
          {t('combat.summary.title')}
        </Title>
        <p className="combat-recap-rounds">
          <span className="combat-recap-count">{summary.rounds}</span>
          <span>{t('combat.summary.roundsLabel', { count: summary.rounds })}</span>
        </p>
      </header>
      {top && (
        <p className="combat-recap-top">
          <CrossedSwordsGlyph size={22} aria-hidden="true" />
          <span>{t('combat.summary.top', { name: top.name, amount: top.damage_dealt })}</span>
        </p>
      )}
      {sides.map((side) => {
        const group = rows.filter((row) => row.side === side)
        if (group.length === 0) return null
        const label = t(`combat.summary.side.${side}`)
        return (
          <div key={side}>
            <Title order={3} className="combat-section-title">
              {label}
            </Title>
            <LedgerFrame label={label}>
              <table className="ledger">
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="visually-hidden">{t('combat.add.name')}</span>
                    </th>
                    {stats.map((stat) => (
                      <th key={stat} scope="col" className="ledger-num">
                        {t(`combat.summary.${stat}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {group.map((row) => {
                    const fate = fateOf(row)
                    const combatant = byId.get(row.combatant_id)
                    return (
                      <tr key={row.combatant_id} className={`is-${fate}`}>
                        <th scope="row" className="ledger-name">
                          <span className="combat-recap-who">
                            {/* RYT-126 J4-28: the same token as the order (image, emblem, shape). */}
                            {combatant ? (
                              <CombatantToken combatant={combatant} showActive={false} viewable />
                            ) : (
                              <Token
                                name={row.name}
                                side={side}
                                imageKind={row.kind === 'character' ? 'character' : 'creature'}
                                path={undefined}
                                defeated={fate === 'dead' || fate === 'defeated'}
                              />
                            )}
                            <span className="combat-recap-id">
                              <span className="combat-recap-name">{row.name}</span>{' '}
                              <span className="combat-recap-fate">
                                <FateIcon fate={fate} />
                                {t(`combat.summary.fate.${fate}`)}
                              </span>
                            </span>
                          </span>
                        </th>
                        {stats.map((stat) => {
                          const amount = row[amounts[stat]]
                          return (
                            <td
                              key={stat}
                              className={amount === 0 ? 'ledger-num' : 'ledger-num ledger-strong'}
                            >
                              {amount}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </LedgerFrame>
          </div>
        )
      })}
      <Text size="sm" c="dimmed">
        {t('combat.summary.attribution')}
      </Text>
    </section>
  )
}
