import type { GlyphIcon } from './create-glyph'

/** A drawing in the middle of a sentence, just before its word: it says nothing on its own. */
export function WordGlyph({ icon: Icon, size = 16 }: { icon: GlyphIcon; size?: number }) {
  return (
    <Icon
      size={size}
      aria-hidden="true"
      style={{ display: 'inline-block', verticalAlign: '-0.2em', marginInlineEnd: '0.3em' }}
    />
  )
}
