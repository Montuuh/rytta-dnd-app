import { Suspense, useCallback, useRef, useState } from 'react'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import type { ItemDefinition } from '../domain/item'
import { HowSeen } from './secret-parts'

type Asked = {
  item: ItemDefinition
  /** Each question is another one, also when two come in a row. */
  serial: number
  hide: boolean
  answer: (made: ItemDefinition | null) => void
}
/**
 * RYT-293 (D1): how something will be seen by whoever gets it, asked only about what is prepared or cursed, or when the
 * DM asks to hide it. `ask` answers what to give, or null when they think better. The caller renders `dialog`.
 */
export function useHowSeen(campaignId: string, accept: string) {
  const [asked, setAsked] = useState<Asked | null>(null)
  // What asked is still there under it: the keyboard goes back to it.
  const from = useRef<Element | null>(null)
  const serial = useRef(0)
  const ask = useCallback((item: ItemDefinition, hide = false): Promise<ItemDefinition | null> => {
    if (!hide && !item.face?.hidden && !item.properties.curse) return Promise.resolve(item)
    // Of several in a row, what asked for all of them.
    if (!document.activeElement?.closest('[data-how-seen]')) from.current = document.activeElement
    serial.current += 1
    const mine = serial.current
    return new Promise((answer) => setAsked({ item, hide, answer, serial: mine }))
  }, [])
  const dialog = asked && (
    <Suspense fallback={null}>
      <HowSeen
        key={asked.serial}
        campaignId={campaignId}
        item={asked.item}
        hide={asked.hide}
        accept={accept}
        onDone={(made) => {
          asked.answer(made)
          // The next question may have come with this answer: it stays.
          setAsked((now) => (now === asked ? null : now))
          focusWhenReady(() => (from.current instanceof HTMLElement ? from.current : null))
        }}
      />
    </Suspense>
  )
  return { ask, dialog }
}
