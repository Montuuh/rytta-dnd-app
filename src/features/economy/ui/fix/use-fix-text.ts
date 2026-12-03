import { useTranslation } from 'react-i18next'
import type { Change, ChangeValue, FixOption } from '../../domain/fixes'
import type { ListingMarkInfo } from '../../domain/marks'
import type { ProposalIssue } from '../../domain/proposals'
import { leadChange } from './lead-change'
import { useFindingText } from '../use-finding-text'

const signed = (value: number) =>
  value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : '0'

/** The words of marks, fixes and proposal checks: money in the reader's locale, rarity lower-cased. */
export function useFixText() {
  const { t, i18n } = useTranslation()
  const finding = useFindingText()
  const { gp, rarity } = finding
  const lower = (value: string) => value.toLocaleLowerCase(i18n.language)
  // Keys are built from rule and option ids; both catalogues carry every combination.
  const say = t as unknown as (key: string, options?: Record<string, unknown>) => string
  const plural = (key: string, count: number, options: Record<string, unknown>) =>
    say(key, { count, ...options })

  const value = (field: Change['field'], raw: ChangeValue) => {
    if (field === 'price' || field === 'value')
      return raw === null ? t('fix.value.none') : gp(Number(raw))
    if (field === 'stock') return raw === null ? t('fix.value.unlimited') : String(raw)
    if (field === 'resale') return t('fix.value.resale', { value: String(raw) })
    if (field === 'mode') return say(`fix.mode.${raw}`)
    if (field === 'rarity') return rarity(String(raw))
    return t('fix.value.modifier', { value: signed(Number(raw)) })
  }

  const mark = (info: ListingMarkInfo) => {
    const values: Record<string, string | number> = {}
    for (const [key, raw] of Object.entries(info.params)) {
      if (typeof raw === 'number' && key.endsWith('Gp')) values[key] = gp(raw)
      else if (key === 'rarity') values.rarityLower = lower(rarity(String(raw)))
      else values[key] = raw
    }
    return say(`fix.mark.${info.kind}`, values)
  }

  /** One sentence naming what a fix option does, from the first thing it changes. */
  const optionLabel = (option: FixOption, changes: Change[]) => {
    if (option.merge)
      return t('fix.option.merge', {
        source: option.merge.source.name,
        target: option.merge.target.name,
      })
    const first = leadChange(option.id, changes)
    if (!first) return ''
    const count = changes.length
    // Mid-sentence a rarity reads in lower case, as the marks do.
    const after =
      first.field === 'rarity'
        ? lower(rarity(String(first.after)))
        : value(first.field, first.after)
    const params = {
      subject: first.subject,
      where: first.where ?? '',
      after: first.field === 'resale' || first.field === 'modifier' ? String(first.after) : after,
    }
    if (first.field === 'modifier') params.after = signed(Number(first.after))
    const listings = changes.filter((change) => change.kind === 'listing')
    if (option.id === 'value' && listings.length === 1 && changes.some((c) => c.kind === 'item'))
      return say('fix.option.valueListing', { ...params, where: listings[0]!.where ?? '' })
    if (option.id === 'align' || option.id === 'value')
      return plural(`fix.option.${option.id}`, count, params)
    return say(`fix.option.${option.id}`, params)
  }

  const issue = (entry: ProposalIssue) => {
    if (entry.kind === 'allotment')
      return say('fix.proposal.allotment', {
        count: entry.added,
        added: entry.added,
        held: entry.count,
        due: entry.due,
        level: entry.level,
        rarityLower: lower(rarity(entry.rarity)),
        rarityPlural: say(`economy.rarityPlural.${entry.rarity}`),
      })
    const rarityLower = lower(rarity(entry.rarity))
    if (entry.kind === 'tier')
      return say('fix.proposal.tier', { item: entry.item, level: entry.level, rarityLower })
    return say(entry.high ? 'fix.proposal.band.high' : 'fix.proposal.band.low', {
      item: entry.item,
      priceGp: gp(entry.priceGp),
      refGp: gp(entry.refGp),
      rarityLower,
    })
  }

  return { ...finding, value, mark, optionLabel, issue, lower, signed, say }
}
