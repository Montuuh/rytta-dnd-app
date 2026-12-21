import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'

/**
 * The list a settled row leaves: when it collapses with focus inside, focus goes to the next row,
 * else the previous one, else `fallback` (a heading), never to an action.
 */
export function useSettleFocus(keys: readonly string[], fallback: () => HTMLElement | null) {
  const focused = useRef<string | null>(null)
  const previous = useRef<readonly string[]>(keys)
  const latestFallback = useRef(fallback)
  useEffect(() => {
    latestFallback.current = fallback
  })
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = keys
    const key = focused.current
    if (!key || keys.includes(key)) return
    const active = document.activeElement
    if (active && active !== document.body && active.isConnected) return
    focused.current = null
    const at = before.indexOf(key)
    const after = before.slice(at + 1).find((other) => keys.includes(other))
    const prior = before
      .slice(0, Math.max(0, at))
      .reverse()
      .find((other) => keys.includes(other))
    const target = after ?? prior
    // The next row itself (a request settled in place), or its link: never one of its actions.
    const first = (row: string) =>
      document.querySelector<HTMLElement>(`[data-row="${row}"][tabindex]`) ??
      document.querySelector<HTMLElement>(`[data-row="${row}"] a`)
    focusWhenReady(() => (target ? first(target) : latestFallback.current()), { from: null })
  }, [keys])
  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]')
      focused.current = row?.dataset.row ?? null
    },
  }
}

/**
 * Arrivals for the polite live region: rows that appear after the first paint, never those the
 * DM settled, folded into one sentence at most every five seconds.
 */
export function useArrivals(rows: readonly { key: string; title: string }[], ready: boolean) {
  const { t } = useTranslation()
  const [message, setMessage] = useState('')
  const seen = useRef<Set<string> | null>(null)
  const queue = useRef<string[]>([])
  const last = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!ready) return
    if (seen.current === null) {
      seen.current = new Set(rows.map((row) => row.key))
      return
    }
    const known = seen.current
    const fresh = rows.filter((row) => !known.has(row.key))
    for (const row of rows) known.add(row.key)
    if (fresh.length === 0) return
    queue.current.push(...fresh.map((row) => row.title))
    const say = () => {
      timer.current = null
      const list = queue.current
      queue.current = []
      if (list.length === 0) return
      last.current = Date.now()
      setMessage(t('centre.waiting.arrived', { count: list.length, list: list.join(', ') }))
    }
    if (timer.current) return
    const wait = Math.max(0, last.current + 5_000 - Date.now())
    timer.current = setTimeout(say, wait)
  }, [rows, ready, t])
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  return message
}
