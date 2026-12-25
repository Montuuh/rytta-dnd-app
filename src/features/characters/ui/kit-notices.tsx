import { useState } from 'react'
import { Alert } from '@mantine/core'
import { useQueries } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { StartingKitUndo, startingKitStatusQuery } from '@/features/inventory'
import { useGold } from './creation/use-kit-review'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'

/** How long a new kit is worth a notice on the party view. */
const recentMs = 7 * 24 * 60 * 60 * 1000
const dismissedKey = (userId: string, kitId: string) => `rytta-kit-notice:${userId}:${kitId}`
function wasDismissed(key: string) {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

/**
 * RYT-247 (S3 A): the DM hears on the party view that a Player's new character received its
 * starting kit, with the gold, and can undo it there. It is read when the party view loads (the
 * server's `starting_kit_status` of each Player's character), not pushed live. Hidden once the DM
 * dismisses it, on this device, or once the kit can no longer be undone.
 */
export function KitNotices({
  campaignId,
  characters,
}: {
  campaignId: string
  characters: readonly { id: string; name: string; user_id: string | null }[]
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const gold = useGold()
  const [, setDismissedAt] = useState(0)
  const [now] = useState(() => Date.now())
  // A kit undone from here keeps its notice, which now says what came back.
  const [undoneHere, setUndoneHere] = useState<ReadonlySet<string>>(() => new Set())
  const players = characters.filter((character) => character.user_id)
  const statuses = useQueries({
    queries: players.map((character) => ({
      ...startingKitStatusQuery(userId, campaignId, character.id),
      enabled: !!userId,
    })),
  })
  const notices = players.flatMap((character, index) => {
    const status = statuses[index]?.data
    if (!status?.kit_id) return []
    const kept = undoneHere.has(status.kit_id)
    if (!kept && (status.status !== 'granted' || !status.can_undo)) return []
    if (status.granted_at && now - Date.parse(status.granted_at) > recentMs) return []
    const key = dismissedKey(userId, status.kit_id)
    return wasDismissed(key) ? [] : [{ character, status, key }]
  })
  if (notices.length === 0) return null
  return (
    <div className="kit-notices">
      {notices.map(({ character, status, key }) => (
        <Alert
          key={key}
          role="status"
          className="kit-notice"
          icon={<BackpackGlyph size={20} aria-hidden="true" />}
          withCloseButton
          closeButtonLabel={t('sheet.kit.noticeDismiss', { name: character.name })}
          onClose={() => {
            try {
              localStorage.setItem(key, '1')
            } catch {
              // Blocked storage: the notice leaves for this visit only.
            }
            setDismissedAt(Date.now())
          }}
        >
          <span className="kit-notice-text user-copy">
            {status.gold
              ? t('sheet.kit.notice', { name: character.name, amount: gold.amount(status.gold) })
              : t('sheet.kit.noticeNoGold', { name: character.name })}
          </span>
          <StartingKitUndo
            campaignId={campaignId}
            characterId={character.id}
            characterName={character.name}
            kitId={status.kit_id!}
            gold={status.gold}
            onUndone={() => setUndoneHere((before) => new Set(before).add(status.kit_id!))}
          />
        </Alert>
      ))}
    </div>
  )
}
