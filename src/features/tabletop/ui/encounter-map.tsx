import { useEffect, useRef, useState } from 'react'
import { Button } from '@mantine/core'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Map as MapIcon } from 'lucide-react'
import { useAuth } from '@/features/auth'
import { combatStateQuery, encounterPlanQuery } from '@/features/combat'
import { tabletopQuery, useTabletopAction } from '../api'
import type { TabletopAction } from '../data/repository'
import { startOnTable } from '../domain/start'
import { preparedView } from './prepared-view'
import './encounter-map.css'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'

type Outcome =
  { kind: 'table'; name: string; unplaced: number; undo: TabletopAction[] } | { kind: 'failed' }

/**
 * RYT-282: the map a prepared fight was given, in Combat. When the DM starts the fight here the map goes to
 * the table with the party in it, and one key takes that back. It says nothing for a fight without a map.
 */
export function EncounterMap({
  campaignId,
  encounterId,
  started,
}: {
  campaignId: string
  encounterId: string
  /** Moves each time the DM starts the fight from this screen (not when another device does). */
  started: number
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const userId = state.user!.id
  const cache = useQueryClient()
  const plan = useQuery(encounterPlanQuery(userId, campaignId, encounterId))
  const { mutateAsync } = useTabletopAction(campaignId)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [busy, setBusy] = useState(false)
  const bring = async () => {
    setBusy(true)
    try {
      const { sceneId } = await cache.fetchQuery({
        ...encounterPlanQuery(userId, campaignId, encounterId),
        staleTime: 0,
      })
      if (!sceneId) return
      const [view, fight] = await Promise.all([
        cache.fetchQuery({ ...tabletopQuery(userId, campaignId, sceneId, false), staleTime: 0 }),
        cache.fetchQuery({
          ...combatStateQuery(userId, campaignId, encounterId, false),
          staleTime: 0,
        }),
      ])
      if (!view.scene) return
      const { acts, undo, unplaced } = startOnTable(
        { ...view, scene: view.scene },
        fight.combatants,
        preparedView(sceneId),
      )
      for (const act of acts) await mutateAsync(act)
      setOutcome({ kind: 'table', name: view.scene.name, unplaced, undo })
    } catch {
      // The fight goes on without it; the DM hears about it and can try once more.
      setOutcome({ kind: 'failed' })
    } finally {
      setBusy(false)
    }
  }
  const seen = useRef(started)
  useEffect(() => {
    if (seen.current === started) return
    seen.current = started
    void bring()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started])
  const takeBack = async () => {
    if (outcome?.kind !== 'table') return
    setBusy(true)
    try {
      for (const act of outcome.undo) await mutateAsync(act)
      setOutcome(null)
      // Its key is gone with what it took back.
      focusWhenReady('.encounter-map a')
    } catch {
      setOutcome({ kind: 'failed' })
    } finally {
      setBusy(false)
    }
  }
  const scene = plan.data?.scenes.find((s) => s.id === plan.data.sceneId)
  if (!scene) return null
  return (
    <div className="encounter-map">
      <p className="encounter-map-words" role="status">
        {outcome?.kind === 'table' && (
          <>
            {t('tabletop.fight.onTable', { name: outcome.name })}
            {outcome.unplaced > 0 && (
              <> {t('tabletop.fight.unplaced', { count: outcome.unplaced })}</>
            )}
          </>
        )}
        {outcome?.kind === 'failed' && t('tabletop.fight.mapFailed')}
      </p>
      <Button
        component={Link}
        to={`/campaign/${campaignId}/tabletop/${scene.id}`}
        variant="default"
        leftSection={<MapIcon size={18} aria-hidden="true" />}
      >
        {t('tabletop.fight.openMap')}
      </Button>
      {outcome && (
        <Button
          variant="subtle"
          loading={busy}
          onClick={() => void (outcome.kind === 'table' ? takeBack() : bring())}
        >
          {t(outcome.kind === 'table' ? 'tabletop.fight.takeMapBack' : 'tabletop.failure.retry')}
        </Button>
      )}
    </div>
  )
}
