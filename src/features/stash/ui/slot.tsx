import { Suspense, type ComponentProps } from 'react'
import type { InventoryPage } from '@/features/inventory'
import { lazyPart } from '@/shared/lib/failed-parts'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { TableWaiting } from './stash-table'
import { SackGlyph } from '@/shared/ui/glyphs/drawings/sack'

type StashSlot = NonNullable<ComponentProps<typeof InventoryPage>['stash']>

const LazyView = lazyPart(() =>
  import('./stash-view').then((module) => ({ default: module.StashView })),
)
const LazyLeft = lazyPart(() =>
  import('./left-notice').then((module) => ({ default: module.LeftNotice })),
)
const LazyLeave = lazyPart(() =>
  import('./leave-row').then((module) => ({ default: module.LeaveRow })),
)

/** RYT-265: what the app places in the inventory page. The view and the row load when they show. */
export const stashSlot: StashSlot = {
  Icon: SackGlyph,
  View: (props) => (
    <PartBoundary look="panel">
      <Suspense fallback={<TableWaiting />}>
        <LazyView {...props} />
      </Suspense>
    </PartBoundary>
  ),
  Leave: (props) => (
    <PartBoundary look="line">
      <Suspense fallback={null}>
        <LazyLeave {...props} />
      </Suspense>
    </PartBoundary>
  ),
  Left: (props) => (
    <PartBoundary fallback={null}>
      <Suspense fallback={null}>
        <LazyLeft {...props} />
      </Suspense>
    </PartBoundary>
  ),
}
