import type { FormEvent } from 'react'
import { MINUS } from '@/shared/lib/signed'

/**
 * Numbers read with the true minus, so copied text carries it: a number field takes it, typed or
 * pasted, as the hyphen it understands. Fields without negatives still refuse it.
 */
export function acceptTrueMinus(event: FormEvent<HTMLInputElement>) {
  const { data } = event.nativeEvent as InputEvent
  if (!data?.includes(MINUS)) return
  event.preventDefault()
  // The one way to type into a field that the field itself hears as typing.
  document.execCommand('insertText', false, data.replaceAll(MINUS, '-'))
}
