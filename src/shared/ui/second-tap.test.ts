import { expect, it } from 'vitest'
import { isSecondTap } from './second-tap'

it('RYT-265 only a press by hand on the same spot is a second tap', () => {
  const first = { x: 200, y: 700 }
  expect(isSecondTap(first, { x: 206, y: 694, byHand: true })).toBe(true)
  expect(isSecondTap(first, { x: 200, y: 640, byHand: true })).toBe(false)
  expect(isSecondTap(first, { x: 200, y: 700, byHand: false })).toBe(false)
})
