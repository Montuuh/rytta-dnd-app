import { lazyPart } from '@/shared/lib/failed-parts'

export { adminCampaignsQuery, useAdminStatus, useOpenFailures } from './api'
export { AdminBanner } from './ui/admin-banner'
export { SupervisedCampaigns } from './ui/supervised'
// The panel loads on demand: only super admins ever open it.
export const AdminPage = lazyPart(() =>
  import('./ui/admin-page').then((module) => ({ default: module.AdminPage })),
)
