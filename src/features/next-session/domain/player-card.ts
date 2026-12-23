import type { Answer, NextSession } from './next-session'
import { countdown, nextPhase } from './when'

/** RYT-263 (F3, F5): what the Player's card at the top of Grupo shows in each state. */
export type PlayerCardView =
  | { kind: 'hidden' }
  /** The answer is not here yet and this device drew a card before: its room waits. */
  | { kind: 'room' }
  | { kind: 'error' }
  | {
      kind: 'date'
      plate: 'plain' | 'moved' | 'today'
      answer: Answer | null
      controls: 'ask' | 'line' | 'edit' | 'none'
      /** "Voy" is the page's filled action. */
      fillYes: boolean
      calendar: boolean
      note: 'offer' | 'shown' | 'none'
    }

export type PlayerCardInput = {
  /** As the Player may see it (`asPlayer` in the Player view); undefined until it is read. */
  state: NextSession | undefined
  failed: boolean
  now: number
  /** Whether this device keeps the room of the last card. */
  room: boolean
  /** The Player touched "Cambiar". */
  editing: boolean
}

export function playerCard({ state, failed, now, room, editing }: PlayerCardInput): PlayerCardView {
  if (!state) return { kind: room ? (failed ? 'error' : 'room') : 'hidden' }
  const { next } = state
  if (state.dm || !next || nextPhase(next, now) === 'none') return { kind: 'hidden' }

  const me = state.people.find((person) => person.me)
  const answer = me?.answer ?? null
  // The answers close when the game starts and, unsaid by the server, when its day has gone by.
  const dayGone = countdown(next, now) === null
  const open = next.answers_open && !dayGone
  const controls =
    !me || !state.can_answer || !open ? 'none' : !answer ? 'ask' : editing ? 'edit' : 'line'
  const today = nextPhase(next, now) === 'today' && !dayGone
  return {
    kind: 'date',
    plate: today ? 'today' : next.moved_from && !answer && open ? 'moved' : 'plain',
    answer,
    controls,
    // Without a character, creating one is what the page asks for.
    fillYes: controls === 'ask' && Boolean(me?.character),
    calendar: controls === 'line' && answer === 'yes',
    note:
      answer && controls !== 'edit' && me?.note ? 'shown' : controls === 'line' ? 'offer' : 'none',
  }
}
