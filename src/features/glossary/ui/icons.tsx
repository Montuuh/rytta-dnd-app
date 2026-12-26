import { createElement } from 'react'
import type { GlossaryEntry } from '../domain/catalog'
import { entryGlyph } from './entry-glyph'

export function EntryIcon({ entry, size }: { entry: GlossaryEntry; size: number }) {
  return createElement(entryGlyph(entry), { size, 'aria-hidden': true })
}
