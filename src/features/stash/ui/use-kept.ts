import { useState } from 'react'

/** What the reader pressed on: while the write is held, it stays as it was then. */
export function useKept<Value>(value: Value, held: boolean): Value {
  const [kept, setKept] = useState(value)
  if (!held && kept !== value) setKept(value)
  return held ? kept : value
}
