import { expect, it } from 'vitest'
import { clearPlaces, keepPlaces } from './places'

const things = (keys: string) => [...keys].map((key) => ({ key }))
const read = (places: { thing: { key: string }; gone: boolean }[]) =>
  places.map(({ thing, gone }) => (gone ? `(${thing.key})` : thing.key)).join('')

it('what goes leaves its place empty where it was', () => {
  const table = keepPlaces([], things('abcd'))
  expect(read(table)).toBe('abcd')
  expect(read(keepPlaces(table, things('acd')))).toBe('a(b)cd')
  expect(read(keepPlaces(table, things('bcd')))).toBe('(a)bcd')
  const two = keepPlaces(keepPlaces(table, things('acd')), things('ad'))
  expect(read(two)).toBe('a(b)(c)d')
  expect(read(clearPlaces(two))).toBe('ad')
})
it('what comes back, or comes new, lies where the table says', () => {
  const gap = keepPlaces(keepPlaces([], things('abc')), things('ac'))
  expect(read(keepPlaces(gap, things('bac')))).toBe('bac')
  expect(read(keepPlaces(gap, things('nac')))).toBe('na(b)c')
})
