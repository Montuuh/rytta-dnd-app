import { useTranslation } from 'react-i18next'
import { useChronicleWrites } from '../api'
import { useThreadWrites } from '../threads-api'
import type { Fact, Person } from '../domain/chronicle'
import { plotDraft, type Plot } from '../domain/threads'
import { useSaveFailed, useUndoNotice } from './feedback'
import { factText } from './words'

/** RYT-217: the world changes the book makes itself, each with Undo (B14 A). */

/** Closes (an episode) or reopens (null) a plot thread, with Undo. */
export function useFulfil() {
  const { t } = useTranslation()
  const writes = useThreadWrites()
  const failed = useSaveFailed()
  const undo = useUndoNotice()
  return async (plot: Plot, closed: number | null) => {
    try {
      const saved = await writes.plot.mutateAsync({
        id: plot.id,
        revision: plot.revision,
        draft: { ...plotDraft(plot), closed_episode: closed },
      })
      undo(
        t(closed === null ? 'book.prophecy.reopened' : 'book.prophecy.marked', { n: closed }),
        async () => {
          try {
            await writes.plot.mutateAsync({
              id: plot.id,
              revision: saved.revision,
              draft: { ...plotDraft(plot), closed_episode: plot.closed_episode },
            })
          } catch (error) {
            failed(error)
          }
        },
      )
      return true
    } catch (error) {
      failed(error)
      return false
    }
  }
}

/** Undo for a status or milestone the book added to someone's life line (B14 A). */
export function useFactUndo() {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const undo = useUndoNotice()
  return (person: Person, fact: Fact) =>
    undo(
      t('book.world.factMade', {
        name: person.name,
        text: factText(t, fact),
        n: fact.from_episode,
      }),
      async () => {
        try {
          await writes.removeFact.mutateAsync(fact)
        } catch (error) {
          failed(error)
        }
      },
    )
}
