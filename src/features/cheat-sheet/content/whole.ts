import type { EntryBody, IndexRow } from '@/features/glossary'
import { loadPart } from '@/shared/lib/failed-parts'
import type { SheetLanguage } from './lines'

/** The rules of the sheet as the Glossary has them, in both languages (ADR 082). */
export type WholeRules = {
  rows: IndexRow[]
  bodies: Record<SheetLanguage, Partial<Record<string, EntryBody>>>
}

let whole: Promise<WholeRules> | null = null

/** Both languages at once: whoever changes theirs without signal still reads them. */
export function loadWholeRules(): Promise<WholeRules> {
  whole ??= loadPart(() =>
    Promise.all([
      import('./whole-index.json'),
      import('./whole-es.json'),
      import('./whole-en.json'),
    ]),
  ).then(
    ([rows, es, en]) =>
      // Written by scripts/glossary/cheat-sheet.mjs; content.test.ts checks them against its source.
      ({ rows: rows.default, bodies: { es: es.default, en: en.default } }) as unknown as WholeRules,
  )
  whole.catch(() => {
    whole = null
  })
  return whole
}
