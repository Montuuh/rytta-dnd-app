import type { changeShop } from './data/repository'

/** A decision on a shop from outside its screens: its repository is fetched when one is sent. */
export const sendShopAction: typeof changeShop = async (...given) =>
  (await import('./data/repository')).changeShop(...given)
