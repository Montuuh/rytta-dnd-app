import { lazyPart } from '@/shared/lib/failed-parts'

// RYT-266: what the DM shows to the table. The layer and the strip are on every page; the papers, with
// their letters, and the sheets load where they are used.
export { ShowLayer } from './ui/show-layer'
export { ShowStrip, ShowStripFaces } from './ui/show-strip'
export const Paper = lazyPart(() =>
  import('./ui/paper').then((module) => ({ default: module.Paper })),
)
export const ShownViewer = lazyPart(() =>
  import('./ui/shown-viewer').then((module) => ({ default: module.ShownViewer })),
)
export const TableShow = lazyPart(() =>
  import('./ui/table-show').then((module) => ({ default: module.TableShow })),
)
export const ShowSheet = lazyPart(() =>
  import('./ui/show-sheet').then((module) => ({ default: module.ShowSheet })),
)
export const Compose = lazyPart(() =>
  import('./ui/compose').then((module) => ({ default: module.Compose })),
)
export const SendSheet = lazyPart(() =>
  import('./ui/send-sheet').then((module) => ({ default: module.SendSheet })),
)
/** In the place of "Mostrar", while that very picture is being shown. */
export const LiveHere = lazyPart(() =>
  import('./ui/live-here').then((module) => ({ default: module.LiveHere })),
)
export { useLiveHere } from './ui/use-live-here'
export { clearNotice, sayNotice } from './ui/notice-store'
export { ShowNotice } from './ui/show-notice'
export const ShownWall = lazyPart(() =>
  import('./ui/shown-wall').then((module) => ({ default: module.ShownWall })),
)
export type { ComposeProps, PosterPicture } from './ui/compose'
export type { PaperProps } from './ui/paper'
export type { Sending, SendSheetProps } from './ui/send-sheet'
export type { ShowSheetProps } from './ui/show-sheet'
export type { ShownViewerProps } from './ui/shown-viewer'
export type { ShownWallProps } from './ui/shown-wall'

export {
  campaignShowsKey,
  dmShowsQuery,
  myShowsKey,
  myShowsQuery,
  useDmShows,
  useMarkShow,
  useMyShows,
  usePrepared,
  useRemoveShown,
  useShown,
  useShownUrl,
  useShowSignals,
  useSendShow,
  useShowCardToAll,
  useStopShowing,
  useTableShow,
  type Prepared,
} from './api'
export {
  albumShowable,
  cardContent,
  cardPicture,
  guarded,
  namedShowable,
  photoWords,
} from './domain/showable'
export { dropDraft } from './data/draft-store'
export { newShow } from './domain/content'
export { dayHere, shownTo, wallGroups, type WallGroup } from './domain/wall'
export {
  ShowError,
  type DmShows,
  type LiveShow,
  type MyShow,
  type PaperKind,
  type PreparedFile,
  type ShowContent,
  type ShowKind,
  type ShownItem,
  type ShownPicture,
  type ShowPlayer,
  type ShowReason,
} from './domain/shows'
