const NARROW_NBSP = '\u202f'

/**
 * A number in the reader's locale. Spanish groups from four digits and, as the Treasury writes
 * money everywhere, with a narrow no-break space ("1 870"), so a figure never splits across lines.
 */
export function formatNumber(value: number, language: string, maximumFractionDigits = 2) {
  const spanish = language.startsWith('es')
  return new Intl.NumberFormat(language, {
    maximumFractionDigits,
    useGrouping: spanish ? 'always' : true,
  })
    .formatToParts(value)
    .map((part) => (part.type === 'group' && spanish ? NARROW_NBSP : part.value))
    .join('')
}

/** A gold amount without its unit: whole numbers bare, cents with two decimals. */
export function formatGold(value: number, language: string) {
  const rounded = Math.round(value * 100) / 100
  return Number.isInteger(rounded)
    ? formatNumber(rounded, language, 0)
    : new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        .formatToParts(rounded)
        .map((part) =>
          part.type === 'group' && language.startsWith('es') ? NARROW_NBSP : part.value,
        )
        .join('')
}
