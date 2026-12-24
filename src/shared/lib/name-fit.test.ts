import { expect, it } from 'vitest'
import { nameFit } from './name-fit'

it('judges a name by its longest word', () => {
  expect(nameFit('Bea')).toBeUndefined()
  expect(nameFit('Ana de la Torre')).toBeUndefined()
  expect(nameFit('Bartolomé')).toBe('small')
  expect(nameFit('Maximiliano de Úbeda')).toBe('cut')
})
