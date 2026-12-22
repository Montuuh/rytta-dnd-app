import { describe, expect, it } from 'vitest'
import rows from '../../../../tests/fixtures/srd/glossary/index.json'
import spanish from '../../../../tests/fixtures/srd/glossary/es.json'
import english from '../../../../tests/fixtures/srd/glossary/en.json'
import { entryBodySchema, type EntryBody, type GlossaryEntry } from '@/features/glossary'
import { answerOf } from './answer'
import type { SearchText } from './text'
import type { SearchEntry } from './types'

const parsed = (bodies: Record<string, unknown>): Record<string, EntryBody> =>
  Object.fromEntries(
    Object.entries(bodies)
      .filter(([id]) => id.startsWith('spell.'))
      .map(([id, body]) => [id, entryBodySchema.parse(body)]),
  )
const library = { es: parsed(spanish), en: parsed(english) }
type Language = keyof typeof library
const ids = Object.keys(library.es)

const bare = (id: string) => id.replace('spell.', '')
const plain = (text: string) => text.replace(/\*+/g, '')
const main = (body: EntryBody) =>
  body.blocks.flatMap((block) => (block.t === 'p' && !block.lead ? [plain(block.x)] : [])).join(' ')
const whole = (body: EntryBody) =>
  body.blocks.flatMap((block) => (block.t === 'p' ? [plain(block.x)] : [])).join(' ')

/** The answer of one spell, its facts by name. */
function answer(id: string, language: Language) {
  const row = rows.find((one) => one.id === id)!
  const entry = {
    id,
    category: 'spell',
    source: 'srd',
    name: row[language],
    spell: { level: 1, school: 'evocation', classes: [], concentration: false, ritual: false },
  } as unknown as GlossaryEntry
  const { text, facts } = answerOf(
    { id, kind: 'rule', name: entry.name, source: { kind: 'rule', entry } } as SearchEntry,
    { language, bodies: library[language], nameOf: () => null },
  )
  const read = (value: SearchText) =>
    typeof value === 'string' ? value : `${value.key} ${Object.values(value.params).join(' ')}`
  return {
    text: String(text),
    facts: Object.fromEntries(
      facts.map(({ label, value }) => [
        read(label).trim().replace('search.fact.', ''),
        read(value).trim(),
      ]),
    ),
  }
}

/** Read one by one: the first sentence is how the blast looks, and nothing it says is lost. */
const flourishes = [
  ...['acid-arrow', 'acid-splash', 'befuddlement', 'burning-hands', 'chromatic-orb'],
  ...['circle-of-death', 'cone-of-cold', 'dissonant-whispers', 'eldritch-blast'],
  ...['finger-of-death', 'fire-bolt', 'fireball', 'flame-strike', 'freezing-sphere', 'harm'],
  ...['ice-knife', 'ice-storm', 'lightning-bolt', 'poison-spray', 'ray-of-frost'],
  ...['ray-of-sickness', 'sacred-flame', 'shatter', 'shocking-grasp', 'sorcerous-burst'],
  ...['starry-wisp', 'sunburst', 'thunderwave', 'vicious-mockery', 'vitriolic-sphere'],
]
/** The target only gets better saves with these: they ask for none. */
const saveIsAGift = ['beacon-of-hope', 'gaseous-form', 'haste']
/** Dice of harm that is not what the spell does: to its caster, to a burning web, taken away. */
const harmAside = [
  ...['contact-other-plane', 'dimension-door', 'meld-into-stone', 'web'],
  ...['ray-of-enfeeblement', 'resistance'],
]

describe.each(['es', 'en'] as const)('RYT-257 the answer of every spell (%s)', (language) => {
  const all = ids.map((id) => ({
    id: bare(id),
    body: library[language][id]!,
    ...answer(id, language),
  }))

  it('covers the 339 spells of the SRD', () => expect(all).toHaveLength(339))

  it('keeps the first sentence, which says what the spell does', () => {
    const firstOf = (body: EntryBody) => main(body).split(/(?<=[.!?:])\s/)[0]!
    const lost = all.filter(({ body, text }) => !text.startsWith(firstOf(body))).map(({ id }) => id)
    expect(lost.sort()).toEqual([...flourishes].sort())
  })

  it('starts at who suffers it when it leaves out how a blast looks', () => {
    const acts = language === 'es' ? /salvación|ataque de conjuro/ : /saving throw|spell attack/
    for (const { id, text } of all.filter((one) => flourishes.includes(one.id)))
      expect(text.split(/(?<=[.!?])\s/)[0], id).toMatch(acts)
  })

  it('says that you must attack', () => {
    const attacks = all.filter(({ body }) => body.spell?.attack)
    expect(attacks).toHaveLength(21)
    for (const { id, facts, body } of attacks)
      expect(facts.attack, id).toBe(`search.attack.${body.spell!.attack}`)
  })

  it('says what the target saves with, and only when it has to', () => {
    const silent = all
      .filter(({ body, facts }) => body.spell?.save && !facts.save)
      .map(({ id }) => id)
    expect(silent).toEqual(saveIsAGift)
    for (const { id, facts, body } of all.filter((one) => one.facts.save))
      for (const ability of facts.save!.replace(/^\S+ /, '').split(' / '))
        expect(whole(body).replace(/ /g, ''), id).toContain(ability)
  })

  it('says the harm with the dice of the text', () => {
    const harm =
      language === 'es'
        ? /\d+d\d+[^.]{0,30}daño|daño[^.]{0,40}\d+d\d+/
        : /\d+d\d+[^.]{0,30}damage|damage[^.]{0,40}\d+d\d+/
    const silent = all
      .filter(({ body, facts }) => harm.test(main(body)) && !facts.damage)
      .map(({ id }) => id)
    expect(silent.sort()).toEqual([...harmAside].sort())
    for (const { id, facts, body } of all)
      for (const dice of facts.damage?.match(/\d+d\d+/g) ?? [])
        expect(whole(body), id).toContain(dice)
  })

  it('says its range always, and how long it lasts unless it is over at once', () => {
    for (const { id, facts, body } of all) {
      expect(facts.range, id).toBe(body.spell!.range)
      expect(Boolean(facts.duration), id).toBe(!/^Instant/.test(body.spell!.duration))
    }
  })
})

describe('RYT-257 the numbers of a spell', () => {
  it.each([
    ['fireball', { damage: '8d6 de fuego', area: 'Esfera de 6 m de radio' }],
    ['fire-bolt', { attack: 'search.attack.ranged', damage: '1d10 de fuego' }],
    ['ice-knife', { damage: '1d10 perforante y 2d6 de frío', save: 'search.save.plain Destreza' }],
    ['spirit-guardians', { damage: '3d8 radiante o 3d8 necrótico' }],
    ['arcane-sword', { damage: '4d12 de fuerza + mod.' }],
    // The caster chooses among five kinds.
    ['glyph-of-warding', { damage: '5d8' }],
    ['delayed-blast-fireball', { damage: '12d6 de fuego', area: 'Esfera de 6 m de radio' }],
    // The stat line says Strength, which the target only gets better at.
    ['conjure-animals', { save: 'search.save.plain Destreza' }],
    ['symbol', { save: 'search.save.plain Sabiduría / Constitución' }],
    ['lightning-bolt', { area: 'Línea de 30 × 1,5 m', save: 'search.save.half Destreza' }],
    ['shield', { time: 'Reacción', duration: '1 asalto' }],
  ])('%s', (id, facts) => expect(answer(`spell.${id}`, 'es').facts).toMatchObject(facts))

  it('names no kind of harm for a spell that protects from it', () => {
    for (const id of ['stoneskin', 'aura-of-life', 'mind-blank'])
      expect(answer(`spell.${id}`, 'es').facts.damage).toBeUndefined()
  })

  it.each([
    ['knock', 'Elige un objeto que puedas ver dentro del alcance. Un objetivo que'],
    [
      'arcane-lock',
      'Tocas una puerta, ventana, portón, recipiente o trampilla cerrados y se cierra',
    ],
    [
      'freedom-of-movement',
      'Tocas a una criatura voluntaria. Hasta que termine el conjuro, el mov',
    ],
    ['mage-hand', 'Conjuras una mano espectral flotante'],
    ['nondetection', 'Hasta que termine el conjuro, escondes'],
    ['phantom-steed', 'Una criatura equina'],
    ['fire-bolt', 'Haz un ataque de conjuro a distancia'],
    ['fireball', 'Todas las criaturas situadas en una esfera de 6 m de radio'],
  ])('%s says what it does', (id, start) =>
    expect(answer(`spell.${id}`, 'es').text.startsWith(start)).toBe(true),
  )
})
