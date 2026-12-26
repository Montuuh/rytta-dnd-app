import { describe, expect, it } from 'vitest'
import en from '../../../../tests/fixtures/srd/glossary/en.json'
import es from '../../../../tests/fixtures/srd/glossary/es.json'
import index from '../../../../tests/fixtures/srd/glossary/index.json'
import { entryBodySchema, indexRowSchema, type EntryBody } from '@/features/glossary'
import { combatSections } from './combat'
import { conditionLines } from './conditions'
import { writeDistances, type Both, type SheetLanguage } from './lines'
import { roadSections, travelPace } from './road'
import {
  damageByLevel,
  difficulties,
  innPrices,
  objectArmor,
  objectHitPoints,
  type SheetCell,
  type SheetTable,
} from './tables'
import { wholeBodies, wholeEntries, wholeRows } from './whole-entries'
import wholeEn from './whole-en.json'
import wholeEs from './whole-es.json'
import wholeIndex from './whole-index.json'

const languages = ['es', 'en'] as const
const bodies = { es, en } as unknown as Record<SheetLanguage, Record<string, EntryBody>>
const lines = [
  ...combatSections.flatMap((section) => section.lines),
  ...conditionLines,
  ...roadSections.flatMap((section) => section.lines),
]
const tables: SheetTable[] = [objectArmor, objectHitPoints, damageByLevel, innPrices]

const write = {
  es: (feet: number) => `${String((feet * 3) / 10).replace('.', ',')} m`,
  en: (feet: number) => `${feet} feet`,
}
const read = (text: Both, language: SheetLanguage) =>
  writeDistances(text[language], write[language])
const tablesOf = (id: string, language: SheetLanguage) =>
  bodies[language][id]!.blocks.filter((block) => block.t === 'table')
const factsOf = (id: string, language: SheetLanguage) =>
  (bodies[language][id]!.facts ?? []).map(([, text]) => text).join(' ')
const textOf = (id: string, language: SheetLanguage) =>
  [
    bodies[language][id]!.summary,
    factsOf(id, language),
    ...bodies[language][id]!.blocks.flatMap((block) => (block.t === 'p' ? [block.x] : [])),
  ].join(' ')

/** Dice and numbers, and the ones written as words. "1,5 m" is one number, "20d6" one roll. */
const numbers = (text: string) =>
  text
    .toLowerCase()
    .replace(/\b1d20\b/g, 'd20')
    .match(/\d+d\d+|(?<![\w,.])d\d+|\d+(?:[.,]\d+)?/g) ?? []
const counts = {
  es: /\b(?:dos|tres|cuatro|cinco|seis|mitad|doble)\b/gi,
  en: /\b(?:two|three|four|five|six|hal[fv]|double|twice)/gi,
}
const counted = (text: string, language: SheetLanguage) =>
  (text.match(counts[language]) ?? []).map((word) => word.toLowerCase().replace('halv', 'half'))

describe('RYT-268 texts of the cheat sheet', () => {
  it('has both languages in every text, short enough to read at a glance', () => {
    const all: [string, Both, number][] = [
      ...lines.flatMap((line): [string, Both, number][] => [
        [line.id, line.name, 26],
        [line.id, line.text, 155],
        // What a leaf of the whole sheet holds: four lines of its narrowest column.
        ...(line.glance ? ([[line.id, line.glance.text, 115]] as [string, Both, number][]) : []),
        ...(line.glance?.name
          ? ([[line.id, line.glance.name, 15]] as [string, Both, number][])
          : []),
      ]),
      ...[...combatSections, ...roadSections].flatMap((section): [string, Both, number][] =>
        [section.title, section.glance].flatMap((title): [string, Both, number][] =>
          title ? [[section.id, title, 30]] : [],
        ),
      ),
      ['pace', travelPace.title, 30],
      ...travelPace.rows.flatMap((row): [string, Both, number][] =>
        [row.name, row.hour, row.day, row.glance, row.text].map((text) => [row.id, text, 60]),
      ),
      ...difficulties.steps.map((step): [string, Both, number] => [`dc ${step.dc}`, step.name, 20]),
      ...tables.flatMap((table): [string, Both, number][] =>
        [
          table.title,
          ...(table.glance ? [table.glance] : []),
          ...table.columns,
          ...table.rows
            .flat()
            .flatMap((cell) => [
              cell.text,
              ...(cell.detail ? [cell.detail] : []),
              ...(cell.glance ? [cell.glance] : []),
            ]),
        ].map((text) => [table.id, text, 30]),
      ),
    ]
    for (const [id, text, most] of all)
      for (const language of languages) {
        const said = read(text, language)
        expect(said.trim(), `${id} ${language}`).toBe(said)
        expect(said.length, `${id} ${language}: ${said}`).toBeGreaterThan(0)
        expect(said.length, `${id} ${language}: ${said}`).toBeLessThanOrEqual(most)
        expect(said, id).not.toMatch(/[{}*]|\bpies\b|\bundefined\b/)
      }
    expect(new Set(lines.map((line) => line.id)).size).toBe(lines.length)
  })

  it('names the actions as the Glossary does, all twelve', () => {
    const rows = index.filter((row) => row.cat === 'action')
    const actions = combatSections.find((section) => section.id === 'actions')!.lines
    expect(actions).toHaveLength(12)
    expect(new Map(actions.map((line) => [line.entry, line.name]))).toEqual(
      new Map(rows.map((row) => [row.id, { es: row.es, en: row.en }])),
    )
  })

  it.each(lines.map((line) => [line.id, line] as const))(
    '%s has no number its entry lacks, and the same in both languages',
    (_, line) => {
      const said = languages.map((language) => {
        const text = read(line.text, language)
        if (line.entry) {
          const whole = textOf(line.entry, language)
          expect(numbers(whole), `${language}: ${text}`).toEqual(
            expect.arrayContaining(numbers(text)),
          )
          expect(counted(whole, language), `${language}: ${text}`).toEqual(
            expect.arrayContaining(counted(text, language)),
          )
        }
        return line.text[language]
      })
      // Jumps use another table in each language, not a conversion.
      if (!/jump/.test(line.id)) expect(numbers(said[0]!)).toEqual(numbers(said[1]!))
    },
  )

  it.each(lines.flatMap((line) => (line.glance ? [[line.id, line, line.glance] as const] : [])))(
    '%s is shorter at a glance, and has no number the line lacks',
    (_, line, { text }) => {
      const length = (words: Both) => read(words, 'es').length + read(words, 'en').length
      expect(length(text)).toBeLessThan(length(line.text))
      for (const language of languages) {
        expect(read(text, language).length).toBeLessThanOrEqual(read(line.text, language).length)
        expect(numbers(read(line.text, language)), text[language]).toEqual(
          expect.arrayContaining(numbers(read(text, language))),
        )
        expect(counted(textOf(line.entry!, language), language), text[language]).toEqual(
          expect.arrayContaining(counted(text[language], language)),
        )
      }
      if (!/jump/.test(line.id)) expect(numbers(text.es)).toEqual(numbers(text.en))
    },
  )

  it('names the same skills in both languages, all of them of the rule', () => {
    const skills = index.filter((row) => row.cat === 'skill')
    const named = (text: string, language: SheetLanguage) =>
      skills.filter((row) => new RegExp(`(?<!\\p{L})${row[language]}(?!\\p{L})`, 'u').test(text))
    for (const line of lines) {
      const [spanish, english] = languages.map((language) =>
        named(line.text[language], language).map((row) => row.id),
      )
      if (line.glance)
        for (const language of languages)
          // Among the other lores nobody takes "Arcano" for anything else.
          expect(
            named(
              line.glance.text[language].replace(/^Arcano/, 'Conocimiento arcano'),
              language,
            ).map((row) => row.id),
            line.id,
          ).toEqual(spanish)
      expect(spanish, line.id).toEqual(english)
      for (const language of languages)
        expect(named(textOf(line.entry!, language), language).map((row) => row.id)).toEqual(
          expect.arrayContaining(spanish!),
        )
    }
    // These two are nothing but their skills: none may be missing.
    for (const id of ['action.search', 'action.study'])
      expect(named(lines.find((line) => line.id === id)!.text.en, 'en')).toEqual(
        named(factsOf(id, 'en'), 'en'),
      )
  })
})

/** Each part of a rule: how the entry says it in English and how both lines say it. */
const rules: [id: string, entry: RegExp, es: RegExp, en: RegExp][] = [
  ['action.attack', /equip or unequip one weapon/, /sacar o guardar un arma/, /draw or stow one/],
  [
    'action.help',
    /with one of your skill or tool proficiencies/,
    /si eres competente/,
    /proficient/,
  ],
  [
    'action.help',
    /Advantage on their next check/,
    /[Vv]entaja .*siguiente prueba/,
    /Advantage on their next check/,
  ],
  [
    'action.help',
    /an enemy within 5 feet: the next attack roll by an ally .* Advantage/,
    /al atacar a un enemigo que tengas a \{5\} o menos/,
    /attack against an enemy within \{5\} of you/,
  ],
  [
    'action.dash',
    /Extra movement equal to your Speed/,
    /otra vez tu velocidad/,
    /move your Speed again/,
  ],
  [
    'action.disengage',
    /doesn’t provoke Opportunity Attacks for the rest of the turn/,
    /no provoca ataques de oportunidad/,
    /doesn’t provoke Opportunity Attacks for the rest of the turn/,
  ],
  ['action.hide', /DC 15 Dexterity \(Stealth\)/, /Sigilo CD 15/, /DC 15 Stealth/],
  [
    'action.hide',
    /Heavily Obscured or behind Three-Quarters or Total Cover, out of enemies’ sight/,
    /sin que te vean: en una zona muy oscura o tras cobertura tres cuartos o completa/,
    /out of enemies’ sight: Heavily Obscured, or behind Three-Quarters or Total Cover/,
  ],
  ['action.hide', /you have the Invisible condition/, /eres invisible/, /you’re Invisible/],
  [
    'action.dodge',
    /Until the start of your next turn, attacks against you have Disadvantage \(if you see/,
    /Hasta tu siguiente turno, te atacan con desventaja si los ves/,
    /Until your next turn, attackers you can see have Disadvantage/,
  ],
  [
    'action.dodge',
    /Dexterity saving throws with Advantage/,
    /salvas DES con ventaja/,
    /Dex saves with Advantage/,
  ],
  [
    'action.influence',
    /DC 15 or the monster’s Intelligence, whichever is higher/,
    /contra 15 o su Inteligencia, lo mayor/,
    /against 15 or its Intelligence, whichever is higher/,
  ],
  [
    'action.influence',
    /Charisma \(.*\) or Wisdom \(Animal Handling\)/,
    /Carisma, o Trato con animales/,
    /Charisma, or Animal Handling/,
  ],
  [
    'action.magic',
    /casting time of an action, or use a feature or magic item that requires the Magic action/,
    /tarde una acción, o usas un rasgo u objeto mágico que la pida/,
    /casting time of an action, or use a feature or magic item that needs/,
  ],
  [
    'action.ready',
    /then your Reaction when the trigger happens/,
    /usas tu reacción/,
    /use your Reaction/,
  ],
  [
    'action.ready',
    /Until the start of your next turn/,
    /antes de tu siguiente turno/,
    /before your next turn/,
  ],
  ['action.utilize', /Use a nonmagical object/, /no sea mágico/, /nonmagical object/],
  [
    'cover.half',
    /Half Cover: \+2 to AC and Dex saves/,
    /^\+2 a la CA y a salvar DES/,
    /^\+2 to AC and Dex saves/,
  ],
  [
    'cover.three-quarters',
    /Three-Quarters: \+5/,
    /^\+5 a la CA y a salvar DES/,
    /^\+5 to AC and Dex saves/,
  ],
  [
    'cover.total',
    /Total: can’t be targeted directly/,
    /No se le puede elegir directamente/,
    /Can’t be targeted directly/,
  ],
  [
    'rule.concentration',
    /When you take damage: Constitution save, DC 10 or half the damage .*, whichever is higher, max 30/,
    /salva CON contra 10 o la mitad del daño, lo mayor; como mucho, 30/,
    /Con save against 10 or half the damage, whichever is higher; 30 at most/,
  ],
  [
    'rule.death-saving-throw',
    /10 or higher succeeds. Three successes: Stable. Three failures: dead/,
    /10 o más, éxito. Tres éxitos, estable; tres fallos, muerto/,
    /10 or higher succeeds. Three successes, Stable; three failures, dead/,
  ],
  [
    'rule.death-saving-throw',
    /A 1 counts as two failures; a 20 means you regain 1 Hit Point/,
    /Un 1 son dos fallos; con un 20 vuelves con 1 PG/,
    /A 1 is two failures; on a 20 you’re back with 1 HP/,
  ],
  [
    'rule.opportunity-attacks',
    /A creature you can see leaves your reach using its action, Bonus Action, Reaction or a speed/,
    /alguien a quien ves sale de tu alcance por sí mismo, no si lo empujan/,
    /a creature you can see leaves your reach by itself, not if it’s pushed/,
  ],
  [
    'rule.opportunity-attacks',
    /Reaction One melee attack/,
    /^Reacción: un ataque cuerpo a cuerpo/,
    /^Reaction: one melee attack/,
  ],
  [
    'rule.unarmed-strike',
    /Str or Dex save \(target’s choice\) against DC 8 \+ Str modifier \+ Proficiency Bonus/,
    /elige y salva FUE o DES contra 8 \+ tu mod\. de FUE \+ competencia/,
    /chooses a Str or Dex save against 8 \+ your Str modifier \+ Proficiency Bonus/,
  ],
  [
    'rule.unarmed-strike',
    /push the target 5 feet away or knock it Prone/,
    /empujado \{5\}, o derribado/,
    /pushed \{5\}, or Prone/,
  ],
  [
    'rule.unarmed-strike',
    /The target can be at most one size larger/,
    /^Hasta un tamaño mayor que tú/,
    /^Up to one size larger/,
  ],
  [
    'rule.grappling',
    /Action: Str \(Athletics\) or Dex \(Acrobatics\) check against the escape DC/,
    /acción: Atletismo o Acrobacias contra la CD del agarre/,
    /action: Athletics or Acrobatics against the escape DC/,
  ],
  [
    'rule.surprise',
    /Disadvantage on your Initiative roll/,
    /Desventaja en tu iniciativa/,
    /Disadvantage on your Initiative roll/,
  ],
  [
    'light.dim',
    /Disadvantage on Wisdom \(Perception\) checks to see/,
    /Desventaja en Percepción para ver/,
    /Disadvantage on Perception to see/,
  ],
  [
    'light.darkness',
    /You have the Blinded condition while trying to see/,
    /como si estuvieras cegado/,
    /You’re Blinded when you try to see/,
  ],
  [
    'hazard.falling',
    /1d6 Bludgeoning per 10 feet fallen, up to 20d6; you land Prone/,
    /1d6 por cada \{10\}, hasta 20d6, y derribado/,
    /1d6 per \{10\}, up to 20d6, and you’re Prone/,
  ],
  [
    'hazard.falling',
    /Into water: Reaction, DC 15 Str \(Athletics\) or Dex \(Acrobatics\) to halve/,
    /Al agua, reacción: CD 15 de Atletismo o Acrobacias para la mitad/,
    /Into water, Reaction: DC 15 Athletics or Acrobatics for half/,
  ],
  [
    'hazard.suffocation',
    /1 \+ Con modifier minutes \(minimum 30 seconds\)/,
    /1 \+ mod\. de CON minutos, al menos 30 segundos/,
    /1 \+ Con modifier minutes, at least 30 seconds/,
  ],
  [
    'hazard.suffocation',
    /\+1 Exhaustion level at the end of each of your turns/,
    /\+1 de cansancio al final de cada turno tuyo/,
    /\+1 Exhaustion at the end of each of your turns/,
  ],
  [
    'rule.long-jump',
    /up to your Strength score if you move at least 10 feet.*only half that distance/,
    /^30 cm × tu puntuación de FUE, con 3 m de carrera. En parado, la mitad/,
    /^As many feet as your Str score, with a 10-foot run-up. Standing, half/,
  ],
  [
    'rule.high-jump',
    /equal to 3 plus your Strength modifier.*at least 10 feet.*only half that distance/,
    /^90 cm \+ 30 cm × tu mod\. de FUE, con 3 m de carrera. En parado, la mitad/,
    /^3 \+ your Str modifier, in feet, with a 10-foot run-up. Standing, half/,
  ],
]

/** What the shorter wordings keep of each rule: without it the result at the table would be another. */
const glances: [id: string, es: RegExp, en: RegExp][] = [
  ['action.attack', /Con un arma o sin armas/, /With a weapon or unarmed/],
  [
    'action.help',
    /^Das ventaja a una prueba, si eres competente/,
    /^Give Advantage on a check, if you’re proficient/,
  ],
  ['action.help', /a un ataque a quien tengas a \{5\}/, /against a foe within \{5\}/],
  ['action.dash', /otra vez tu velocidad/, /your Speed again/],
  ['action.disengage', /no provoca ataques/, /provokes no attacks/],
  ['action.hide', /^Sigilo CD 15 sin que te vean/, /^DC 15 Stealth, unseen/],
  [
    'action.hide',
    /zona muy oscura o cobertura tres cuartos o más/,
    /Three-Quarters or Total Cover, or Heavily Obscured/,
  ],
  ['action.dodge', /con desventaja si los ves/, /Attackers you see: Disadvantage/],
  ['action.dodge', /salvas DES con ventaja/, /Dex saves: Advantage/],
  ['action.study', /Investigación/, /Investigation/],
  ['action.influence', /^Si duda: Carisma o Trato con/, /^If it hesitates: Charisma or Animal/],
  ['action.influence', /CD 15 o su INT si es mayor/, /DC 15 or its Int if higher/],
  ['action.magic', /Conjuro, rasgo u objeto mágico/, /spell, feature or magic item/],
  ['action.ready', /será tu reacción/, /will be your Reaction/],
  ['action.utilize', /no sea mágico/, /nonmagical/],
  ['cover.total', /directamente/, /directly/],
  [
    'rule.concentration',
    /salva CON: 10 o su mitad, lo mayor; máximo 30/,
    /Con save: DC 10, or half the damage if higher; 30 at most/,
  ],
  [
    'rule.death-saving-throw',
    /10 o más, éxito. Tres, estable; tres fallos, muerto. Un 1 son dos fallos; un 20, vuelves con 1 PG/,
    /10\+ is a success. Three, Stable; three failures, dead. A 1 is two failures; on a 20, 1 HP/,
  ],
  [
    'rule.opportunity-attacks',
    /^Reacción: cuerpo a cuerpo a quien ves salir de tu alcance por sí mismo/,
    /^Reaction, one melee attack: someone you see leaves your reach by itself/,
  ],
  [
    'rule.unarmed-strike',
    /Salva FUE\/DES, CD 8 \+ mod\. de FUE \+ competencia: agarrado, empujado \{5\} o derribado/,
    /^Str or Dex save, DC 8 \+ Str modifier \+ proficiency: Grappled, pushed \{5\} or Prone/,
  ],
  ['rule.unarmed-strike', /^Hasta un tamaño más\./, /Up to one size larger\.$/],
  ['rule.grappling', /^Acción: Atletismo o Acrobacias/, /^Action: Athletics or Acrobatics/],
  ['rule.surprise', /Desventaja en tu iniciativa/, /Disadvantage on Initiative/],
  ['light.darkness', /^Cegado al mirar ahí/, /^Blinded when looking into it/],
  [
    'hazard.falling',
    /^1d6 cada \{10\}, hasta 20d6, y derribado/,
    /^1d6 per \{10\}, up to 20d6, and Prone/,
  ],
  [
    'hazard.falling',
    /Al agua, reacción: Atletismo o Acrobacias CD 15, la mitad/,
    /Into water, Reaction: DC 15 Athletics or Acrobatics for half/,
  ],
  [
    'hazard.suffocation',
    /1 \+ mod\. de CON minutos, mínimo 30\ss/,
    /1 \+ Con modifier minutes, 30\ss at least/,
  ],
  ['hazard.suffocation', /\+1 de cansancio cada turno/, /\+1 Exhaustion each turn/],
  [
    'rule.long-jump',
    /^30 cm × FUE. En parado, la mitad/,
    /^Your Str score in feet. Standing, half/,
  ],
  [
    'rule.high-jump',
    /^90 cm \+ 30 cm × mod\. de FUE. En parado, la mitad/,
    /^3 \+ Str modifier, in feet. Standing, half/,
  ],
]

describe('RYT-268 what is read at a glance', () => {
  it.each(glances)('%s keeps %s', (id, spanish, english) => {
    const { glance } = lines.find((item) => item.id === id)!
    expect(glance!.text.es).toMatch(spanish)
    expect(glance!.text.en).toMatch(english)
  })
  it('is checked in every line that is not a condition', () => {
    const shorter = lines.filter(({ id, glance }) => glance && !id.startsWith('condition.'))
    expect(new Set(glances.map(([id]) => id))).toEqual(new Set(shorter.map(({ id }) => id)))
  })
  it('says the run-up of the jumps over them', () => {
    const jump = roadSections.find((section) => section.id === 'jump')!
    expect(jump.glance).toEqual({
      es: 'Saltar con 3 m de carrera',
      en: 'Jumping, 10-foot run-up',
    })
    // The names it breaks and the ones it shortens are still those names.
    for (const { name, glance } of lines)
      if (glance?.name)
        for (const language of languages)
          expect(name[language].startsWith(glance.name[language].replace('\u00ad', ''))).toBe(true)
  })
})

describe('RYT-268 each rule against its entry', () => {
  it.each(rules)('%s: %s', (id, entry, spanish, english) => {
    const line = lines.find((item) => item.id === id)!
    expect(textOf(line.entry!, 'en')).toMatch(entry)
    expect(line.text.es).toMatch(spanish)
    expect(line.text.en).toMatch(english)
  })

  it('checks every line that is not a condition nor a list of skills', () => {
    const checked = new Set(rules.map(([id]) => id))
    const free = lines.filter((line) => !checked.has(line.id)).map((line) => line.id)
    expect(free.filter((id) => !id.startsWith('condition.')).sort()).toEqual([
      'action.search',
      'action.study',
    ])
  })
})

const words = (row: SheetCell[], language: SheetLanguage) =>
  row.map(({ text, detail }) => text[language] + (detail ? ` (${detail[language]})` : ''))

describe('RYT-268 tables of the cheat sheet', () => {
  it.each(languages)('objects have the armor and the hit points of the entry (%s)', (language) => {
    const [armor, hitPoints] = tablesOf('rule.breaking-objects', language)
    // Two pairs of columns in the book, one in the sheet.
    const pairs = [0, 2].flatMap((at) => armor!.rows.map((row) => [row[at + 1], row[at]]))
    expect(objectArmor.rows.map((row) => words(row, language))).toEqual(
      pairs.filter(([name]) => name !== undefined),
    )
    expect(objectHitPoints.rows.map((row) => words(row, language))).toEqual(
      hitPoints!.rows.map(([name, ...points]) => [
        name,
        ...points.map((value) => value.replace(/ \(.*/, '')),
      ]),
    )
  })

  // Typed again from the PDF: SRD 5.2.1 pages 6, 12 and 101 (Spanish 7, 13 and 110), SRD 5.1 page 196.
  it('has the typical difficulties', () => {
    expect(difficulties.steps.map(({ dc, name }) => `${dc} ${name.en} / ${name.es}`)).toEqual([
      '5 Very easy / Muy fácil',
      '10 Easy / Fácil',
      '15 Medium / Media',
      '20 Hard / Difícil',
      '25 Very hard / Muy difícil',
      '30 Nearly impossible / Casi imposible',
    ])
    expect(difficulties.source).toEqual({ doc: '5.2.1', page: { en: 6, es: 7 } })
  })

  it('has the travel pace of each edition', () => {
    const rows = (language: SheetLanguage) =>
      travelPace.rows.map((row) =>
        [row.name, row.hour, row.day, row.text].map((text) => text[language]).join(' | '),
      )
    expect(rows('en')).toEqual([
      'Fast | 4 mph | 30 miles per day | Disadvantage on Perception, Survival and Stealth.',
      'Normal | 3 mph | 24 miles per day | Disadvantage on Stealth.',
      'Slow | 2 mph | 18 miles per day | Advantage on Perception and Survival.',
    ])
    expect(rows('es')).toEqual([
      'Rápido | 6 km/h | 45 km al día | Desventaja en Percepción, Supervivencia y Sigilo.',
      'Normal | 4,5 km/h | 36 km al día | Desventaja en Sigilo.',
      'Lento | 3 km/h | 27 km al día | Ventaja en Percepción y Supervivencia.',
    ])
    // Apart from the hour at a glance: the same figure.
    for (const { day, glance } of travelPace.rows) {
      expect(glance.es).toBe(day.es.replace(' al ', '/'))
      expect(glance.en).toBe(day.en.replace(' per ', '/'))
    }
    expect(travelPace.source).toEqual({ doc: '5.2.1', page: { en: 12, es: 13 } })
  })

  it('has the damage by level', () => {
    const rows = (language: SheetLanguage) =>
      damageByLevel.rows.map((row) => words(row, language).join(' '))
    expect(rows('en')).toEqual([
      '1–4 1d10 2d10 4d10',
      '5–10 2d10 4d10 10d10',
      '11–16 4d10 10d10 18d10',
      '17–20 10d10 18d10 24d10',
    ])
    expect(rows('es').map((row) => row.replace(' a ', '–'))).toEqual(rows('en'))
    expect(damageByLevel.columns.map((column) => column.en)).toEqual([
      'Level',
      'Setback',
      'Dangerous',
      'Deadly',
    ])
    expect(damageByLevel.source).toEqual({ doc: '5.1', page: { en: 196 } })
  })

  it('has the prices of the inn', () => {
    const rows = (language: SheetLanguage) =>
      innPrices.rows.map((row) => words(row, language).join(', '))
    expect(rows('en')).toEqual([
      'Squalid, 7 cp, 1 cp',
      'Poor, 1 sp, 2 cp',
      'Modest, 5 sp, 1 sp',
      'Comfortable, 8 sp, 2 sp',
      'Wealthy, 2 gp, 3 sp',
      'Aristocratic, 4 gp, 6 sp',
    ])
    expect(rows('es')).toEqual([
      'Miserable, 7 pc, 1 pc',
      'Pobre, 1 pp, 2 pc',
      'Modesta, 5 pp, 1 pp',
      'Cómoda, 8 pp, 2 pp',
      'Lujosa, 2 po, 3 pp',
      'Aristocrática, 4 po, 6 pp',
    ])
    expect(innPrices.source).toEqual({ doc: '5.2.1', page: { en: 101, es: 110 } })
  })

  it('has as many cells as columns', () => {
    for (const table of tables)
      for (const row of table.rows) expect(row, table.id).toHaveLength(table.columns.length)
  })
})

describe('RYT-268 whole rules that travel with the sheet', () => {
  it('equal what scripts/glossary/cheat-sheet.mjs makes of the Glossary', () => {
    expect(wholeEs).toEqual(wholeBodies(es))
    expect(wholeEn).toEqual(wholeBodies(en))
    expect(wholeIndex).toEqual(wholeRows(index))
  })

  it('are the entries the sheet opens, readable by the Glossary and without the 2014 rule', () => {
    const opened = [...lines, ...tables].flatMap(({ entry }) => (entry ? [entry] : []))
    expect([...new Set(opened)].sort()).toEqual([...wholeEntries].sort())
    expect(indexRowSchema.array().parse(wholeIndex)).toHaveLength(wholeEntries.length)
    for (const whole of [wholeEs, wholeEn])
      for (const body of Object.values(whole))
        expect(entryBodySchema.parse(body).legacy).toBeUndefined()
  })
})
