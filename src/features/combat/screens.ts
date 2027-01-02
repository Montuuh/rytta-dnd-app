import { lazyPart } from '@/shared/lib/failed-parts'

/** RYT-288: each screen is a file of its own, fetched when it is shown. The index offers these. */
export const CombatPage = lazyPart(() =>
  import('./ui/combat-page').then((module) => ({ default: module.CombatPage })),
)
export const CombatEncounterPage = lazyPart(() =>
  import('./ui/combat-page').then((module) => ({ default: module.CombatEncounterPage })),
)
export const CombatTablePage = lazyPart(() =>
  import('./ui/combat-page').then((module) => ({ default: module.CombatTablePage })),
)
