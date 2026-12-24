import { lazyPart } from '@/shared/lib/failed-parts'

// Crónicas loads when a campaign's chronicle is opened.
export const ChroniclesPage = lazyPart(() =>
  import('./ui/chronicles-page').then((module) => ({ default: module.ChroniclesPage })),
)

// RYT-218: live notes on every campaign screen and the Chapter step of the session close.
export const ChronicleLiveLayer = lazyPart(() =>
  import('./ui/live-layer').then((module) => ({ default: module.ChronicleLiveLayer })),
)
export const SessionChapterStep = lazyPart(() =>
  import('./ui/session-chapter-step').then((module) => ({ default: module.SessionChapterStep })),
)
export type { ClosedEpisode } from './ui/session-chapter-step'
export {
  clearCloseCopy,
  closeUnsaved,
  readCloseCopy,
  resumeJournal,
  writeCloseCopy,
  type ChapterStepDraft,
} from './domain/close-copy'
export { losesOnLeaving } from './domain/summary-flow'
// RYT-258: "La última vez", at the top of Grupo and on the Player's reading page.
export { LastTime } from './ui/last-time'
export const LastSummaryPage = lazyPart(() =>
  import('./ui/last-summary-page').then((module) => ({ default: module.LastSummaryPage })),
)
// RYT-266: the Album's pictures where the DM chooses what to show.
export const AlbumRow = lazyPart(() =>
  import('./ui/album-choice').then((module) => ({ default: module.AlbumRow })),
)
export const AlbumPicker = lazyPart(() =>
  import('./ui/album-choice').then((module) => ({ default: module.AlbumPicker })),
)
export { useLiveTools } from './ui/live-context'
export { chroniclesQuery, chroniclesScope } from './api'
