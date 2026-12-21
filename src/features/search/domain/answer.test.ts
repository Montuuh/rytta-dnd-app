import { createInstance, type i18n as I18n } from 'i18next'
import { Search } from 'lucide-react'
import { beforeAll, describe, expect, it } from 'vitest'
import rows from '../../../../tests/fixtures/srd/glossary/index.json'
import bodiesJson from '../../../../tests/fixtures/srd/glossary/es.json'
import bodiesEnJson from '../../../../tests/fixtures/srd/glossary/en.json'
import { entryBodySchema, type EntryBody, type GlossaryEntry } from '@/features/glossary'
import { en } from '@/shared/i18n/en'
import { es } from '@/shared/i18n/es'
import { answerOf, glossOf, type AnswerContext } from './answer'
import { announcement, kindLabel, markLabel, type SearchText } from './text'
import { searchKinds, type SearchEntry, type SearchKind, type SearchSource } from './types'

let i18n: I18n
beforeAll(async () => {
  i18n = createInstance()
  await i18n.init({
    resources: { es: { translation: es }, en: { translation: en } },
    lng: 'es',
    fallbackLng: false,
    keySeparator: false,
    interpolation: { escapeValue: false },
  })
})
const say = (text: SearchText | null) =>
  text === null || typeof text === 'string' ? text : String(i18n.t(text.key, text.params))

const nameOf = (id: string) => rows.find((row) => row.id === id)?.es ?? null
const bodies: Record<string, EntryBody> = Object.fromEntries(
  Object.entries(bodiesJson).map(([id, body]) => [id, entryBodySchema.parse(body)]),
)
const bodiesEn: Record<string, EntryBody> = Object.fromEntries(
  Object.entries(bodiesEnJson).map(([id, body]) => [id, entryBodySchema.parse(body)]),
)
const context: AnswerContext = { language: 'es', bodies, nameOf }

const entryOf = <K extends SearchKind>(
  kind: K,
  name: string,
  source: Extract<SearchSource, { kind: K }>,
) => ({ id: name, kind, name, also: [], words: '', text: '', source }) as unknown as SearchEntry
const rule = (id: string, over: Partial<GlossaryEntry> = {}) => {
  const row = rows.find((one) => one.id === id)!
  const entry = { id, category: row.cat, source: 'srd', name: row.es, ...over } as GlossaryEntry
  return entryOf('rule', row.es, { kind: 'rule', entry })
}
const spell = (id: string, level: number) =>
  rule(id, {
    spell: { level, school: 'evocation', classes: [], concentration: false, ritual: false },
  })

/** The card as it reads, in Spanish. */
const card = (entry: SearchEntry, from: AnswerContext = context) => {
  const answer = answerOf(entry, from)
  return {
    label: say(answer.label),
    text: say(answer.text),
    facts: answer.facts.map(({ label, value }) => [say(label), say(value)]),
  }
}

describe('RYT-257 the best match, already readable', () => {
  it('condition: its summary and how to be rid of it', () => {
    const { label, text, facts } = card(rule('condition.grappled'))
    expect([label, text]).toEqual(['Estado', bodies['condition.grappled']!.summary])
    expect(facts.map(([name]) => name)).toEqual(['Escapar', 'Fin'])
  })

  it('action and rule: the summary and up to two facts, without markup', () => {
    const dodge = card(rule('action.dodge'))
    expect(dodge.label).toBe('Acción')
    expect(dodge.facts).toHaveLength(2)
    expect(card(rule('rule.cover')).facts).toHaveLength(1)
    for (const id of ['action.dodge', 'rule.cover', 'spell.fireball'])
      expect(JSON.stringify(card(rule(id)))).not.toContain('*')
  })

  it('spell: save, range and time, and the text from where it says what it does', () => {
    const fireball = card(spell('spell.fireball', 3))
    expect(fireball.label).toBe('Conjuro nivel 3')
    expect(fireball.facts).toEqual([
      ['Salvación', 'Destreza'],
      ['Alcance', '45 m'],
      ['Tiempo', 'Acción'],
    ])
    expect(fireball.text!.slice(0, 200)).toContain('8d6')
    expect(card(spell('spell.shield', 1)).facts.at(-1)).toEqual(['Tiempo', 'Reacción'])
    expect(fireball.text!.length).toBeLessThanOrEqual(401)
    expect(fireball.text!.endsWith('…')).toBe(true)
    expect(card(spell('spell.fire-bolt', 0)).label).toBe('Truco')
  })

  it.each([
    // Damage.
    ['fireball', 'Todas las criaturas situadas en una esfera de 6 m', 'Each creature in a 20-foot'],
    ['fire-bolt', 'Si acierta, el objetivo recibe 1d10', 'On a hit, the target takes 1d10'],
    ['magic-missile', 'Cada dardo inflige 1d4 + 1', 'A dart deals 1d4 + 1'],
    // Healing.
    ['cure-wounds', 'Una criatura a la que toques recupera', 'A creature you touch regains'],
    ['healing-word', 'Una criatura de tu elección', 'A creature of your choice'],
    ['revivify', 'La criatura revive con 1 punto de golpe', 'That creature revives with 1 Hit'],
    // Control.
    ['hold-person', 'El objetivo deberá superar', 'The target must succeed on a Wisdom'],
    ['counterspell', 'La criatura hace una tirada', 'The creature makes a Constitution'],
    ['sleep', 'Todas las criaturas de tu elección', 'Each creature of your choice'],
    ['bane', 'Hasta tres criaturas', 'Up to three creatures'],
    // Help.
    ['bless', 'Siempre que un objetivo', 'Whenever a target makes'],
    ['haste', 'Hasta que el conjuro termine, la velocidad', 'Until the spell ends, the target’s'],
    [
      'guidance',
      'Hasta que el conjuro termine, la criatura añade 1d4',
      'Until the spell ends, the',
    ],
    ['misty-step', 'Una niebla plateada', 'Briefly surrounded'],
    // Nothing to measure: from the start.
    ['invisibility', 'Una criatura a la que tocas', 'A creature you touch has'],
    ['mage-armor', 'Tocas a una criatura voluntaria', 'You touch a willing creature'],
    ['shield', 'Una barrera imperceptible', 'An imperceptible barrier'],
  ])('spell %s starts at its effect in both languages', (id, spanish, english) => {
    const start = (from: AnswerContext) => String(card(spell(`spell.${id}`, 1), from).text)
    expect(start(context).startsWith(spanish), start(context).slice(0, 80)).toBe(true)
    const inEnglish = start({ ...context, language: 'en', bodies: bodiesEn })
    expect(inEnglish.startsWith(english), inEnglish.slice(0, 80)).toBe(true)
  })

  it('a rule whose text has not loaded: the name alone, until it does', () => {
    const waiting = answerOf(rule('condition.grappled'), { ...context, bodies: null })
    expect(waiting).toMatchObject({ headword: 'Agarrado', text: null, facts: [], partial: true })
    const missing = answerOf(rule('condition.grappled'), { ...context, bodies: {} })
    expect(missing.partial).toBe(false)
  })

  it('house rule: its summary, or the opening of its text', () => {
    const house = (summary: string) =>
      entryOf('house', 'Marea viva', {
        kind: 'house',
        entry: { category: 'rule' } as GlossaryEntry,
        homebrew: {
          summary,
          body: 'Sube el agua.\n\nCada seis horas.',
          facts: [{ label: 'Dura', value: 'Una hora' }],
        } as NonNullable<GlossaryEntry['homebrew']>,
      })
    expect(card(house('Sube.'))).toEqual({
      label: 'De la casa',
      text: 'Sube.',
      facts: [['Dura', 'Una hora']],
    })
    expect(card(house('')).text).toBe('Sube el agua. Cada seis horas.')
  })

  it('item: its description and where it is', () => {
    const item = (quantity: number, equipped = false) =>
      entryOf('item', 'Cuerda', {
        kind: 'item',
        itemId: 'i',
        characterId: 'c',
        description: 'Quince metros.',
        quantity,
        equipped,
      })
    expect(card(item(1))).toEqual({
      label: 'Tu objeto',
      text: 'Quince metros.',
      facts: [['Dónde', 'En tu mochila']],
    })
    expect(card(item(3)).facts).toEqual([['Dónde', 'En tu mochila · ×3']])
    expect(card(item(1, true)).facts).toEqual([['Dónde', 'Equipado']])
  })

  it('creature: armor, hit points and challenge', () => {
    const goblin = (cr: string | null) =>
      entryOf('creature', 'Goblin', { kind: 'creature', key: 'srd:goblin', ac: 15, hp: 10, cr })
    expect(card(goblin('1/4')).text).toBe('CA 15 · 10 PG · VD 1/4')
    expect(card(goblin(null)).text).toBe('CA 15 · 10 PG')
  })

  it('storeroom item: its description', () => {
    const wand = entryOf('store', 'Varita', {
      kind: 'store',
      definitionId: 'd',
      description: '',
      rarity: 'rare',
    })
    expect(card(wand)).toEqual({ label: 'Almacén', text: null, facts: [] })
    expect(say(glossOf(wand, 'es'))).toBe('Raro')
  })

  it('quest: its status and the next open objective', () => {
    const quest = entryOf('quest', 'Fuego en los muelles', {
      kind: 'quest',
      questId: 'q',
      status: 'active',
      next: 'Vigilar el muelle',
    })
    expect(card(quest).facts).toEqual([
      ['Estado', 'Activa'],
      ['Pendiente', 'Vigilar el muelle'],
    ])
  })

  it('person or faction: role and place', () => {
    const who = (faction: boolean) =>
      entryOf('person', 'Nadia', {
        kind: 'person',
        personId: 'p',
        faction,
        role: 'Farera',
        place: 'La Puerta de Sal',
      })
    expect(card(who(false))).toEqual({
      label: 'Persona',
      text: 'Farera',
      facts: [['Lugar', 'La Puerta de Sal']],
    })
    expect(card(who(true)).label).toBe('Facción')
  })

  it('shop good: the shop and the price; a shop: its name', () => {
    const shop = (sold: { listingId: string; shop: string; price: number } | null) =>
      entryOf('shop', 'Varita', { kind: 'shop', shopId: 's', sold })
    const good = shop({ listingId: 'l', shop: 'Almacén del puerto', price: 90.5 })
    expect(card(good).facts).toEqual([
      ['Tienda', 'Almacén del puerto'],
      ['Precio', '90,50 po'],
    ])
    expect(say(glossOf(good, 'es'))).toBe('Almacén del puerto · 90,50 po')
    expect(card(shop(null))).toEqual({ label: 'Tienda', text: null, facts: [] })
  })

  it('character: the class; panel, action and screen: the name alone', () => {
    const ilse = entryOf('character', 'Ilse', {
      kind: 'character',
      characterId: 'c',
      className: 'Maga',
      sheet: true,
    })
    expect(card(ilse)).toEqual({ label: 'Personaje', text: 'Maga', facts: [] })
    const label = (place: 'panel' | 'action' | 'screen') =>
      card(entryOf('go', 'Dados', { kind: 'go', to: '/', icon: Search, place }))
    expect(label('panel')).toEqual({ label: 'Panel', text: null, facts: [] })
    expect([label('action').label, label('screen').label]).toEqual(['Acción', 'Pantalla'])
  })
})

describe('RYT-257 the words around the results', () => {
  it('names every kind and mark in both languages', () => {
    const labels = [
      ...searchKinds.map(kindLabel),
      ...(['hidden', 'done', 'closed', 'archived'] as const).map(markLabel),
    ]
    for (const label of labels) {
      const { key } = label as { key: keyof typeof es }
      expect([es[key], en[key]].every(Boolean), key).toBe(true)
    }
    expect(say(markLabel('hidden'))).toBe('Oculto para los jugadores')
  })

  it('announces the count, the wait or the absence', () => {
    const read = (state: 'idle' | 'found' | 'waiting' | 'none', found = 0) =>
      say(announcement({ state, found }, ' cuerda '))
    expect(read('idle')).toBeNull()
    expect(read('found', 1)).toBe('1 resultado')
    expect(read('found', 12)).toBe('12 resultados')
    expect(read('waiting')).toBe('Buscando…')
    expect(read('none')).toBe('Nada coincide con «cuerda».')
  })

  it('gives a spell row its level', () => {
    expect(say(glossOf(spell('spell.wall-of-fire', 4), 'es'))).toBe('Conjuro de nivel 4')
    expect(say(glossOf(rule('condition.grappled'), 'es'))).toBe('Estado')
  })
})
