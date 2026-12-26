import {
  BundleEdgeView,
  FactionNodeView,
  FrameNodeView,
  LinkEdgeView,
  PersonNodeView,
  PlotNodeView,
  StickyNodeView,
  ThreadEdgeView,
  ZoneNodeView,
} from './thread-nodes'

// Stable objects: React Flow warns when these change between renders.
export const nodeTypes = {
  person: PersonNodeView,
  sticky: StickyNodeView,
  zone: ZoneNodeView,
  plot: PlotNodeView,
  faction: FactionNodeView,
  frame: FrameNodeView,
}
export const edgeTypes = { thread: ThreadEdgeView, link: LinkEdgeView, bundle: BundleEdgeView }
