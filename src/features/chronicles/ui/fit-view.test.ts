import { describe, expect, it } from 'vitest'
import { apart, keepShortWords, type Box } from './fit-view'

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

describe('keepShortWords', () => {
  it('binds a one-letter word to the word after it', () => {
    expect(keepShortWords('La Mano Hundida y el puerto')).toBe('La Mano Hundida y el puerto')
    expect(keepShortWords('A la costa o al mar')).toBe('A la costa o al mar')
    expect(keepShortWords('Eryndor')).toBe('Eryndor')
  })
})
