import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { characterRosterQuery } from '@/features/characters'
import { lazyPart } from '@/shared/lib/failed-parts'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { openerOf } from '@/shared/ui/opener'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { StashContext, type StashTools } from '@/shared/ui/stash-context'

const PassDialog = lazyPart(() =>
  import('./stash-pass-dialog').then((module) => ({ default: module.StashPassDialog })),
)

/** As long as a satchel on screen goes without being read again: anybody may give them something. */
const freshMs = 20_000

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
  /** Satchels the dialog has just read, or left, empty; each one only while that is fresh. */
  const [empty, setEmpty] = useState<ReadonlySet<string>>(() => new Set())
  const timers = useRef(new Map<string, number>())
  useEffect(() => {
    const running = timers.current
    return () => running.forEach((timer) => window.clearTimeout(timer))
  }, [])
  const foundEmpty = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id))
    setEmpty((before) => (before.has(id) ? before : new Set(before).add(id)))
    timers.current.set(
      id,
      window.setTimeout(
        () => setEmpty((before) => new Set([...before].filter((other) => other !== id))),
        freshMs,
      ),
    )
  }, [])
  const opener = useRef<HTMLElement | null>(null)
  const tools = useMemo<StashTools | null>(
    () =>
      campaignId
        ? {
            passAll: (next) => {
              opener.current = openerOf()
              setWho(next)
            },
            nothingOf: (characterId) => empty.has(characterId),
            charactersOf: (memberId) =>
              (cache.getQueryData(characterRosterQuery(userId, campaignId).queryKey) ?? [])
                .filter((entry) => entry.user_id === memberId)
                .map(({ id, name }) => ({ id, name })),
          }
        : null,
    [cache, campaignId, userId, empty],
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
              onEmpty={foundEmpty}
              onClose={close}
            />
          </Suspense>
        </PartBoundary>
      )}
    </StashContext.Provider>
  )
}
