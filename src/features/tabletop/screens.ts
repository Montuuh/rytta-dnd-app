import { lazyPart } from '@/shared/lib/failed-parts'

/** RYT-288: each screen is a file of its own, fetched when it is shown. The index offers these. */
export const TabletopPage = lazyPart(() =>
  import('./ui/pages').then((module) => ({ default: module.TabletopPage })),
)
export const TabletopScenePage = lazyPart(() =>
  import('./ui/pages').then((module) => ({ default: module.TabletopScenePage })),
)
export const TabletopTablePage = lazyPart(() =>
  import('./ui/pages').then((module) => ({ default: module.TabletopTablePage })),
)
export const TableProjectionButton = lazyPart(() =>
  import('./ui/projection').then((module) => ({ default: module.TableProjectionButton })),
)
export const EncounterMap = lazyPart(() =>
  import('./ui/encounter-map').then((module) => ({ default: module.EncounterMap })),
)
