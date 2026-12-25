import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { GlyphIcon } from './create-glyph'
import { glyphCredits } from './credits'

export const draw = (icon: GlyphIcon, props = {}) =>
  renderToStaticMarkup(createElement(icon, props))

/** For the tests of the maps: the drawing of each key, or what is wrong with it. */
export function drawings(map: Record<string, GlyphIcon>) {
  return Object.entries(map).map(([key, icon]) => {
    const markup = draw(icon)
    const name = /class="glyph glyph-([\w-]+)"/.exec(markup)?.[1]
    if (!name) return markup.includes('class="lucide') ? `line:${key}` : `nothing:${key}`
    if (!/<path d="[^"]{8,}/.test(markup)) return `nothing:${key}`
    return glyphCredits[name] ? name : `uncredited:${name}`
  })
}
export const wrong = (found: string[]) =>
  found.filter((name) => /^(nothing|uncredited):/.test(name))
/** Every key has a silhouette, credited, and no two share one. */
export const allDifferent = (map: Record<string, GlyphIcon>) => {
  const found = drawings(map)
  return found.every((name) => !name.includes(':')) && new Set(found).size === found.length
}
