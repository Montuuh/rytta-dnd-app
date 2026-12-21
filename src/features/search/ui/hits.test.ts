import { describe, expect, it } from 'vitest'
import { nameParts } from './hits'

const marked = (name: string, query: string) =>
  nameParts(name, query)
    .map(({ text, hit }) => (hit ? `[${text}]` : text))
    .join('')

describe('what a name says of the words typed', () => {
  it.each([
    ['Agarrado', 'AGARRÁDO', '[Agarrado]'],
    ['Poción de curación', 'pocion', '[Poción] de curación'],
    ['Muro de fuego', 'bola de fuego', 'Muro de [fuego]'],
    ['Bola de fuego', 'bola fuego', '[Bola de fuego]'],
    [
      'Bola de fuego de explosión retardada',
      'bola de fuego',
      '[Bola de fuego] de explosión retardada',
    ],
    ['Fuego y otra vez fuego', 'fuego', '[Fuego] y otra vez [fuego]'],
    // Inside a word only when no word starts with it.
    ['Contrahechizo', 'hechizo', 'Contra[hechizo]'],
    ['Bola de fuego', 'bola de fugo', '[Bola] de fuego'],
    ['Agarrado', '', 'Agarrado'],
  ])('%s, %s', (name, query, expected) => expect(marked(name, query)).toBe(expected))
  it('never loses a letter of the name', () => {
    const name = 'Straße «Ñandú» İ'
    expect(
      nameParts(name, 'nandu')
        .map(({ text }) => text)
        .join(''),
    ).toBe(name)
  })
})
