import { useAdminStatus } from '@/features/admin'
import { useAuth } from '@/features/auth'
import { readCampaignShell } from '@/features/campaigns'
import { markOwner, readMark, sheetReach } from '@/features/cheat-sheet'
import { config } from '@/shared/lib/config'
import type { ConnectionPhase } from '@/shared/lib/connection'
import { isTableDisplay } from '@/shared/lib/table-display'
import { useLocation } from 'react-router'

/** RYT-268: who has the cheat sheet, and whose campaign it can read, for the app's frame. */
export function useCheatSheetReach({
  connection,
  campaignId,
  role,
  fromShell,
  playerView,
  adminInside,
}: {
  connection: ConnectionPhase
  campaignId: string | null
  role: 'dm' | 'player' | null
  fromShell: boolean
  playerView: boolean
  adminInside: boolean
}) {
  const { state } = useAuth()
  const { pathname } = useLocation()
  const admin = useAdminStatus()
  const live = config.VITE_DATA_MODE === 'supabase'
  // A session that cannot be read without signal is still on the device, and so is its owner.
  const unread = state.status === 'signed-out' && state.issue === 'connection'
  const cut = unread || ['offline', 'reconnecting', 'failed'].includes(connection)
  const reader = !live ? null : (state.user?.id ?? (unread ? markOwner() : null))
  // A failed answer does not take the sheet from a DM: what is private in it the database decides.
  const adminKnown = fromShell || unread || admin.data !== undefined || admin.isError
  const kept =
    unread && reader && campaignId ? (readCampaignShell(reader, campaignId)?.role ?? null) : null
  const reach = sheetReach({
    reader,
    signedOut: state.status === 'signed-out' && !unread,
    cut,
    marked: readMark(reader) !== null,
    table: isTableDisplay(pathname),
    playerView,
    campaignId,
    role: role ?? kept,
    adminInside: adminKnown ? adminInside : null,
  })
  return {
    reach,
    reader,
    cut,
    campaignId: reach === 'none' || role === null || fromShell ? null : campaignId,
  }
}
