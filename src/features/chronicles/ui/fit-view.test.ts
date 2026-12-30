import { describe, expect, it } from 'vitest'
import { apart, pack, clearOf, keepShortWords, type Box } from './fit-view'

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
})
const moved = (cards: Box[]) =>
  apart(cards).map((s, i) => box(cards[i]!.left + s.x, cards[i]!.top + s.y, 160, 100))
const clear = (cards: Box[], gap: number) =>
  cards.every((a, i) =>
    cards
      .slice(i + 1)
      .every(
        (b) =>
          a.right + gap <= b.left + 0.01 ||
          b.right + gap <= a.left + 0.01 ||
          a.bottom + gap <= b.top + 0.01 ||
          b.bottom + gap <= a.top + 0.01,
      ),
  )

describe('apart', () => {
  it('leaves cards that stand apart where they are', () => {
    expect(apart([box(0, 0, 160, 100), box(200, 0, 160, 100)])).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ])
  })

  it('steps two overlapping cards apart, half each, the shorter way', () => {
    const shift = apart([box(0, 0, 160, 100), box(20, 80, 160, 100)])
    expect(shift[0]!.x).toBe(0)
    expect(shift[1]!.y - shift[0]!.y).toBe(28)
    expect(shift[0]!.y).toBe(-14)
  })

  it('steps to the sides first where the map is wide and low', () => {
    const cards = [box(0, 0, 200, 50), box(80, 20, 200, 50)]
    expect(apart(cards)[0]!.x).toBe(0)
    const shift = apart(cards, 8, 0.2)
    expect(shift[0]!.y).toBe(0)
    expect(shift[1]!.x - shift[0]!.x).toBe(128)
  })

  it('clears a cluster of cards laid close together', () => {
    const cards = [
      box(400, 300, 160, 100),
      box(430, 330, 160, 100),
      box(380, 360, 160, 100),
      box(450, 280, 160, 100),
    ]
    expect(clear(moved(cards), 8)).toBe(true)
  })
})

describe('pack', () => {
  const pane = box(0, 0, 1000, 400)
  const bar = box(0, 0, 1000, 100)
  const cards = Array.from({ length: 11 }, (_, i) => box(400 + (i % 3) * 60, 20 + i * 30, 180, 50))
  const still = cards.map(() => ({ x: 0, y: 0 }))

  it('leaves alone what already reads', () => {
    expect(pack([box(10, 120, 180, 50)], [{ x: 0, y: 0 }], [bar], pane)).toBeNull()
  })

  it('sets every card in rows clear of the tools and of each other, inside the pane', () => {
    const dock = box(0, 260, 220, 140)
    const { shifts: shift, over } = pack(cards, still, [bar, dock], pane)!
    expect(over).toBe(0)
    expect(pack(cards, still, [bar, dock], box(0, 0, 420, 400))!.over).toBeGreaterThan(0)
    const now = cards.map((c, i) => ({
      left: c.left + shift[i]!.x,
      top: c.top + shift[i]!.y,
      right: c.right + shift[i]!.x,
      bottom: c.bottom + shift[i]!.y,
    }))
    const meets = (a: (typeof now)[number], b: (typeof now)[number]) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    for (const [i, a] of now.entries()) {
      expect(a.left).toBeGreaterThanOrEqual(0)
      expect(a.right).toBeLessThanOrEqual(1000)
      expect(a.bottom).toBeLessThanOrEqual(400)
      expect(meets(a, bar) || meets(a, dock)).toBe(false)
      for (const b of now.slice(i + 1)) expect(meets(a, b)).toBe(false)
    }
  })
})

describe('keepShortWords', () => {
  it('binds a one-letter word to the word after it', () => {
    expect(keepShortWords('La Mano Hundida y el puerto')).toBe('La Mano Hundida y el puerto')
    expect(keepShortWords('A la costa o al mar')).toBe('A la costa o al mar')
    expect(keepShortWords('Eryndor')).toBe('Eryndor')
  })
})

describe('clearOf', () => {
  const room = { width: 350, height: 500 }
  const strip = box(12, 440, 200, 44)
  const under = (people: Box[], { x, y }: { x: number; y: number }, tools = [strip]) =>
    people.filter((b) =>
      tools.some(
        (tool) =>
          b.left + x < tool.right &&
          b.right + x > tool.left &&
          b.top + y < tool.bottom &&
          b.bottom + y > tool.top,
      ),
    ).length

  it('leaves a view where nobody is covered as it is', () => {
    expect(clearOf([box(100, 100, 60, 80)], [strip], room)).toEqual({ x: 0, y: 0 })
  })
  it('moves the least that uncovers whoever is under the tools', () => {
    const people = [box(100, 100, 60, 80), box(120, 420, 60, 70)]
    const shift = clearOf(people, [strip], room)
    expect(under(people, shift)).toBe(0)
    expect(shift).toEqual({ x: 0, y: -56 })
  })
  it('keeps in the pane whoever was whole in it when another way is as clear', () => {
    // Up would push the first one out of the top: they go to the side of the tools instead.
    const people = [box(200, 10, 60, 80), box(150, 420, 60, 70)]
    const shift = clearOf(people, [strip], room)
    expect(under(people, shift)).toBe(0)
    expect(10 + shift.y).toBeGreaterThanOrEqual(0)
  })
  it('leaves no sliver of whoever it uncovers at the edge of the pane', () => {
    // Half out already: down is the shortest way, and it goes on until they are out of sight.
    const person = box(100, 460, 60, 70)
    const { x, y } = clearOf([box(100, 100, 60, 80), person], [strip], room)
    const top = person.top + y
    const left = person.left + x
    const inSight = top + 70 <= room.height && left >= 0 && left + 60 <= room.width
    expect(inSight || top >= room.height || left >= room.width).toBe(true)
  })
  it('never brings somebody from outside the pane under them', () => {
    const people = [box(120, 420, 60, 70), box(120, 510, 60, 70)]
    expect(under(people, clearOf(people, [strip], room))).toBe(0)
  })
})
