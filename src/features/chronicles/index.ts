import { lazy } from 'react'

// Crónicas loads when a campaign's chronicle is opened.
export const ChroniclesPage = lazy(() =>
  import('./ui/chronicles-page').then((module) => ({ default: module.ChroniclesPage })),
)
