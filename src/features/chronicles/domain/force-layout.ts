import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force'
import { grid, tenth, type Point } from './threads'

type Body = SimulationNodeDatum & { id: string }

/**
 * Places people by their threads (round five H3 B): linked people pull together, everyone pushes
 * everyone away, nobody overlaps. Deterministic for the same input, so Rearrange twice agrees.
 */
export function forceLayout(
  ids: string[],
  links: { from: string; to: string }[],
  start: Map<string, Point>,
) {
  const bodies: Body[] = ids.map((id, index) => {
    const at = start.get(id)
    // A spiral start for people without a spot keeps the result stable.
    const angle = index * 2.399963
    const radius = grid.column * Math.sqrt(index + 1) * 0.6
    return {
      id,
      x: at?.x ?? Math.cos(angle) * radius,
      y: at?.y ?? Math.sin(angle) * radius,
    }
  })
  const known = new Set(ids)
  const edges: SimulationLinkDatum<Body>[] = links
    .filter((link) => known.has(link.from) && known.has(link.to) && link.from !== link.to)
    .map((link) => ({ source: link.from, target: link.to }))
  const simulation = forceSimulation(bodies)
    .randomSource(() => 0.5)
    .force(
      'link',
      forceLink<Body, SimulationLinkDatum<Body>>(edges)
        .id((body) => body.id)
        .distance(grid.column * 1.1)
        .strength(0.6),
    )
    .force('charge', forceManyBody<Body>().strength(-900))
    .force('collide', forceCollide<Body>(grid.column * 0.45))
    .force('center', forceCenter(0, 0))
    .stop()
  for (let tick = 0; tick < 300; tick++) simulation.tick()
  return new Map(bodies.map((body) => [body.id, { x: tenth(body.x ?? 0), y: tenth(body.y ?? 0) }]))
}
