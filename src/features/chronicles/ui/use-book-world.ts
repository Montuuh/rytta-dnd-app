import { useMemo } from 'react'
import { useThreadMap } from '../threads-api'
import { changedPeople, worldChanges } from '../domain/book-world'
import type { Chronicle, Fact, Person } from '../domain/chronicle'
import type { WorldContext } from './book-blocks'

/** RYT-217: what the chapter's special blocks read from the cast and the map, and what changed in
 * its episode. A Player's chronicle and map already leave DM-only rows out. */
export function useBookWorld(chronicle: Chronicle, episode: number | null) {
  const map = useThreadMap()
  return useMemo(() => {
    const live = chronicle.people.filter((person) => !person.archived)
    const facts = new Map<string, { fact: Fact; person: Person }>()
    for (const person of chronicle.people)
      for (const fact of person.facts) facts.set(fact.id, { fact, person })
    const threads = map.data?.threads ?? []
    const plots = map.data?.plots ?? []
    const changes = worldChanges(episode, live, threads, plots)
    const world: WorldContext = {
      episode,
      plots: new Map(plots.map((plot) => [plot.id, plot])),
      facts,
      threads,
      kinds: new Map((map.data?.kinds ?? []).map((kind) => [kind.id, kind])),
      changed: changedPeople(changes),
    }
    return { world, changes, kinds: map.data?.kinds ?? [], loaded: map.data !== undefined }
  }, [chronicle.people, map.data, episode])
}
