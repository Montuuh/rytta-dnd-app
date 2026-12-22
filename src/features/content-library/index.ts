import { lazyPart } from '@/shared/lib/failed-parts'

export { useContentEditor } from './api'
// The manager loads on demand, so the app menu can ask for the editor role without bundling it.
export const LibraryPage = lazyPart(() =>
  import('./ui/library-page').then((module) => ({ default: module.LibraryPage })),
)
