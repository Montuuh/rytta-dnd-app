import { describe, expect, it } from 'vitest'
import { mapKinds, mapThemes } from '../domain/generator'
import { decalArt, doorArt, effectArt, floorArt, wallArt } from './map-art'
import { artUrls, doorLeafOf, materialsOf, sampleOf } from './materials'

describe('map art (RYT-068)', () => {
  // The files shipped in public/, listed without loading them.
  const shipped = new Set(
    Object.keys(import.meta.glob('/public/tabletop/**/*.webp')).map((path) =>
      path.replace('/public/', ''),
    ),
  )

  it('ships every listed tile and decal sheet, and lists every one shipped', () => {
    const listed = [
      ...Object.keys(floorArt).map((n) => `tabletop/textures/floors/${n}.webp`),
      ...Object.keys(wallArt).map((n) => `tabletop/textures/walls/${n}.webp`),
      ...Object.keys(effectArt).map((n) => `tabletop/textures/effects/${n}.webp`),
      ...Object.keys(decalArt).map((n) => `tabletop/decals/${n}.webp`),
      ...doorArt.map((n) => `tabletop/doors/${n}.webp`),
      ...['warm', 'cold'].map((n) => `tabletop/lights/${n}.webp`),
    ]
    for (const file of listed) expect(shipped.has(file), file).toBe(true)
    const art = [...shipped].filter(
      (f) => !f.startsWith('tabletop/props/') && !f.startsWith('tabletop/textures/thumbs/'),
    )
    expect(art.sort()).toEqual(listed.sort())
    // Every floor and wall has the small copy the generator's samples use.
    for (const n of Object.keys(floorArt))
      expect(shipped.has(`tabletop/textures/thumbs/floors/${n}.webp`), n).toBe(true)
    for (const n of Object.keys(wallArt))
      expect(shipped.has(`tabletop/textures/thumbs/walls/${n}.webp`), n).toBe(true)
  })

  it('paints every theme of every kind with shipped pictures only', () => {
    for (const kind of mapKinds)
      for (const theme of mapThemes[kind]) {
        const urls = artUrls({ options: { kind, theme } })
        expect(urls.length, `${kind} ${theme}`).toBeGreaterThan(3)
        for (const url of urls)
          expect(shipped.has(url.replace(/^.*?tabletop\//, 'tabletop/')), url).toBe(true)
      }
  })

  it('hangs a warm or a blue torch picture on the walls of built rooms only', () => {
    const lights = (kind: (typeof mapKinds)[number], theme: string) =>
      artUrls({ options: { kind, theme: theme as never } })
        .filter((url) => url.includes('/lights/'))
        .map((url) => url.replace(/^.*lights\//, ''))
    expect(lights('dungeon', 'stone')).toEqual(['warm.webp'])
    expect(lights('dungeon', 'ice')).toEqual(['cold.webp'])
    expect(lights('crypt', 'crypt')).toEqual(['warm.webp', 'cold.webp'])
    expect(lights('cave', 'rock')).toEqual([])
    expect(lights('tavern', 'oak')).toEqual([])
  })

  it('keeps the damage types of spell areas painted', () => {
    for (const damage of [
      'fire',
      'cold',
      'lightning',
      'thunder',
      'acid',
      'poison',
      'necrotic',
      'radiant',
      'force',
    ])
      expect(damage in effectArt, damage).toBe(true)
  })

  it('samples every theme with shipped thumbnails', () => {
    for (const kind of mapKinds)
      for (const theme of mapThemes[kind]) {
        const sample = sampleOf({ options: { kind, theme } })
        for (const url of [sample.floor, sample.wall, sample.pool, sample.ground])
          if (url) expect(shipped.has(url.replace(/^.*?tabletop\//, 'tabletop/')), url).toBe(true)
        expect(sample.tone, `${kind} ${theme}`).toMatch(/^#[0-9a-f]{6}$/)
      }
    // A tavern's sample shows its hall, not the grass outside.
    expect(sampleOf({ options: { kind: 'tavern', theme: 'oak' } }).floor).toMatch(
      /planks-oak\.webp$/,
    )
  })

  it('gives themes their own look and a kind default for unknown themes', () => {
    expect(materialsOf({ options: { kind: 'cave', theme: 'ice' } }).floor).toBe('ice')
    expect(materialsOf({ options: { kind: 'cave', theme: 'oak' } }).floor).toBe('cave-rock')
    expect(materialsOf({ options: { kind: 'dungeon' } }).wall).toBe('wall-dungeon-stone')
    // Underground maps keep the outside dark: no texture is ever listed for it.
    for (const kind of ['dungeon', 'crypt', 'cave'] as const)
      for (const theme of mapThemes[kind]) {
        const { rock } = materialsOf({ options: { kind, theme } })
        const lum = (hex: string) => {
          const n = parseInt(hex.slice(1), 16)
          return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)
        }
        expect(lum(rock.base), `${kind} ${theme}`).toBeLessThan(30)
        expect(lum(rock.light), `${kind} ${theme}`).toBeLessThan(60)
      }
  })
})

describe('RYT-284 the doors of a place', () => {
  it('gives each theme with doors a leaf of its own material, and a cave what somebody piled up', () => {
    expect(doorLeafOf({ kind: 'dungeon', theme: 'temple' })).toBe('bronze')
    expect(doorLeafOf({ kind: 'dungeon', theme: 'volcanic' })).toBe('iron')
    expect(doorLeafOf({ kind: 'tavern', theme: 'walnut' })).toBe('walnut')
    for (const theme of mapThemes.cave)
      expect(doorLeafOf({ kind: 'cave', theme })).toBe('barricade')
    for (const kind of ['dungeon', 'crypt', 'tavern'] as const)
      for (const theme of mapThemes[kind])
        expect(doorLeafOf({ kind, theme }), `${kind}/${theme}`).not.toBe('barricade')
  })

  it('is known to the server, which sends the table only the kinds and themes it lists', () => {
    const [sql] = Object.values(
      import.meta.glob<string>('/supabase/migrations/20270310120000_map_setting.sql', {
        query: '?raw',
        import: 'default',
        eager: true,
      }),
    )
    for (const word of [...mapKinds, ...Object.values(mapThemes).flat()])
      expect(sql, word).toContain(`''${word}''`)
  })

  it('falls back to the default theme of the kind, then to the ground', () => {
    expect(doorLeafOf({ kind: 'crypt', theme: null })).toBe('stone')
    expect(doorLeafOf({ kind: 'crypt', theme: 'gone' })).toBe('stone')
    expect(doorLeafOf({ kind: 'constructor', theme: 'x', ground: 'stone' })).toBe('oak')
    expect(doorLeafOf({ kind: null, ground: 'grass' })).toBe('planks')
  })
})
