import { lazyPart } from '@/shared/lib/failed-parts'

/** RYT-288: each screen is a file of its own, fetched when it is shown. The index offers these. */
export const GlossaryPage = lazyPart(() =>
  import('./ui/glossary-page').then((module) => ({ default: module.GlossaryPage })),
)
export const CampaignGlossaryLayer = lazyPart(() =>
  import('./ui/glossary-layer').then((module) => ({ default: module.CampaignGlossaryLayer })),
)
export const StandaloneGlossaryLayer = lazyPart(() =>
  import('./ui/glossary-layer').then((module) => ({ default: module.StandaloneGlossaryLayer })),
)
