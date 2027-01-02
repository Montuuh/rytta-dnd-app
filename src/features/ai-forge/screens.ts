import { lazyPart } from '@/shared/lib/failed-parts'

/** RYT-288: each screen is a file of its own, fetched when it is shown. The index offers these. */
export const CampaignAiLayer = lazyPart(() =>
  import('./ui/ai-layer').then((module) => ({ default: module.CampaignAiLayer })),
)
