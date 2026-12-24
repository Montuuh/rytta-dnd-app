export type Both = { es: string; en: string }
export type SheetLanguage = keyof Both

/** Where a rule without a Glossary entry comes from. The Spanish edition of 5.1 was not at hand. */
export type SrdSource = { doc: '5.2.1' | '5.1'; page: { en: number; es?: number } }

/**
 * A shorter wording for the whole sheet, where the four leaves have to fit on a tablet that stands on
 * the table. It leaves nothing out that would make the rest false: what goes is in the line itself.
 */
export type Glance = { name?: Both; text: Both }

/** A short rule. With `entry`, the whole rule is that Glossary entry; without one, it cites its page. */
export type Line = { id: string; name: Both; text: Both; glance?: Glance } & (
  { entry: string; source?: undefined } | { entry: null; source: SrdSource }
)

export type Section = { id: string; title: Both | null; glance?: Both; lines: Line[] }

/**
 * Distances are written as `{5}`, in feet, and read in the reader's unit (ADR 076). Pass `format`
 * of `useDistanceFormat`. Travel and jumps carry their own numbers: their Spanish table is not a
 * conversion of the English one.
 */
export const writeDistances = (text: string, format: (feet: number) => string) =>
  text.replace(/\{(\d+)\}/g, (_, feet: string) => format(Number(feet)))

/** The lines are written in Spanish order. The actions and the conditions are read by their name. */
export const sortedByName = (lines: readonly Line[], language: SheetLanguage): Line[] =>
  [...lines].sort((a, b) => a.name[language].localeCompare(b.name[language], language))
