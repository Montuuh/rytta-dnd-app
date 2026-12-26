export { ShopsPage } from './ui/shops-page'

export { CatalogueShopPicker } from './ui/catalogue-shop-picker'
// RYT-255: the DM approves or refuses an order at the listed price from the landing, which loads
// this module only when it sends one.
export { changeShop } from './data/repository'
export { ShopError, type ShopAction } from './domain/shops'
// RYT-257: the campaign search finds shops and what they sell.
export { shopAdminQuery, storefrontQuery } from './api'
export type { ShopAdmin, Storefront } from './domain/shops'
