import { Suspense, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { characterRosterQuery } from '@/features/characters'
import { inventoryQuery } from '@/features/inventory'
import { lazyPart } from '@/shared/lib/failed-parts'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { openerOf } from '@/shared/ui/opener'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { StashContext, type StashTools } from '@/shared/ui/stash-context'

const PassDialog = lazyPart(() =>
  import('./stash-pass-dialog').then((module) => ({ default: module.StashPassDialog })),
)

/**
 * RYT-265: "Pasar sus cosas al alijo", asked for from the members and the characters through
 * `StashContext`, so neither imports the stash. `campaignId` is null unless the reader is the DM.
 */
export function StashHost({
  campaignId,
  children,
}: {
  campaignId: string | null
  children: ReactNode
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const cache = useQueryClient()
  const [who, setWho] = useState<{ id: string; name: string } | null>(null)
  if (campaignId === null && who !== null) setWho(null)
  /** When each satchel was emptied from here: true until it is read again. */
  const [emptied, setEmptied] = useState<ReadonlyMap<string, number>>(() => new Map())
  const opener = useRef<HTMLElement | null>(null)
  const tools = useMemo<StashTools | null>(
    () =>
      campaignId
        ? {
            passAll: (next) => {
              opener.current = openerOf()
              setWho(next)
            },
            nothingOf: (characterId) => {
              const { queryKey } = inventoryQuery(userId, campaignId, characterId)
              const read = cache.getQueryData(queryKey)
              const at = cache.getQueryState(queryKey)?.dataUpdatedAt ?? 0
              if ((emptied.get(characterId) ?? 0) > at) return true
              return !!read && read.stacks.length === 0 && read.gold === 0
            },
            charactersOf: (memberId) =>
              (cache.getQueryData(characterRosterQuery(userId, campaignId).queryKey) ?? [])
                .filter((entry) => entry.user_id === memberId)
                .map(({ id, name }) => ({ id, name })),
          }
        : null,
    [cache, campaignId, userId, emptied],
  )
  const close = (leaving = false) => {
    const back = opener.current
    opener.current = null
    setWho(null)
    focusWhenReady(
      () => (!leaving && back?.isConnected ? back : document.getElementById('main-content')),
      { preventScroll: true },
    )
  }
  return (
    <StashContext.Provider value={tools}>
      {children}
      {campaignId && who && (
        <PartBoundary look="sheet" name={t('roster.pass')} onClose={() => close()}>
          <Suspense fallback={null}>
            <PassDialog
              key={who.id}
              campaignId={campaignId}
              who={who}
              onPassed={() => setEmptied((before) => new Map(before).set(who.id, Date.now()))}
              onClose={close}
            />
          </Suspense>
        </PartBoundary>
      )}
    </StashContext.Provider>
  )
}
