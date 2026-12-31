import { lazyPart } from '@/shared/lib/failed-parts'

/** RYT-288: each screen is a file of its own, fetched when it is shown. The index offers these. */
export const ConsentPage = lazyPart(() =>
  import('./ui/consent-page').then((module) => ({ default: module.ConsentPage })),
)
export const AiConnectionsSection = lazyPart(() =>
  import('./ui/connections-section').then((module) => ({ default: module.AiConnectionsSection })),
)
export const AiAccessValue = lazyPart(() =>
  import('./ui/campaign-ai-panel').then((module) => ({ default: module.AiAccessValue })),
)
export const CampaignAiPanel = lazyPart(() =>
  import('./ui/campaign-ai-panel').then((module) => ({ default: module.CampaignAiPanel })),
)
export const AiPendingLayer = lazyPart(() =>
  import('./ui/pending-layer').then((module) => ({ default: module.AiPendingLayer })),
)
export const AiPendingStrip = lazyPart(() =>
  import('./ui/pending-layer').then((module) => ({ default: module.AiPendingStrip })),
)
export const ConnectGuidePage = lazyPart(() =>
  import('./ui/connect-guide-page').then((module) => ({ default: module.ConnectGuidePage })),
)
export const McpUsagePanel = lazyPart(() =>
  import('./ui/usage-panel').then((module) => ({ default: module.McpUsagePanel })),
)
