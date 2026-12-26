import { describe, expect, it } from 'vitest'
import rows from '../../../../tests/fixtures/srd/glossary/index.json'
import spanish from '../../../../tests/fixtures/srd/glossary/es.json'
import english from '../../../../tests/fixtures/srd/glossary/en.json'
import corrections from '../../../../scripts/glossary/es-corrections.json'
import { entryBodySchema, type EntryBody, type GlossaryEntry } from '@/features/glossary'
import { answerOf } from './answer'
import { isChecked, markOf, paragraphsOf } from './checked-spells'
import { spellEffect, type SpellEffect } from './spell'
import { line } from './text'
import type { SearchEntry } from './types'

const parsed = (bodies: Record<string, unknown>): Record<string, EntryBody> =>
  Object.fromEntries(
    Object.entries(bodies)
      .filter(([id]) => id.startsWith('spell.'))
      .map(([id, body]) => [id.replace('spell.', ''), entryBodySchema.parse(body)]),
  )
const library = { es: parsed(spanish), en: parsed(english) }
type Language = keyof typeof library
const languages = ['es', 'en'] as const
const ids = Object.keys(library.es)

const read = (id: string, language: Language) => {
  const body = library[language][id]!
  return spellEffect(body.spell!, paragraphsOf(body), language, true)
}
const main = (id: string, language: Language) =>
  paragraphsOf(library[language][id]!)
    .filter(({ lead }) => lead === null)
    .map(({ text }) => text)
    .join(' ')

/** The same fact in one language: abilities and kinds by their English name, sizes in feet. */
const inEnglish: Record<string, string> = {
  Fuerza: 'Strength',
  Destreza: 'Dexterity',
  Constitución: 'Constitution',
  Inteligencia: 'Intelligence',
  Sabiduría: 'Wisdom',
  Carisma: 'Charisma',
  'de ácido': 'Acid',
  'de frío': 'Cold',
  'de fuego': 'Fire',
  'de fuerza': 'Force',
  'de relámpago': 'Lightning',
  'de trueno': 'Thunder',
  'de veneno': 'Poison',
  contundente: 'Bludgeoning',
  cortante: 'Slashing',
  perforante: 'Piercing',
  necrótico: 'Necrotic',
  psíquico: 'Psychic',
  radiante: 'Radiant',
}
const shapeNames: [RegExp, string][] = [
  [/^Cilindro|Cylinder$/, 'Cylinder'],
  [/^Cubo|Cube$/, 'Cube'],
  [/^Cuadrado|square$/, 'square'],
  [/^Cono|Cone$/, 'Cone'],
  [/^Emanación|Emanation$/, 'Emanation'],
  [/^Línea|Line$/, 'Line'],
  // "Se propaga en un radio de 18 m" is the English 60-foot-radius Sphere.
  [/^Esfera|^Radio|Sphere$/, 'Sphere'],
]
function facts({ attack, save, damage, area, grows }: SpellEffect, language: Language) {
  const word = (text: string) => inEnglish[text] ?? text
  const [, dice = '', kind = ''] = damage?.match(/^(\d+d\d+(?: \+ \d+)?) (.+)$/) ?? []
  const feet = (area?.match(/\d+(?:,\d+)?/g) ?? []).map((size) => {
    const value = Number(size.replace(',', '.'))
    return Math.round(language === 'es' ? value / 0.3 : value)
  })
  return {
    attack,
    save: save && `${word(save.ability)}${save.half ? ', half' : ''}`,
    damage: damage && `${dice} ${word(kind)}`,
    area: area && `${shapeNames.find(([name]) => name.test(area))![1]} ${feet.join(' x ')}`,
    grows: grows && `${grows.what} at ${grows.levels.join(', ')}`,
  }
}
const table = ids.map((id) => ({
  id,
  es: facts(read(id, 'es'), 'es'),
  en: facts(read(id, 'en'), 'en'),
}))

describe('RYT-257 the numbers read out of a spell’s text', () => {
  it('are the same in both languages for the 339 spells of the SRD', () => {
    expect(table).toHaveLength(339)
    for (const { id, es, en } of table) expect(es, id).toEqual(en)
  })

  it('stand, every one of them, in the sentence that resolves the spell', () => {
    const resolves = {
      es: /tirada de s ?alvación de|ataque de conjuro/,
      en: /saving throw|spell attack/,
    }
    for (const language of languages)
      for (const id of ids) {
        const { attack, save, damage, area } = read(id, language)
        const sentences = main(id, language).split(/(?<=[.!?])\s+/)
        const roll = sentences.findIndex((sentence) => resolves[language].test(sentence))
        const [near, after] = [sentences.slice(roll, roll + 1), sentences.slice(roll, roll + 5)]
        const name = `${id} (${language})`
        if (attack || save) expect(roll, name).toBeGreaterThanOrEqual(0)
        if (save && !attack) expect(near[0]!.replace(/ /g, ''), name).toContain(save.ability)
        // The only dice of the whole text, said with the roll or right after it.
        if (damage) {
          expect(after.slice(0, 2).join(' '), name).toContain(damage.match(/\d+d\d+/)![0])
          expect(main(id, language).match(/\d+d(?!20\b)\d+/g), name).toHaveLength(1)
        }
        if (area)
          for (const size of area.match(/\d+(?:,\d+)?/g)!)
            expect(sentences.slice(0, Math.max(roll, 0) + 1).join(' '), name).toContain(size)
      }
  })

  it('say half on a save whenever the harm is shown and the text halves it', () => {
    const halves = { es: /mitad/, en: /\bhalf\b/ }
    for (const language of languages)
      for (const id of ids) {
        const { save, damage } = read(id, language)
        if (save && damage)
          expect(save.half, `${id} (${language})`).toBe(halves[language].test(main(id, language)))
        if (save && !damage) expect(save.half, id).toBe(false)
      }
  })

  it('say of every cantrip that they grow, and when, or are not shown', () => {
    const cantrips = rows.filter((row) => row.cat === 'spell' && row.lv === 0)
    expect(cantrips.length).toBeGreaterThan(20)
    const grown: string[] = []
    for (const { id: rowId } of cantrips) {
      const id = rowId.replace('spell.', '')
      for (const language of languages) {
        const { damage, grows } = read(id, language)
        const raise = paragraphsOf(library[language][id]!).find(({ lead }) =>
          /Mejora de truco|Cantrip Upgrade/.test(lead ?? ''),
        )
        const name = `${id} (${language})`
        if (damage) expect(grows, name).toEqual({ what: 'damage', levels: [5, 11, 17] })
        if (!raise) expect(grows, name).toBeNull()
        if (grows && language === 'es') grown.push(id)
        const { facts: shown } = card(id, language, { level: 0 })
        const levels = language === 'es' ? '5, 11 y 17' : '5, 11, and 17'
        for (const { label, value } of shown)
          if (JSON.stringify(label).includes('fact.damage'))
            expect(value, name).toEqual(line('search.grows', { value: damage!, levels }))
      }
    }
    // Eldritch Blast grows in beams and Spare the Dying in range; the rest, in dice.
    expect(grown.sort()).toEqual(
      [
        ...['acid-splash', 'chill-touch', 'eldritch-blast', 'fire-bolt', 'poison-spray'],
        ...['ray-of-frost', 'sacred-flame', 'shocking-grasp', 'spare-the-dying', 'starry-wisp'],
        'vicious-mockery',
      ].sort(),
    )
    // Growth nobody can read: the dice would be right only for a beginner.
    const { spell } = library.es['fire-bolt']!
    const unread = paragraphsOf(library.es['fire-bolt']!).map((paragraph) =>
      paragraph.lead ? { ...paragraph, text: 'El daño aumenta con tu nivel.' } : paragraph,
    )
    expect(spellEffect(spell!, unread, 'es', true)).toMatchObject({ damage: null, grows: null })
  })

  it('are left out when they could mean something else', () => {
    // The cloud's 18 m are not the bolt's reach, and a storm adds dice.
    expect(facts(read('call-lightning', 'es'), 'es')).toMatchObject({ damage: null, area: null })
    for (const id of ['arcane-hand', 'earthquake', 'moonbeam', 'web', 'heat-metal'])
      expect(facts(read(id, 'es'), 'es'), id).toEqual({
        attack: null,
        save: null,
        damage: null,
        area: null,
        grows: null,
      })
    for (const id of ['vitriolic-sphere', 'flame-strike', 'ice-knife', 'dragons-breath'])
      expect(read(id, 'en').damage, id).toBeNull()
    // The save that ends it, not one against it.
    expect(read('power-word-stun', 'es').save).toBeNull()
    // The bite comes round every turn.
    expect(read('faithful-hound', 'es')).toMatchObject({ save: null, damage: null })
    // The flame is thrown, and the breath let out, with a later action.
    expect(read('produce-flame', 'es')).toMatchObject({ attack: null, damage: null })
    expect(read('dragons-breath', 'es')).toMatchObject({ save: null, area: null })
    // Advantage on a save asks for none.
    for (const id of ['haste', 'beacon-of-hope', 'gaseous-form'])
      expect(read(id, 'es').save, id).toBeNull()
  })

  it('are these, and any change of them is read by a person', async () => {
    const lines = table
      .filter(({ es }) => Object.values(es).some(Boolean))
      .map(({ id, es }) =>
        [id, es.attack, es.save, es.damage, es.area, es.grows]
          .map((fact) => fact ?? '-')
          .join(' | '),
      )
    const count = (fact: 'attack' | 'save' | 'damage' | 'area') =>
      table.filter(({ es }) => es[fact]).length
    await expect(
      [
        'spell | attack | save | damage | area (feet) | grows',
        ...lines,
        '',
        `attack ${count('attack')}, save ${count('save')}, damage ${count('damage')}, area ${count('area')}, spells ${lines.length} of ${table.length}`,
        '',
      ].join('\n'),
    ).toMatchFileSnapshot('./__fixtures__/spell-facts.txt')
  })
})

describe('RYT-257 the numbers of a text nobody compared', () => {
  const fireball = library.es.fireball!
  const edited = (from: string, to: string): EntryBody => ({
    ...fireball,
    blocks: fireball.blocks.map((block) =>
      block.t === 'p' ? { ...block, x: block.x.replace(from, to) } : block,
    ),
  })
  const labels = (entryId: string, body: EntryBody, language: Language = 'es') =>
    card('fireball', language, { entryId, body }).facts.map(({ label }) => label)
  const structured = [line('search.fact.range')]

  it('marks exactly the texts of the SRD that read the same in both languages', async () => {
    const marked = table
      .filter(
        ({ es, en }) =>
          Object.values(es).some(Boolean) && JSON.stringify(es) === JSON.stringify(en),
      )
      .map(
        ({ id }) => `  "spell.${id}": ["${markOf(library.es[id]!)}", "${markOf(library.en[id]!)}"]`,
      )
    await expect(`{\n${marked.join(',\n')}\n}\n`).toMatchFileSnapshot('./checked-spells.json')
    expect(isChecked({ id: 'spell.fireball', source: 'srd' }, fireball, 'es')).toBe(true)
    expect(labels('spell.fireball', fireball)).toContainEqual(line('search.fact.damage'))
  })

  it('stay for the published text whose split words are not corrected yet, with the same numbers', () => {
    const spells = corrections.filter(({ id }) => id.startsWith('spell.'))
    /** The text with each correction undone, at every place where its word could have been split. */
    const undone = (id: string) =>
      spells
        .filter((one) => one.id === id)
        .reduce<EntryBody[]>(
          (bodies, { field, before, after }) => {
            const [, at, part] = field.split('.')
            if (part !== 'x' || typeof before !== 'string') return bodies
            return bodies.flatMap((body) => {
              const block = body.blocks[Number(at)]
              if (block?.t !== 'p') return []
              const pieces = block.x.split(String(after))
              return pieces.slice(1).map((_, k): EntryBody => {
                const x = [
                  pieces.slice(0, k + 1).join(String(after)),
                  pieces.slice(k + 1).join(String(after)),
                ].join(before)
                return { ...body, blocks: body.blocks.with(Number(at), { ...block, x }) }
              })
            })
          },
          [library.es[id.slice(6)]!],
        )
    const ids = [...new Set(spells.map(({ id }) => id))].filter((id) => {
      const body = library.es[id.slice(6)]!
      return (
        isChecked({ id, source: 'srd' }, body, 'es') &&
        undone(id).some((old) => markOf(old) !== markOf(body))
      )
    })
    expect(ids).toHaveLength(10)
    for (const id of ids) {
      const old = undone(id).find((body) => isChecked({ id, source: 'srd' }, body, 'es'))
      expect(old, id).toBeDefined()
      const facts = (body: EntryBody) => card(id.slice(6), 'es', { entryId: id, body }).facts
      expect(facts(old!)).toEqual(facts(library.es[id.slice(6)]!))
    }
  })

  it('of another pack are left to its text, which gets their room', () => {
    // The very text of the SRD, 8d6 and all: what counts is whose it is.
    const answer = card('fireball', 'es', { entryId: 'spell.a1b2c3d4--fireball', body: fireball })
    expect(answer.facts.map(({ label }) => label)).toEqual(structured)
    expect(String(answer.text)).toContain('8d6')
    expect(answer.lines).toBe(15)
  })

  it('are gone from a spell of the SRD as soon as its text changes, in that language', () => {
    expect(labels('spell.fireball', edited('8d6', '10d6'))).toEqual(structured)
    expect(labels('spell.fireball', edited('objetos', 'enseres'))).toEqual(structured)
    // A text that only exists in the other language is not the one compared either.
    for (const fact of ['save', 'damage', 'area'] as const)
      expect(labels('spell.fireball', library.en.fireball!)).not.toContainEqual(
        line(`search.fact.${fact}`),
      )
  })
})

const card = (
  id: string,
  language: Language,
  over: { entryId?: string; body?: EntryBody; level?: number } = {},
) => {
  const row = rows.find((one) => one.id === `spell.${id}`)!
  const entry = {
    id: over.entryId ?? row.id,
    category: 'spell',
    source: 'srd',
    name: row[language],
    spell: {
      level: over.level ?? row.lv,
      school: 'evocation',
      classes: [],
      concentration: false,
      ritual: false,
    },
  } as unknown as GlossaryEntry
  return answerOf(
    { id, kind: 'rule', name: entry.name, source: { kind: 'rule', entry } } as SearchEntry,
    {
      language,
      bodies: { [entry.id]: over.body ?? library[language][id]! },
      nameOf: () => null,
    },
  )
}

/** A line holds this many characters or more, at 390 px and at 150% text too. */
const perLine = 26

describe('RYT-257 the text of a spell', () => {
  const firstOf = (id: string, language: Language) => main(id, language).split(/(?<=[.!?:])\s/)[0]!

  it.each(languages)(
    'keeps its first sentence, unless it is how a blast looks (%s)',
    (language) => {
      const left = ids.filter(
        (id) => !String(card(id, language).text).startsWith(firstOf(id, language)),
      )
      // Read one by one: nothing they say is lost, and their harm stands beside the text.
      expect(left.sort()).toEqual(
        [
          ...['acid-splash', 'befuddlement', 'burning-hands', 'circle-of-death', 'cone-of-cold'],
          ...['dissonant-whispers', 'eldritch-blast', 'finger-of-death', 'fire-bolt', 'fireball'],
          ...['freezing-sphere', 'harm', 'lightning-bolt', 'poison-spray', 'ray-of-frost'],
          ...['ray-of-sickness', 'sacred-flame', 'shatter', 'shocking-grasp', 'starry-wisp'],
          ...['thunderwave', 'vicious-mockery'],
        ].sort(),
      )
      for (const id of left) expect(read(id, language).damage, id).not.toBeNull()
    },
  )

  it.each([
    ['web', 'tendrá el estado de apresada'],
    ['hypnotic-pattern', 'tendrán el estado de hechizadas'],
    ['awaken', 'El objetivo obtiene una Inteligencia de 10'],
    ['instant-summons', 'podrás emplear una acción de magia'],
    ['true-polymorph', 'La criatura adopta la forma'],
    ['power-word-stun', 'tendrá el estado de aturdido'],
    ['wall-of-fire', '5d8 de daño de fuego'],
    ['knock', 'se abre'],
    ['arcane-lock', 'se cierra mágicamente'],
    ['freedom-of-movement', 'no se ve afectado por el terreno difícil'],
    ['mage-hand', 'Conjuras una mano espectral'],
    ['call-lightning', '3d10 de daño de relámpago'],
    ['arcane-sword', 'ataque de conjuro cuerpo a cuerpo'],
    ['scorching-ray', 'por cada rayo'],
  ])('%s reaches its effect inside the lines it is given', (id, effect) => {
    const answer = card(id, 'es')
    // The first one of a visit arrives late and has only the room kept for it.
    for (const { text, lines } of [answer, answer.late!]) {
      const at = String(text).indexOf(effect)
      expect(at).toBeGreaterThanOrEqual(0)
      expect(at + effect.length).toBeLessThanOrEqual(lines! * perLine)
    }
  })

  it('a spell with no numbers gets as far as what comes of it', () => {
    const { text, lines } = card('instant-summons', 'es')
    const effect = 'aparecerá en tu mano'
    expect(String(text).indexOf(effect) + effect.length).toBeLessThanOrEqual(lines! * perLine)
  })

  /**
   * What the text says of a save or an attack and of its result, read apart from the code: from the
   * first sentence that asks for the roll, those after it that name a success or a failure.
   */
  const outcome = {
    es: {
      roll: /(?:tirada de s ?alvación|ataque de conjuro)/,
      notAsked: /ventaja en|resistencia|bonificador|contra muerte|CD de s/,
      result: /^(?:Además, )?(?:Si (?:la |lo )?(?:supera|falla|acierta)[ns]?|Sufrirá)/,
      stop: /prueba de|repit|repet|otra tirada|tres veces/,
    },
    en: {
      roll: /saving throw|spell attack/,
      notAsked: /dvantage on|resistance|bonus to|Death Saving|save DC|1d4/,
      result:
        /^(?:On (?:a )?(?:failed|successful|hit|miss)|(?:A|The) creature takes [^.]* on a failed)/,
      stop: /check|repeat|another|three times/,
    },
  }
  it.each(languages)(
    'reaches what comes of the roll in every spell that asks one (%s)',
    (language) => {
      const { roll, notAsked, result, stop } = outcome[language]
      let asked = 0
      for (const id of ids) {
        const sentences = main(id, language).split(/(?<=[.!?][)”]?|:)\s+(?=\p{Lu})/u)
        const at = sentences.findIndex((one) => roll.test(one) && !notAsked.test(one))
        if (at === -1) continue
        const answer = card(id, language)
        if (read(id, language).save?.half) continue
        asked += 1
        const after = sentences.slice(at + 1, at + 6)
        const end = after.findIndex((one) => stop.test(one) || roll.test(one))
        const last = (end === -1 ? after : after.slice(0, end))
          .filter((one) => result.test(one))
          .at(-1)
        const said = last ?? sentences[at]!
        for (const [when, { text, lines }] of [
          ['at once', answer],
          ['late', answer.late!],
        ] as const) {
          const found = String(text).indexOf(said)
          expect(found, `${id}, ${when}: ${said}`).toBeGreaterThanOrEqual(0)
          expect(found + said.length, `${id}, ${when}`).toBeLessThanOrEqual(lines! * perLine)
        }
      }
      expect(asked).toBeGreaterThan(100)
    },
  )

  it('shows where it skips from what a spell makes to what it does', () => {
    expect(String(card('web', 'es').text)).toMatch(
      /^Conjuras una masa de telarañas [^.]*\. \[…\] La/,
    )
  })
})
