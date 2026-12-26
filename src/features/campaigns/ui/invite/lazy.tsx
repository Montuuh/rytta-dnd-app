import { lazyPart } from '@/shared/lib/failed-parts'

// RYT-245: the QR encoder loads with the invitation screens only, not with every campaign page.
export const InviteScreen = lazyPart(() =>
  import('./invite-screen').then((module) => ({ default: module.InviteScreen })),
)
export const InviteTablePage = lazyPart(() =>
  import('./table-display-page').then((module) => ({ default: module.InviteTablePage })),
)
