import type { Answer, NextDate, NextSession } from './next-session'

/** RYT-263: who comes, as each person may see it. */

/** What a Player sees, from the DM's own answer: the Player view asks the server nothing more. */
export function asPlayer(state: NextSession, userId: string | null): NextSession {
  let next: NextDate | null = null
  if (state.next) {
    const { started: _started, ...shown } = state.next
    next = shown
  }
  return {
    now: state.now,
    dm: false,
    // Nobody answers for somebody else.
    can_answer: false,
    next,
    people: state.people.map((person) => {
      const me = userId !== null && person.user_id === userId
      return {
        ...person,
        me,
        user_id: me ? person.user_id : null,
        character: person.character && {
          id: person.character.id,
          name: person.character.name,
          class_key: person.character.class_key,
        },
      }
    }),
    last: null,
  }
}

export type AwayLine = { characterId: string; name: string; state: 'offer' | 'away' }

/** For the DM: the characters of who said they are not coming, left absent already or not. */
export const awayOf = (state: NextSession): AwayLine[] =>
  !state.dm || !state.next
    ? []
    : state.people.flatMap(({ answer, character }) =>
        answer === 'no' && character
          ? [
              {
                characterId: character.id,
                name: character.name,
                state: character.absent ? ('away' as const) : ('offer' as const),
              },
            ]
          : [],
      )

export type AnswerInput = {
  session: Pick<NextDate, 'id' | 'day_revision'>
  answer: Answer
  note: string
  requestId: string
}

/** The state with an answer that is still on its way; one given to another day changes nothing. */
export const withAnswer = (
  state: NextSession,
  { session, answer, note }: Pick<AnswerInput, 'session' | 'answer' | 'note'>,
): NextSession =>
  state.next?.id === session.id && state.next.day_revision === session.day_revision
    ? {
        ...state,
        people: state.people.map((person) =>
          person.me ? { ...person, answer, note: note.trim() } : person,
        ),
      }
    : state
