import { createContext, useContext } from 'react'

export type CampaignView = {
  playerPreview: boolean
  previewUserId: string | null
  previewLabel: string | null
  /** "Ver como jugador" in Settings › Módulos activos (RYT-246): the same Player view as the profile
   * menu and the search (one Player: that preview; several: the choice; none: the anonymous one),
   * opened on the Player's landing. */
  requestPlayerPreview?: () => void
}

export const CampaignViewContext = createContext<CampaignView>({
  playerPreview: false,
  previewUserId: null,
  previewLabel: null,
})
export const useCampaignView = () => useContext(CampaignViewContext)
