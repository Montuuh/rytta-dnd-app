import { createContext, useContext } from 'react'
import type { Chronicle, Person } from '../domain/chronicle'
import type { InheritedThread } from '../domain/factions'
import type { Point, ThreadKind, ThreadMap, Zone } from '../domain/threads'

export type PanelKind = 'person' | 'thread' | 'kind' | 'sticky' | 'zone' | 'plot'
export type PanelTarget = { kind: PanelKind; id: string }
export type Layers = { notes: boolean; milestones: boolean; zones: boolean }
export const allLayers: Layers = { notes: true, milestones: true, zones: true }

/** What a zone holds at an episode; while a part of its news is asked for, only that (people null). */
export type ZoneCount = { people: number | null; plots: number; threads?: number }
export const emptyCount: ZoneCount = { people: 0, plots: 0 }

/** What every node and edge of the map reads: the data at the chosen episode and the map's verbs. */
export type MapView = {
  map: ThreadMap
  chronicle: Chronicle
  episode: number
  kinds: Map<string, ThreadKind>
  people: Map<string, Person>
  layers: Layers
  phone: boolean
  /** Elements another member just changed, with their name (H12). */
  fresh: Map<string, string>
  /** People the search matches; null when there is no search. */
  matches: Set<string> | null
  /** The person a new thread starts from while the table picks its other end. */
  picking: string | null
  /**
   * H1 D: who and what a selection is about (the open person, thread or plot, the focus, the
   * search). Everything else fades; null when nothing is asked, and the map rests.
   */
  highlight: { people: Set<string>; threads: Set<string> } | null
  /** The people of the open plot (H2 A), ringed on the map. */
  ringed: Set<string>
  /** H1 D: far away, the zones are cards and the people wait for a zoom in. */
  far: boolean
  /** The zone the party stands in, outlined as their band. */
  partyZone: string | null
  /** How many people and plots each zone holds at this episode. */
  zoneCounts: Map<string, ZoneCount>
  /** Far away: the zones that hold whom the search finds; null when there is no search. */
  foundZones: Set<string> | null
  /** Zooms into a zone from far away. */
  enterZone: (zone: Zone) => void
  open: (target: PanelTarget) => void
  pick: (personId: string) => void
  radial: (personId: string, at: Point, pointerId?: number) => void
  resizeZone: (zone: Zone, box: { x: number; y: number; width: number; height: number }) => void
  /** RYT-239: the factions this reader keeps folded, and folding or unfolding one. */
  folded: Set<string>
  toggleFold: (factionId: string) => void
  /** Each faction's colour on the map, by its id. */
  factionColours: Map<string, string>
  /** RYT-240: every thread a member receives through a faction (ADR 068 decision 3). */
  inherited: InheritedThread[]
}

export const MapContext = createContext<MapView | null>(null)

export function useMapView() {
  const view = useContext(MapContext)
  if (!view) throw new Error('MapContext missing')
  return view
}

/** Monogram sizes on the map, by the person's size (1 to 3). */
export const monogramSize = (size: number) => (size <= 1 ? 44 : size >= 3 ? 76 : 58)

/** RYT-240: what a person receives through their factions at the episode being read. */
export function inheritedAt(view: MapView, personId: string) {
  return view.inherited.filter(
    (piece) =>
      piece.person_id === personId &&
      piece.from_episode <= view.episode &&
      (piece.until_episode === null || view.episode < piece.until_episode) &&
      view.people.has(piece.other_id) &&
      view.people.has(piece.faction_id),
  )
}
