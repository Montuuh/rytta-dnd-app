import { Suspense, type ComponentProps } from 'react'
import { lazyPart } from '@/shared/lib/failed-parts'
import { PartBoundary } from '@/shared/ui/part-boundary'

const Reference = lazyPart(() =>
  import('./item-reference').then((module) => ({ default: module.ItemReference })),
)

/**
 * RYT-209: the storeroom pane's reference lines, loaded when the pane first draws them. Its own
 * Suspense keeps the pane in place while the chunk loads (nothing is drawn meanwhile, nor when it
 * cannot load).
 */
export function ItemReference(props: ComponentProps<typeof Reference>) {
  return (
    <PartBoundary fallback={null}>
      <Suspense fallback={null}>
        <Reference {...props} />
      </Suspense>
    </PartBoundary>
  )
}
