import { lazyPart } from '@/shared/lib/failed-parts'

/** RYT-293: the DM's part of a secret comes when it is opened; a Player's phone never downloads it. */
export const SecretLayers = lazyPart(() =>
  import('./secret-layers').then((module) => ({ default: module.SecretLayers })),
)
export const HowSeen = lazyPart(() =>
  import('./how-seen').then((module) => ({ default: module.HowSeen })),
)
