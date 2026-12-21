import { createContext, useContext } from 'react'

export type CampaignView = {
  playerPreview: boolean
  previewUserId: string | null
  previewLabel: string | null
  enterPreview?: (userId: string | null, label: string | null) => void
  exitPreview?: () => void
  /** RYT-246: "Ver como jugador" in Settings › Módulos activos: the header toggle's Player view
   * (one Player: that preview; several: the picker; none: the anonymous Player view), opened on
   * the Player's landing. */
  requestPlayerPreview?: () => void
}

export const CampaignViewContext = createContext<CampaignView>({
  playerPreview: false,
  previewUserId: null,
  previewLabel: null,
})
export const useCampaignView = () => useContext(CampaignViewContext)
