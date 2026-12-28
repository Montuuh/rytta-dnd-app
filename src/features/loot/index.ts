import { lazyPart } from '@/shared/lib/failed-parts'

// The cart loads when the DM opens it.
export const CartDrawer = lazyPart(() =>
  import('./ui/cart-drawer').then((module) => ({ default: module.CartDrawer })),
)
export { useCart } from './data/cart-store'
export { goldIn, isEmpty, unitsOf } from './domain/cart'
