import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { economySnapshotQuery } from '../../api'
import { planReward, type Moment } from '../../domain/reward'

/**
 * RYT-210: the suggestion for a moment and the characters ticked, from the DM's snapshot. The
 * snapshot loads only while the sheet is open; characters start all ticked and `excluded` keeps
 * the ones the DM unticked, so a character who joins stays ticked.
 */
export function useRewardPlan(campaignId: string, enabled: boolean, seed: Moment | null = null) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const query = useQuery({
    ...economySnapshotQuery(userId, campaignId),
    enabled: enabled && userId !== '',
  })
  const [moment, setMoment] = useState<Moment>(seed ?? 'moderate')
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const snapshot = query.data
  const active = useMemo(
    () => (snapshot?.characters ?? []).filter((character) => character.status === 'active'),
    [snapshot],
  )
  const selected = useMemo(
    () => active.filter((character) => !excluded.has(character.id)).map((c) => c.id),
    [active, excluded],
  )
  const plan = useMemo(
    () => (snapshot ? planReward(snapshot, moment, selected) : undefined),
    [snapshot, moment, selected],
  )
  const toggle = (id: string) =>
    setExcluded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  return { query, plan, moment, setMoment, active, selected, toggle }
}
