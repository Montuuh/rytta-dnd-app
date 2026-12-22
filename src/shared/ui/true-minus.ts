import { MINUS } from '@/shared/lib/signed'

/**
 * Numbers read with the true minus, so copied text carries it: a number field takes it, typed or
 * pasted, as the hyphen it understands. Fields without negatives still refuse it. Listens to the
 * browser's own event for every number field at once: React's `onBeforeInput` misses text that
 * WebKit inserts without a key. Returns the way to stop.
 */
export function acceptTrueMinus(): () => void {
  const onBeforeInput = (event: InputEvent) => {
    const { target: field, data } = event
    if (!data?.includes(MINUS)) return
    if (!(field instanceof HTMLInputElement) || !field.matches('.mantine-NumberInput-input')) return
    event.preventDefault()
    const [start, end] = [field.selectionStart ?? 0, field.selectionEnd ?? field.value.length]
    field.setRangeText(data.replaceAll(MINUS, '-'), start, end, 'end')
    field.dispatchEvent(new window.InputEvent('input', { bubbles: true }))
  }
  document.addEventListener('beforeinput', onBeforeInput, true)
  return () => document.removeEventListener('beforeinput', onBeforeInput, true)
}
