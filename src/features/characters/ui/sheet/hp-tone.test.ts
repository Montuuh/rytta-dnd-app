import i18next, { type TFunction } from 'i18next'
import { beforeAll, describe, expect, it } from 'vitest'
import { sheetEn } from '@/shared/i18n/sheet-en'
import { sheetEs } from '@/shared/i18n/sheet-es'
import { deathWords } from './hp-tone'

const words = i18next.createInstance()
const say = (language: string, death_successes: number, death_failures: number) =>
  deathWords(words.getFixedT(language) as TFunction, { death_successes, death_failures })

describe('the words of the death saves', () => {
  beforeAll(() =>
    words.init({
      keySeparator: false,
      nsSeparator: false,
      resources: { es: { translation: sheetEs }, en: { translation: sheetEn } },
    }),
  )
  it('agree each with its own count', () => {
    expect(say('es', 1, 2)).toBe('Agonizando: 1 éxito, 2 fallos')
    expect(say('es', 0, 1)).toBe('Agonizando: 0 éxitos, 1 fallo')
    expect(say('en', 2, 1)).toBe('Dying: 2 successes, 1 failure')
  })
  it('say the end without counts', () => {
    expect(say('es', 3, 1)).toBe('Estable')
    expect(say('es', 1, 3)).toBe('Muerto')
  })
})
