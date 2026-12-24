import { describe, expect, it } from 'vitest'
import { holdUnits } from './use-wording'

describe('numbers and their units', () => {
  it('stay on one line, and only those', () => {
    expect(holdUnits('a 1,5 m o menos; 45 km al día')).toBe(
      'a 1,5\u00a0m o menos; 45\u00a0km al día',
    )
    expect(holdUnits('within 5 feet, 4 mph, with 1 HP')).toBe(
      'within 5\u00a0feet, 4\u00a0mph, with 1\u00a0HP',
    )
    expect(holdUnits('30 cm × tu puntuación; 3 más')).toBe('30\u00a0cm × tu puntuación; 3 más')
  })
})
