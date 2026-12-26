import type { CampaignModuleKey } from './campaign'

/** RYT-246: the Player modules that have shipped, in navigation order (ui/module-catalog.ts lists
 * the same eight; a test keeps the two equal). Planned modules are not part of any preset. */
export const shippedModuleKeys = [
  'party',
  'inventory',
  'shops',
  'quests',
  'chronicles',
  'combat',
  'tabletop',
  'glossary',
] as const satisfies readonly CampaignModuleKey[]

export type ShippedModuleKey = (typeof shippedModuleKeys)[number]

/** What the DM picks for a table: every shipped module, the three for a first session, or their own. */
export type ModulePreset = 'full' | 'essential' | 'custom'

/** The two presets that name a fixed set; `custom` is whatever the switches say. */
export const modulePresets = {
  full: shippedModuleKeys,
  essential: ['party', 'inventory', 'combat'],
} as const satisfies Record<'full' | 'essential', readonly ShippedModuleKey[]>

/** The modules a preset turns on, in navigation order. Custom has no fixed set. */
export function presetModules(preset: keyof typeof modulePresets): ShippedModuleKey[] {
  return shippedModuleKeys.filter((key) =>
    (modulePresets[preset] as readonly string[]).includes(key),
  )
}

/** The preset a set of Player modules equals; only shipped keys count, so a planned module left in
 * the column does not turn Completa into A medida. */
export function presetOf(modules: readonly string[]): ModulePreset {
  const shipped = new Set(
    modules.filter((key) => (shippedModuleKeys as readonly string[]).includes(key)),
  )
  for (const preset of ['full', 'essential'] as const) {
    const wanted = modulePresets[preset] as readonly string[]
    if (shipped.size === wanted.length && wanted.every((key) => shipped.has(key))) return preset
  }
  return 'custom'
}

/** How many shipped modules the Players see ("Los jugadores ven N de 8"). */
export function shippedModuleCount(modules: readonly string[]): number {
  return new Set(modules.filter((key) => (shippedModuleKeys as readonly string[]).includes(key)))
    .size
}
