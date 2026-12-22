import { Suspense, type ComponentProps } from 'react'
import { lazyPart } from '@/shared/lib/failed-parts'

const Reference = lazyPart(() =>
  import('./item-reference').then((module) => ({ default: module.ItemReference })),
)

/**
 * RYT-209: the storeroom pane's reference lines, loaded when the pane first draws them. Its own
 * Suspense keeps the pane in place while the chunk loads (nothing is drawn meanwhile).
 */
export function ItemReference(props: ComponentProps<typeof Reference>) {
  return (
    <Suspense fallback={null}>
      <Reference {...props} />
    </Suspense>
  )
}
