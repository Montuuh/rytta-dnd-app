import { createContext, useContext } from 'react'

/**
 * Whose sheet it is and which campaign it can read. `campaignId` is null outside a campaign and
 * after a reload without signal, until the campaign loads.
 */
export type SheetPlace = { userId: string | null; campaignId: string | null }
export const SheetPlaceContext = createContext<SheetPlace>({ userId: null, campaignId: null })
export const useSheetPlace = () => useContext(SheetPlaceContext)
