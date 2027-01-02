import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useHowSeen, type ItemDefinition } from '@/features/inventory'

export type Secrets = {
  /** What to put in the cart for an item, or null when the DM thinks better. */
  ask: (item: ItemDefinition, hide?: boolean) => Promise<ItemDefinition | null>
  /** What each one goes as, once it was asked. */
  answered: ReadonlyMap<string, ItemDefinition>
}
/** RYT-293 (D1): how things with a secret will be seen, asked once for each in this cart whatever way they come in. */
export function useSecrets(campaignId: string) {
  const { t } = useTranslation()
  const { ask: question, dialog } = useHowSeen(campaignId, t('secret.loot.add'))
  const [answered, setAnswered] = useState<ReadonlyMap<string, ItemDefinition>>(new Map())
  const ask: Secrets['ask'] = async (item, hide = false) => {
    const before = answered.get(item.id)
    if (before && !hide) return before
    const made = await question(item, hide)
    if (made && (hide || item.face?.hidden || item.properties.curse))
      setAnswered((now) => new Map(now).set(item.id, made))
    return made
  }
  return { secrets: { ask, answered } satisfies Secrets, dialog }
}
