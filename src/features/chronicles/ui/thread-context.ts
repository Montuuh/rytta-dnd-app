import { createContext, useContext } from 'react'
import type { Chronicle, Person } from '../domain/chronicle'
import type { Point, ThreadKind, ThreadMap, Zone } from '../domain/threads'

export type PanelKind = 'person' | 'thread' | 'kind' | 'sticky' | 'zone' | 'plot'
export type PanelTarget = { kind: PanelKind; id: string }
export type Layers = { notes: boolean; milestones: boolean; plots: boolean; zones: boolean }
export const allLayers: Layers = { notes: true, milestones: true, plots: true, zones: true }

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
  open: (target: PanelTarget) => void
  pick: (personId: string) => void
  radial: (personId: string, at: Point, pointerId?: number) => void
  resizeZone: (zone: Zone, box: { x: number; y: number; width: number; height: number }) => void
}

export const MapContext = createContext<MapView | null>(null)

export function useMapView() {
  const view = useContext(MapContext)
  if (!view) throw new Error('MapContext missing')
  return view
}

/** Monogram sizes on the map, by the person's size (1 to 3). */
export const monogramSize = (size: number) => (size <= 1 ? 44 : size >= 3 ? 76 : 58)
