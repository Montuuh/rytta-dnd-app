import { useTranslation } from 'react-i18next'
import type { Finding, Params } from '../domain/findings'
import { formatGold, formatNumber } from './format'

export type FindingText = {
  kind: string
  headline: string
  evidence: string
  fix: string
  alt: string | null
}

/** A signed percentage as the table writes it: −50, +10, 0. */
const signed = (value: number) =>
  value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : '0'

/** Words every rule's sentences. Amounts (`…Gp`) are money in the reader's locale; names pass through. */
export function useFindingText() {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const gp = (value: number) =>
    t('economy.gp', { value: formatGold(value, language) }).replace(/ (po|gp)$/, ' $1')
  const rarity = (key: string) => t(`inventory.rarity.${key}` as 'inventory.rarity.common')
  // Keys are built from the rule's TextId (every combination exists in both catalogues); the
  // count-based plural of H1 needs the untyped call.
  const dynamic = t as unknown as (key: string, options: Record<string, unknown>) => string
  const lower = (value: string) => value.toLocaleLowerCase(language)

  const params = (finding: Finding): Record<string, string | number> => {
    const raw: Params = finding.params
    const out: Record<string, string | number> = {}
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === 'number' && key.endsWith('Gp')) out[key] = gp(value)
      else if (typeof value === 'number' && key === 'modifier') out[key] = signed(value)
      else if (typeof value === 'number' && !Number.isInteger(value) && key !== 'count')
        out[key] = formatNumber(value, language)
      else out[key] = value
    }
    for (const key of ['rarity', 'impliedRarity'] as const) {
      const value = raw[key]
      if (typeof value === 'string') {
        const word = rarity(value)
        out[key] = word
        out[key === 'rarity' ? 'rarityLower' : 'impliedLower'] = lower(word)
        const noun = t(`economy.rarityNoun.${value}` as 'economy.rarityNoun.common')
        out[key === 'rarity' ? 'rarityNoun' : 'impliedNoun'] = noun
        if (key === 'rarity')
          out.rarityPlural = t(`economy.rarityPlural.${value}` as 'economy.rarityPlural.common')
      }
    }
    if (typeof raw.priceGp === 'number')
      out.priceText = raw.where
        ? t('economy.at', { price: gp(raw.priceGp), where: raw.where })
        : gp(raw.priceGp)
    if (typeof raw.baseGp === 'number')
      out.baseText = t('economy.baseText', { baseGp: gp(raw.baseGp) })
    else out.baseText = ''
    if (typeof raw.stock === 'number')
      out.stockText =
        raw.stock < 0
          ? t('economy.stock.unlimited')
          : typeof raw.maxGp === 'number'
            ? t('economy.stock.capped', { count: raw.stock, maxGp: gp(raw.maxGp) })
            : t('economy.stock.limited', { count: raw.stock })
    if (typeof raw.more === 'number')
      out.moreText = raw.more > 0 ? t('economy.andMore', { count: raw.more }) : ''
    return out
  }

  const kind = (finding: Finding) => {
    if (finding.class === 'money') return t(`economy.kind.money.${finding.exposure}`)
    if (finding.class === 'drift')
      return t(finding.severity === 'warning' ? 'economy.kind.driftFar' : 'economy.kind.drift')
    return t(`economy.kind.${finding.class}` as 'economy.kind.contradiction')
  }

  /** The words of one finding. The keys are typed per rule (see `TextId`). */
  const text = (finding: Finding): FindingText => {
    const values = params(finding)
    const base = `economy.f.${finding.text}`
    const say = (suffix: string) => dynamic(`${base}.${suffix}`, values)
    return {
      kind: kind(finding),
      headline: say('headline'),
      evidence: say('evidence'),
      fix: say('fix'),
      alt: finding.alt ? say('alt') : null,
    }
  }

  return { text, gp, rarity, language, number: (value: number) => formatNumber(value, language) }
}
