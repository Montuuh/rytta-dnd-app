import { createElement, forwardRef } from 'react'
import type { LucideIcon, LucideProps } from 'lucide-react'

/** The type of both families, so one map may hold a silhouette or a line icon. */
export type GlyphIcon = LucideIcon

const named = (props: object) =>
  Object.keys(props).some((key) => key.startsWith('aria-') || key === 'role' || key === 'title')

/**
 * A filled silhouette of the game with the props of a Lucide icon. What only means something on a
 * line (`strokeWidth`, `absoluteStrokeWidth`) is accepted and does nothing.
 */
export function createGlyph(name: string, path: string): GlyphIcon {
  const Glyph = forwardRef<SVGSVGElement, LucideProps>(function Glyph(
    { size = 24, color, className, children, strokeWidth, absoluteStrokeWidth, ...rest },
    ref,
  ) {
    void strokeWidth
    void absoluteStrokeWidth
    return createElement(
      'svg',
      {
        ref,
        xmlns: 'http://www.w3.org/2000/svg',
        viewBox: '0 0 512 512',
        width: size,
        height: size,
        fill: color ?? 'currentColor',
        className: `glyph glyph-${name}${className ? ` ${className}` : ''}`,
        ...(!children && !named(rest) && { 'aria-hidden': true }),
        ...rest,
      },
      createElement('path', { d: path }),
      children,
    )
  })
  Glyph.displayName = name
  return Glyph
}
