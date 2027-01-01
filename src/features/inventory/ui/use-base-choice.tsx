import { useCallback, useRef, useState } from 'react'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { needsBase } from '../domain/equipment'
import type { ItemDefinition } from '../domain/item'
import { BaseChooser } from './base-chooser'

/**
 * RYT-291 (E5): before the DM gives or sells a magic weapon or armour without a type, which one it is.
 * `resolve` answers at once for any other item, with the chosen one, or with null when nobody chose. The
 * caller renders `dialog`.
 */
export function useBaseChoice(campaignId: string) {
  const [asked, setAsked] = useState<{
    item: ItemDefinition
    answer: (made: ItemDefinition | null) => void
  } | null>(null)
  // What asked is still there under it: the keyboard goes back to it.
  const from = useRef<Element | null>(null)
  const resolve = useCallback((item: ItemDefinition): Promise<ItemDefinition | null> => {
    if (!needsBase(item)) return Promise.resolve(item)
    from.current = document.activeElement
    return new Promise((answer) => setAsked({ item, answer }))
  }, [])
  const finish = (made: ItemDefinition | null) => {
    asked?.answer(made)
    setAsked(null)
    focusWhenReady(() => (from.current instanceof HTMLElement ? from.current : null))
  }
  const dialog = asked && (
    <BaseChooser
      campaignId={campaignId}
      definition={asked.item}
      onChosen={finish}
      onClose={() => finish(null)}
    />
  )
  return { resolve, dialog }
}
