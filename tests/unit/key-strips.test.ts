import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path.replaceAll('\\', '/'), root), 'utf8')

// RYT-271: a strip that does not fit slides and says at which edge more of it waits; `tabRow` tells it.
describe('every strip of keys', () => {
  const strips = globSync('src/**/*.tsx', { cwd: root }).flatMap((path) =>
    [...read(path).matchAll(/<[A-Za-z.]+\b(?:(?!<[A-Za-z])[\s\S])*?\bkey-strip\b[^>]*>/g)].map(
      ([tag]) => [path, tag] as const,
    ),
  )
  it('is known here', () => expect(strips.length).toBeGreaterThan(20))
  it.each(strips)('slides by tabRow in %s', (_path, tag) => {
    expect(tag).toContain('ref={tabRow}')
  })
})

// RYT-272: forced colours take a gradient away. What floats must never be left without a ground.
describe('every body of the materials', () => {
  const css = read('src/app/materials.css')
  const bodies = [...css.matchAll(/--(\w+)-body:\s*([^;]+);/g)]
  it.each(bodies.map(([, name, value]) => [name!, value!.replace(/\s+/g, ' ')]))(
    '%s ends in a plain colour',
    (name, value) => {
      // The theme's plain colour lies under the metal, and nowhere else.
      const under = name === 'metal' ? '--app-accent' : `--${name}-2`
      expect(value).toMatch(new RegExp(`^linear-gradient\\(.*\\) var\\(${under}\\)$`))
    },
  )
  it('are five, and none is followed by another colour where it is used', () => {
    expect(bodies).toHaveLength(5)
    for (const path of globSync('src/**/*.css', { cwd: root }))
      expect(read(path), path).not.toMatch(/var\(--(?:page|leather|metal|wax|sunk)-body\) var\(/)
  })
})
