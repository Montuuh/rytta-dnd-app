import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useCampaign, useCampaignView } from '@/features/campaigns'
import { focusLost } from '@/shared/ui/focus-lost'
import { useClaimMainAction } from '@/shared/ui/main-action'
import { useNextSession } from '../api'
import { asPlayer } from '../domain/people'
import { playerCard } from '../domain/player-card'
import { forgetRoom, rememberedRoom } from './lead-room'
import { PlayerCard, UnreadCard } from './player-card'
import './player-card.css'

/** RYT-263 (F5): the top of a Player's Grupo: the next session, with "La última vez" at its foot. */
export function NextSessionLead({ last }: { last: ReactNode }) {
  const { id, role } = useCampaign()
  // A DM has the date in "Ahora"; their own Grupo keeps "La última vez" alone.
  return role === 'dm' ? last : <PlayerLead key={id} campaignId={id} last={last} />
}

function PlayerLead({ campaignId, last }: { campaignId: string; last: ReactNode }) {
  const { playerPreview, previewUserId } = useCampaignView()
  const query = useNextSession(campaignId)
  const lead = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<number | null>(null)
  // The date whose answer is being changed. Once it is another day, that change means nothing.
  const [editing, setEditing] = useState<string | null>(null)

  const state = query.data && playerPreview ? asPlayer(query.data, previewUserId) : query.data
  const day = state?.next ? `${state.next.id}:${state.next.day_revision}` : null
  const view = playerCard({
    state,
    failed: query.isError,
    now: query.now,
    room: room !== null,
    editing: day !== null && editing === day,
  })

  useClaimMainAction(view.kind === 'date' && view.fillYes)

  // Before the first paint, so nothing under the card moves when the answer comes.
  useLayoutEffect(() => {
    const place = lead.current?.parentElement
    if (place) setRoom(rememberedRoom(campaignId, place))
  }, [campaignId])

  const nothing = state !== undefined && view.kind === 'hidden'
  useEffect(() => {
    if (nothing && !playerPreview) forgetRoom(campaignId)
  }, [campaignId, nothing, playerPreview])

  // The date went away with the keyboard on it.
  const drawn = useRef(false)
  useEffect(() => {
    if (drawn.current && view.kind === 'hidden' && focusLost())
      document.getElementById('main-content')?.focus({ preventScroll: true })
    drawn.current = view.kind === 'date'
  }, [view.kind])

  return (
    <div
      ref={lead}
      className="party-lead"
      data-date={view.kind === 'hidden' ? undefined : view.kind}
      data-ask={(view.kind === 'date' && view.controls === 'ask') || undefined}
    >
      {view.kind === 'room' && <div className="player-card" style={{ minHeight: `${room}rem` }} />}
      {view.kind === 'error' && <UnreadCard retry={query.refetch} />}
      {view.kind === 'date' && state?.next && day && (
        <PlayerCard
          key={state.next.id}
          campaignId={campaignId}
          state={state}
          next={state.next}
          day={day}
          view={view}
          now={query.now}
          preview={playerPreview}
          onEditing={(open) => setEditing(open ? day : null)}
        />
      )}
      {last}
    </div>
  )
}
