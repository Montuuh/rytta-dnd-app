import { useState } from 'react'
import { useChronicleAccess } from '../api'

const key = (userId: string, campaignId: string) =>
  `rytta.chronicles.secret.${userId}.${campaignId}`

/**
 * R2 A: whether the DM's next new person or quick milestone starts hidden from the table. The last
 * choice is kept per DM and campaign, so a DM preparing secrets does not switch it every time.
 */
export function useSecretDefault(dm: boolean) {
  const { campaign, userId } = useChronicleAccess()
  const [secret, setSecret] = useState(() => {
    if (!dm) return false
    try {
      return localStorage.getItem(key(userId, campaign.id)) === '1'
    } catch {
      return false
    }
  })
  const choose = (next: boolean) => {
    setSecret(next)
    try {
      localStorage.setItem(key(userId, campaign.id), next ? '1' : '0')
    } catch {
      // Private browsing: the choice lasts until the card closes.
    }
  }
  return [dm && secret, choose] as const
}
