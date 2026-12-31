import { lazyPart } from '@/shared/lib/failed-parts'

/** RYT-288: each screen is a file of its own, fetched when it is shown. The index offers these. */
export const ShopsPage = lazyPart(() =>
  import('./ui/shops-page').then((module) => ({ default: module.ShopsPage })),
)
