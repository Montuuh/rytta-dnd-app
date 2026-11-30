import { describe, expect, it } from 'vitest'
import { packTitle, packWhenShared, withPack } from './pack-label'

const tasha = { title_en: "Tasha's Cauldron", title_es: 'El caldero de Tasha' }
const phb = { title_en: "Player's Handbook 2024", title_es: 'Manual del Jugador 2024' }
const options = [
  { key: 'champion', name: 'Campeón' },
  { key: 'd81fcf21--psi-warrior', name: 'Guerrero psiónico', pack: tasha },
  { key: '981befc9--psi-warrior', name: 'Guerrero Psiónico', pack: phb },
  { key: '981befc9--battle-master', name: 'Maestro de batalla', pack: phb },
]

describe('pack label', () => {
  it('names the pack only of options that share a name', () => {
    const packOf = packWhenShared(options, (item) => item.name, 'es')
    expect(options.map(packOf)).toEqual([
      null,
      'El caldero de Tasha',
      'Manual del Jugador 2024',
      null,
    ])
    expect(withPack('Guerrero psiónico', packOf(options[1]!))).toBe(
      'Guerrero psiónico · El caldero de Tasha',
    )
    expect(withPack('Campeón', null)).toBe('Campeón')
  })
  it('leaves same-named options of one pack to their own names', () => {
    const one = [
      { key: 'a', name: 'Mago de guerra', pack: phb },
      { key: 'b', name: 'Mago de guerra', pack: phb },
    ]
    expect(one.map(packWhenShared(one, (item) => item.name, 'es'))).toEqual([null, null])
  })
  it('reads the title in the interface language, the other one when empty', () => {
    expect(packTitle(tasha, 'en-GB')).toBe("Tasha's Cauldron")
    expect(packTitle({ title_en: 'Only English', title_es: '' }, 'es')).toBe('Only English')
  })
})
