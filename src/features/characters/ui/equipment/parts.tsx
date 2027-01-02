import { Suspense, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import type { InventoryPage } from '@/features/inventory'
import { lazyPart } from '@/shared/lib/failed-parts'
import { PartBoundary } from '@/shared/ui/part-boundary'

export type Part = NonNullable<ComponentProps<typeof InventoryPage>['equipment']>

const LazyView = lazyPart(() =>
  import('./equipment-view').then((module) => ({ default: module.EquipmentView })),
)
const LazyParty = lazyPart(() =>
  import('./party-equipment').then((module) => ({ default: module.PartyEquipment })),
)
function Waiting() {
  const { t } = useTranslation()
  return <p role="status">{t('common.loading')}</p>
}

export const WornView: Part['View'] = (props) => (
  <PartBoundary look="panel">
    <Suspense fallback={<Waiting />}>
      <LazyView {...props} />
    </Suspense>
  </PartBoundary>
)
export const WornParty: Part['Party'] = (props) => (
  <PartBoundary look="panel">
    <Suspense fallback={<Waiting />}>
      <LazyParty {...props} />
    </Suspense>
  </PartBoundary>
)
