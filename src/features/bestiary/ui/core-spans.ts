/** Past these lengths armor class, hit points and initiative no longer share a row; speed wraps. */
const coreLimits = [16, 22, 14, Infinity] as const

/**
 * RYT-204: a creature whose numbers are formulas (a summoned spirit: "11 + the level of the spell")
 * stacks them in two columns. A long value takes a row of its own; the short ones pair up, and one
 * left without a partner takes the whole row. Null keeps the usual strip.
 */
export function coreSpans(values: readonly (string | undefined)[]) {
  const long = values.map((value, at) => (value?.length ?? 0) > coreLimits[at]!)
  if (!long.slice(0, 3).some(Boolean)) return null
  const spans: ('full' | 'start' | 'end')[] = []
  let open = -1
  long.forEach((isLong, at) => {
    if (isLong) {
      spans.push('full')
      open = -1
      return
    }
    if (open < 0) {
      open = at
      spans.push('start')
    } else {
      spans.push('end')
      open = -1
    }
  })
  // A short value with nothing beside it, or with a long one after it, fills its row.
  spans.forEach((span, at) => {
    if (span === 'start' && spans[at + 1] !== 'end') spans[at] = 'full'
  })
  return spans
}
