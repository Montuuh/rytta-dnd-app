import type { GlossaryCategory, GlossaryEntry } from '../domain/catalog'

export const glossaryTabs = [
  'all',
  'condition',
  'action',
  'rule',
  'spell',
  'feature',
  'homebrew',
] as const
export type GlossaryTab = (typeof glossaryTabs)[number]
export const isGlossaryTab = (value: string | null): value is GlossaryTab =>
  (glossaryTabs as readonly string[]).includes(value ?? '')

/** "Rules" gathers the reference vocabulary: rules, areas, hazards, abilities, skills, weapons. */
const ruleFamily = new Set<GlossaryCategory>([
  'rule',
  'area',
  'attitude',
  'hazard',
  'ability',
  'skill',
  'damage',
  'property',
  'mastery',
])

export function inTab(entry: GlossaryEntry, tab: GlossaryTab) {
  if (tab === 'all') return true
  if (tab === 'homebrew') return entry.source === 'homebrew'
  if (entry.source === 'homebrew')
    return entry.category === tab || (tab === 'rule' && ruleFamily.has(entry.category))
  if (tab === 'rule') return ruleFamily.has(entry.category)
  return entry.category === tab
}

/** A shorter list is a few flicks long: letters would only push its entries down the screen. */
const lettersFrom = 40
export const needsLetters = (entries: number) => entries >= lettersFrom

/** Entries people look for first, by category; one a campaign does not offer gives way to another. */
const knownExamples: Partial<Record<GlossaryTab, string[]>> = {
  condition: ['condition.grappled', 'condition.prone', 'condition.poisoned'],
  action: ['action.attack', 'action.dodge', 'action.disengage'],
  rule: ['rule.cover', 'rule.short-rest', 'rule.concentration'],
  spell: ['spell.fireball', 'spell.shield', 'spell.light'],
  feature: ['feature.barbarian-rage', 'feature.rogue-sneak-attack', 'feature.fighter-second-wind'],
}

export type CategorySummary = {
  key: Exclude<GlossaryTab, 'all'>
  count: number
  examples: string[]
}

/** The categories that hold something, plus an empty homebrew one for whoever may write in it. */
export function categoriesOf(
  entries: readonly GlossaryEntry[],
  canWrite: boolean,
): CategorySummary[] {
  return glossaryTabs.flatMap((key) => {
    if (key === 'all') return []
    const held = entries.filter((entry) => inTab(entry, key))
    if (held.length === 0 && !(key === 'homebrew' && canWrite)) return []
    const known = (knownExamples[key] ?? []).flatMap(
      (id) => held.find((entry) => entry.id === id) ?? [],
    )
    const examples = [...new Set([...known, ...held])].slice(0, 3).map((entry) => entry.name)
    return [{ key, count: held.length, examples }]
  })
}
