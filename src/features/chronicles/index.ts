import { lazy } from 'react'

// Crónicas loads when a campaign's chronicle is opened.
export const ChroniclesPage = lazy(() =>
  import('./ui/chronicles-page').then((module) => ({ default: module.ChroniclesPage })),
)

// RYT-218: live notes on every campaign screen and the Chapter step of the session close.
export const ChronicleLiveLayer = lazy(() =>
  import('./ui/live-layer').then((module) => ({ default: module.ChronicleLiveLayer })),
)
export const SessionChapterStep = lazy(() =>
  import('./ui/session-chapter-step').then((module) => ({ default: module.SessionChapterStep })),
)
export type { ChapterStepDraft } from './ui/session-chapter-step'
export { useLiveTools } from './ui/live-context'
