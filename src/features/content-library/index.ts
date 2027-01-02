import { lazyPart } from '@/shared/lib/failed-parts'

export const LibraryPage = lazyPart(() =>
  import('./ui/library-page').then((module) => ({ default: module.LibraryPage })),
)
