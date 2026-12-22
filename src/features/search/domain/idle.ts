import type { PartyMember } from '@/features/characters'
import type { Combatant, Encounter } from '@/features/combat'
import { categoriesOf, type Catalog, type CategorySummary } from '@/features/glossary'
import type { SearchEntryOf, SearchRole } from './types'

/** The six actions a turn uses most, in the order they are drawn. */
const commonActions = ['attack', 'help', 'dash', 'disengage', 'dodge', 'hide'].map(
  (key) => `action.${key}`,
)
const recentRows = 5
const knownRules = [
  ...['condition.grappled', 'condition.prone', 'action.dodge'],
  ...['rule.cover', 'rule.short-rest', 'rule.concentration'],
]

type Affected = { conditions?: readonly string[] | null; exhaustion?: number | null }

export type IdleFacts = {
  role: SearchRole
  /** The DM in Player view: that Player's moment, and none of the DM's own searches. */
  preview: { characterId: string | null } | null
  /** The modules open to Players. */
  modules: readonly string[]
  party: readonly (Pick<PartyMember, 'id' | 'is_own' | 'is_assigned'> & Affected)[] | null
  /** The running fight as this reader sees it (`previewAsPlayer` in Player view). */
  combat: {
    encounter: Pick<Encounter, 'status'> | null
    combatants: readonly (Pick<Combatant, 'name' | 'is_active' | 'is_own'> & Affected)[]
  } | null
  /** Null until the rules index loads. */
  catalog: Pick<Catalog, 'entries' | 'byId'> | null
  bodiesReady: boolean
  recents: readonly string[]
  /** The DM's panels and actions. */
  go: readonly SearchEntryOf<'go'>[]
  offline: boolean
  /** The glossary page, or null when this reader has none. */
  pagePath: string | null
}

/** A condition to open: the first one is readable where it stands, the rest are one line each. */
export type IdleCondition = { id: string; name: string; level: number | null; readable: boolean }
export type IdleSection =
  | { kind: 'affects'; conditions: IdleCondition[] }
  | { kind: 'acting'; name: string; conditions: IdleCondition[] }
  /** Glossary ids. When `all` holds more than `shown`, a last row unfolds them. */
  | { kind: 'turn'; shown: string[]; all: string[] }
  | { kind: 'recent'; queries: string[] }
  | { kind: 'go'; entries: readonly SearchEntryOf<'go'>[] }
  /** The categories of the glossary page. */
  | { kind: 'browse'; categories: CategorySummary['key'][] }
  /** Rules many look for, by glossary id: for whoever has no glossary page. */
  | { kind: 'known'; ids: string[] }
export type IdleSearch = {
  sections: IdleSection[]
  /** What to offer when there is nothing else, so the search never opens empty. */
  otherwise: IdleSection | null
  offline: boolean
  explore: boolean
}

function conditionsOf(who: Affected | undefined, facts: IdleFacts): IdleCondition[] {
  const { catalog, bodiesReady } = facts
  if (!who || !catalog) return []
  const exhaustion = who.exhaustion ?? 0
  const suffered: { id: string; level: number | null }[] = [
    ...(who.conditions ?? []).map((key) => ({ id: `condition.${key}`, level: null })),
    ...(exhaustion > 0 ? [{ id: 'condition.exhaustion', level: exhaustion }] : []),
  ]
  return suffered
    .flatMap(({ id, level }) => {
      // By id: a condition the campaign no longer lists still has to be read by who suffers it.
      const name = catalog.byId.get(id)?.name
      return name ? [{ id, name, level }] : []
    })
    .map((condition, at) => ({ ...condition, readable: at === 0 && bodiesReady }))
}

/** The reader's own character, or the one whose Player the DM previews (none in the generic view). */
function ownRow({ party, preview }: IdleFacts) {
  if (preview) return party?.find((member) => member.id === preview.characterId)
  return (
    party?.find((member) => member.is_own && member.is_assigned) ??
    party?.find((member) => member.is_own)
  )
}

function turnActions(catalog: IdleFacts['catalog']): IdleSection[] {
  const all = (catalog?.entries ?? [])
    .filter((entry) => entry.category === 'action')
    .map((entry) => entry.id)
  const common = commonActions.filter((id) => all.includes(id))
  const shown = common.length > 0 ? common : all.slice(0, commonActions.length)
  return shown.length > 0 ? [{ kind: 'turn', shown, all }] : []
}

function somewhereToStart({ catalog, pagePath }: IdleFacts): IdleSection | null {
  if (!catalog) return null
  if (pagePath !== null) {
    const categories = categoriesOf(catalog.entries, false).map(({ key }) => key)
    return categories.length > 0 ? { kind: 'browse', categories } : null
  }
  const listed = new Set(catalog.entries.map(({ id }) => id))
  const ids = knownRules.filter((id) => listed.has(id))
  return ids.length > 0 ? { kind: 'known', ids } : null
}

/** RYT-257: what the search offers before anything is typed (owner decisions G5 and S2). */
export function idleSearch(facts: IdleFacts): IdleSearch {
  const queries = facts.preview ? [] : facts.recents.slice(0, recentRows)
  const recent: IdleSection[] = queries.length > 0 ? [{ kind: 'recent', queries }] : []
  // The server does not gate the fight by its module, so a Player's search does.
  const served = facts.role === 'dm' || facts.modules.includes('combat')
  const running = served && facts.combat?.encounter?.status === 'active'
  const acting = running
    ? facts.combat?.combatants.find((combatant) => combatant.is_active)
    : undefined

  const sections: IdleSection[] = []
  if (facts.role === 'dm') {
    const conditions = conditionsOf(acting, facts)
    sections.push(...recent)
    if (acting && conditions.length > 0)
      sections.push({ kind: 'acting', name: acting.name, conditions })
    if (facts.go.length > 0) sections.push({ kind: 'go', entries: facts.go })
  } else {
    const conditions = conditionsOf(ownRow(facts), facts)
    if (conditions.length > 0) sections.push({ kind: 'affects', conditions })
    if (acting?.is_own) sections.push(...turnActions(facts.catalog))
    sections.push(...recent)
  }
  return {
    sections,
    otherwise: somewhereToStart(facts),
    offline: facts.offline,
    explore: facts.pagePath !== null,
  }
}
