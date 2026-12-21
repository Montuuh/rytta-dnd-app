import { lazy } from 'react'

// RYT-245: the QR encoder loads with the invitation screens only, not with every campaign page.
export const InviteScreen = lazy(() =>
  import('./invite-screen').then((module) => ({ default: module.InviteScreen })),
)
export const InviteTablePage = lazy(() =>
  import('./table-display-page').then((module) => ({ default: module.InviteTablePage })),
)
