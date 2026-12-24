import { describe, expect, it } from 'vitest'
import { markAt, placeFaces, valueAt, type RulerBox } from './place-faces'

/** The leaf of Pruebas in each frame: its width without the hinge and its letters. */
const frames: Record<string, RulerBox> = {
  'a 360 phone': { width: 347, letter: 16 },
  'a 390 phone': { width: 377, letter: 16 },
  'a 390 phone at 150%': { width: 377, letter: 24 },
  'over a tablet': { width: 426, letter: 16 },
  'the side': { width: 330, letter: 15.5 },
  whole: { width: 246, letter: 14 },
}
const phone = frames['a 360 phone']!

describe('the ruler', () => {
  it.each(Object.entries(frames))('goes from 5 to 30 and back in %s', (_, box) => {
    for (let value = 5; value <= 30; value += 1)
      expect(valueAt(markAt(value, box), box)).toBe(value)
    expect(valueAt(0, box)).toBe(5)
    expect(valueAt(box.width, box)).toBe(30)
    expect(valueAt(-80, box)).toBe(5)
  })
})

describe.each(Object.entries(frames))('the faces in %s', (_, box) => {
  const parties = [
    [15],
    [15, 13, 12, 11],
    [12, 12, 12, 12],
    [10, 11, 12, 13, 14, 15, 16],
    [30, 30, 30, 30, 30, 30, 30],
    [5, 5, 5, 30, 30, 30, 5],
    [14, 9, 14, 22, 14, 10, 18, 13, 11],
  ]
  it.each(parties.map((values) => [values.join(' '), values] as const))('%s', (_, values) => {
    const { places, size, rows, room } = placeFaces(values, box)
    expect(places).toHaveLength(values.length)
    expect(size).toBeGreaterThanOrEqual(32)
    expect(size).toBeLessThanOrEqual(54)
    expect(size).toBeLessThanOrEqual(room)
    for (const { x } of places) {
      expect(x - room / 2).toBeGreaterThanOrEqual(-0.01)
      expect(x + room / 2).toBeLessThanOrEqual(box.width + 0.01)
    }
    places.forEach((one, at) => {
      expect(one.mark).toBe(markAt(values[at]!, box))
      for (const [index, other] of places.entries()) {
        if (index === at) continue
        // No face covers another of its row, and no stem runs behind a face.
        if (one.row === other.row) expect(Math.abs(one.x - other.x)).toBeGreaterThanOrEqual(size)
        else expect(Math.abs(one.x - other.x)).toBeGreaterThanOrEqual(size / 2)
        // Nor do two stems cross.
        if (values[at]! < values[index]!) expect(one.x).toBeLessThan(other.x)
        if (values[at] === values[index] && at < index) expect(one.x).toBeLessThan(other.x)
      }
    })
    expect(new Set(places.map(({ row }) => row)).size).toBeLessThanOrEqual(rows)
  })
})

describe('the room of the faces', () => {
  it('is one row for seven on a 360 phone, and two in the narrow leaf of the whole sheet', () => {
    const seven = [10, 11, 12, 13, 14, 15, 16]
    expect(placeFaces(seven, phone)).toMatchObject({ rows: 1, size: 46 })
    expect(placeFaces(seven, frames.whole!).rows).toBe(2)
    expect(placeFaces(seven.slice(0, 4), frames.whole!)).toMatchObject({ rows: 1, size: 40 })
  })
  it('puts a lone face over its own mark', () => {
    const [face] = placeFaces([17], phone).places
    expect(face?.x).toBe(face?.mark)
  })
  it('sends what is over 30 to the end of the ruler', () => {
    expect(placeFaces([34], phone).places[0]?.mark).toBe(markAt(30, phone))
  })
})
