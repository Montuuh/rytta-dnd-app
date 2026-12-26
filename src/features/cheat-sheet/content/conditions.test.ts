import { describe, expect, it } from 'vitest'
import en from '../../../../tests/fixtures/srd/glossary/en.json'
import index from '../../../../tests/fixtures/srd/glossary/index.json'
import { conditionEffects, type ConditionEffect } from './condition-effects'
import { conditionLines } from './conditions'
import { sortedByName, type Both } from './lines'

type Pattern = {
  /** The key and the words of the English fact that states the effect. */
  fact: [key: string, words: RegExp]
  /** The words a short line uses for it. Without them, no line says it. */
  es?: RegExp
  en?: RegExp
}
/** The words of the shorter wording. An effect without them is not said at a glance. */
const atAGlance: Partial<Record<ConditionEffect, { es: RegExp; en: RegExp }>> = {
  incapacitated: { es: /^Incapacitado\b/, en: /^Incapacitated\b/ },
  prone: { es: /, derribado,/, en: /, Prone,/ },
  speed0: { es: /\b[Vv]elocidad 0\b/, en: /\bSpeed 0\b/ },
  noActions: {
    es: /^Sin acciones, adicionales ni reacciones/,
    en: /^No actions, Bonus Actions, Reactions/,
  },
  noSpeech: { es: /ni hablar/, en: /^No .*speech/ },
  noConcentration: { es: /ni concentración/, en: /^No .*Concentration/ },
  attackedWithAdvantage: {
    es: /[Tt]e atacan con ventaja(?! a \{)/,
    en: /Attacked with Advantage(?! within)/,
  },
  attackedWithDisadvantage: {
    es: /te atacan con desventaja/,
    en: /attacked with Disadvantage/,
  },
  attackedByDistance: {
    es: /Te atacan con ventaja a \{5\}; más lejos, con desventaja/,
    en: /Attacked with Advantage within \{5\}, otherwise Disadvantage/,
  },
  closeHitsCrit: {
    es: /Te atacan con ventaja; a \{5\}, crítico/,
    en: /Attacked with Advantage; hits within \{5\} are Critical/,
  },
  attacksWithAdvantage: { es: /^Atacas con ventaja/, en: /^Attack with Advantage/ },
  attacksWithDisadvantage: {
    es: /\b[Aa]tacas (y salvas DES )?con desventaja(?!, salvo)|Desventaja al atacar/,
    en: /[Aa]ttack (and save Dex )?with Disadvantage|^Disadvantage on attacks/,
  },
  attacksOthersWithDisadvantage: {
    es: /Atacas con desventaja, salvo a quien te agarra/,
    en: /Disadvantage on attacks except on the grappler/,
  },
  exceptWhoSeesYou: { es: /, salvo si te ven/, en: /unless seen/ },
  checksWithDisadvantage: {
    es: /Desventaja al atacar y en pruebas/,
    en: /Disadvantage on attacks and (ability )?checks/,
  },
  whileFearInSight: { es: /si ves lo que temes/, en: /if you see what you fear/ },
  cannotApproach: { es: /No puedes acercarte/, en: /You can’t move closer/ },
  failsStrDexSaves: { es: /Fallas al salvar FUE\/DES/, en: /Fail Str\/Dex saves/ },
  dexSavesWithDisadvantage: {
    es: /salvas DES con desventaja/,
    en: /save Dex with Disadvantage/,
  },
  failsHearing: {
    es: /^No oyes: fallas lo que dependa del oído/,
    en: /^You can’t hear: fail checks that need it/,
  },
  cannotHarmCharmer: {
    es: /No atacas ni dañas a quien te hechizó/,
    en: /Can’t attack or harm the charmer/,
  },
  charmerSocialAdvantage: {
    es: /quien te hechizó, que tiene ventaja social/,
    en: /the charmer, who has Advantage on social checks/,
  },
  resistsAllDamage: { es: /Resistes todo el daño/, en: /Resist all damage/ },
  standsForHalfSpeed: { es: /Levantarte, media velocidad/, en: /Half your Speed to stand/ },
  d20PenaltyPerLevel: { es: /^Por nivel: −2 al d20/, en: /^Per level: −2 to D20 Tests/ },
  slowerPerLevel: {
    es: /^Por nivel: .*−\{5\} de velocidad/,
    en: /^Per level: .*−\{5\} of Speed/,
  },
  diesAtLevel6: { es: /Con 6, mueres/, en: /At 6 you die/ },
}

const patterns: Record<ConditionEffect, Pattern> = {
  incapacitated: {
    fact: ['effect', /(^|\. )Incapacitated/],
    es: /\bIncapacitado\b/,
    en: /\bIncapacitated\b/,
  },
  prone: { fact: ['effect', /Incapacitated and Prone/], es: /\bderribado\b/, en: /\bProne\b/ },
  speed0: {
    fact: ['speed|effect', /(^|[,;] )Speed 0/],
    es: /\b[Vv]elocidad 0\b/,
    en: /\bSpeed 0\b/,
  },
  noActions: {
    fact: ['effect', /can’t take any action, Bonus Action or Reaction/],
    es: /Sin acciones, acciones adicionales ni reacciones/,
    en: /No actions, Bonus Actions or Reactions/,
  },
  noSpeech: { fact: ['effect', /can’t speak/], es: /No puedes hablar/, en: /can’t speak/ },
  noConcentration: {
    fact: ['ends', /Your Concentration is broken/],
    es: /pierdes la concentración/,
    en: /lose Concentration/,
  },
  attackedWithAdvantage: {
    fact: ['attack', /Attacks against you have Advantage(?! within)/],
    es: /[Tt]e atacan con ventaja(?! a \{)/,
    en: /Attacks against you have Advantage(?! within)/,
  },
  attackedWithDisadvantage: {
    fact: ['attack', /Attacks against you have Disadvantage/],
    es: /[Tt]e atacan con desventaja/,
    en: /Attacks against you have Disadvantage/,
  },
  attackedByDistance: {
    fact: ['attack', /have Advantage within 5 feet, Disadvantage from farther away/],
    es: /[Tt]e atacan con ventaja a \{5\} o menos y con desventaja desde más lejos/,
    en: /have Advantage within \{5\}, Disadvantage from farther away/,
  },
  closeHitsCrit: {
    fact: ['attack', /a hit from within 5 feet is a Critical Hit/],
    es: /si te dan a \{5\} o menos, es crítico/,
    en: /a hit from within \{5\} is a Critical Hit/,
  },
  attacksWithAdvantage: {
    fact: ['attack', /yours have Advantage/],
    es: /\b[Aa]tacas con ventaja/,
    en: /your attacks have Advantage/,
  },
  attacksWithDisadvantage: {
    fact: [
      'attack|check',
      /[Yy]our attacks have Disadvantage|^Disadvantage on (ability checks and )?attack rolls(?! against)/,
    ],
    es: /\b[Aa]tacas (y salvas DES )?con desventaja(?!, salvo)|Desventaja al atacar/,
    en: /[Yy]our attacks (and Dex saves )?have Disadvantage|Disadvantage on attacks(?! against)/,
  },
  attacksOthersWithDisadvantage: {
    fact: ['attack', /Disadvantage on attack rolls against any target other than the grappler/],
    es: /Atacas con desventaja, salvo a quien te agarra/,
    en: /Disadvantage on attacks against anyone but the grappler/,
  },
  exceptWhoSeesYou: {
    fact: ['attack', /not against creatures that can see you/],
    es: /salvo si el otro puede verte/,
    en: /unless the other creature can see you/,
  },
  checksWithDisadvantage: {
    fact: ['check', /^Disadvantage on (attack rolls and )?ability checks/],
    es: /Desventaja .*en pruebas de característica/,
    en: /Disadvantage .*ability checks/,
  },
  whileFearInSight: {
    fact: ['check', /while the source of fear is in line of sight/],
    es: /mientras veas lo que temes/,
    en: /while you can see what you fear/,
  },
  cannotApproach: {
    fact: ['effect', /can’t willingly move closer to the source of fear/],
    es: /No puedes acercarte por voluntad propia/,
    en: /can’t willingly move closer to it/,
  },
  failsStrDexSaves: {
    fact: ['save', /^Automatically fail Strength and Dexterity saving throws/],
    es: /Fallas las salvaciones de FUE y DES/,
    en: /You fail Str and Dex saves/,
  },
  dexSavesWithDisadvantage: {
    fact: ['save', /^Disadvantage on Dexterity saving throws/],
    es: /salvas DES con desventaja/,
    en: /Dex saves have Disadvantage/,
  },
  failsSight: {
    fact: ['effect', /Can’t see; automatically fail any ability check that requires sight/],
    es: /No ves\..*Fallas las pruebas que dependan de la vista/,
    en: /You can’t see\..*You fail checks that need sight/,
  },
  failsHearing: {
    fact: ['effect', /Can’t hear; automatically fail any ability check that requires hearing/],
    es: /No oyes\..*Fallas las pruebas que dependan del oído/,
    en: /You can’t hear\..*You fail checks that need hearing/,
  },
  cannotHarmCharmer: {
    fact: ['effect', /can’t attack the charmer or target it with damaging abilities or magical/],
    es: /No puedes atacar ni dañar a quien te hechizó, tampoco con magia/,
    en: /can’t attack or harm whoever charmed you, not even with magic/,
  },
  charmerSocialAdvantage: {
    fact: ['check', /charmer has Advantage on ability checks to interact with you socially/],
    es: /Tiene ventaja en sus pruebas sociales contigo/,
    en: /They have Advantage on social checks with you/,
  },
  resistsAllDamage: {
    fact: ['damage', /Resistance to all damage/],
    es: /Resistes todo el daño/,
    en: /You resist all damage/,
  },
  draggedByGrappler: {
    fact: ['speed', /grappler can drag or carry you/],
    es: /Puede arrastrarte/,
    en: /grappler, who can drag you/,
  },
  standsForHalfSpeed: {
    fact: ['speed', /spend half your Speed to stand up/],
    es: /Levantarte cuesta la mitad de tu velocidad/,
    en: /Standing up costs half your Speed/,
  },
  onlyCrawls: { fact: ['speed', /You can only crawl/] },
  cannotStandAtSpeed0: { fact: ['speed', /not with Speed 0/] },
  d20PenaltyPerLevel: {
    fact: ['check', /Every D20 Test is reduced by 2 × your Exhaustion level/],
    es: /Por nivel: −2 a cada prueba con d20/,
    en: /Per level: −2 on every D20 Test/,
  },
  slowerPerLevel: {
    fact: ['speed', /Speed reduced by 5 feet × your Exhaustion level/],
    es: /Por nivel: .*−\{5\} de velocidad/,
    en: /Per level: .*−\{5\} of Speed/,
  },
  diesAtLevel6: { fact: ['effect', /Level 6 = death/], es: /Con 6, mueres/, en: /At 6 you die/ },
  longRestRemoves1: {
    fact: ['ends', /Each Long Rest removes 1 level/],
    es: /Un descanso largo quita 1/,
    en: /A Long Rest removes 1/,
  },
  causedByGrapple: { fact: ['cause', /Unarmed Strike \(Grapple\)/] },
  escapeCheck: { fact: ['escape', /against the escape DC/] },
  endsWithGrappler: { fact: ['ends', /if the grappler is Incapacitated/] },
  initiativeDisadvantage: { fact: ['check', /Disadvantage on Initiative/] },
  initiativeAdvantage: { fact: ['check', /Advantage on Initiative/] },
  unseenByEffects: { fact: ['effect', /effects that require seeing the target/] },
  turnedToStone: { fact: ['effect', /Turned into inanimate substance/] },
  poisonImmunity: { fact: ['damage', /Immunity to the Poisoned condition/] },
  dropsAndUnaware: { fact: ['effect', /drop what you hold and are unaware/] },
  staysProne: { fact: ['ends', /remain Prone when the condition ends/] },
}
const effects = Object.keys(patterns) as ConditionEffect[]
const states = (effect: ConditionEffect, [key, text]: [string, string]) => {
  const [keys, words] = patterns[effect].fact
  if (effect === 'initiativeAdvantage' && text.startsWith('Disadvantage')) return false
  return keys.split('|').includes(key) && words.test(text)
}
const bodies = en as unknown as Record<string, { facts: [string, string][] }>

describe('RYT-268 conditions of the cheat sheet', () => {
  it('has the fifteen, with the names of the Glossary', () => {
    const rows = index.filter((row) => row.cat === 'condition')
    expect(conditionLines.map((line) => line.entry).sort()).toEqual(rows.map((r) => r.id).sort())
    for (const line of conditionLines) {
      const row = rows.find((r) => r.id === line.entry)!
      expect(line.name).toEqual({ es: row.es, en: row.en })
    }
  })

  it.each(conditionLines.map((line) => [line.id, line] as const))(
    '%s says what the rule does, no less and no more',
    (id, line) => {
      const facts = bodies[id]!.facts
      const { says, leftOut = [] } = conditionEffects[id]!
      const derived = effects.filter((effect) => facts.some((fact) => states(effect, fact)))
      expect([...says, ...leftOut].sort()).toEqual(derived.sort())
      // A fact nobody knows is a rule that changed.
      for (const fact of facts)
        expect(
          effects.some((effect) => states(effect, fact)),
          fact.join(': '),
        ).toBe(true)
      for (const language of ['es', 'en'] as const) {
        const said = effects.filter((effect) =>
          patterns[effect][language]?.test(line.text[language]),
        )
        expect(said.sort(), `${language}: ${line.text[language]}`).toEqual([...says].sort())
      }
    },
  )

  it.each(conditionLines.flatMap((line) => (line.glance ? [[line.id, line.glance.text]] : [])))(
    '%s loses at a glance only what was decided',
    (id, glance) => {
      const { says, notAtAGlance = [] } = conditionEffects[id as string]!
      for (const language of ['es', 'en'] as const) {
        const words = (glance as Both)[language]
        const said = effects.filter((effect) => atAGlance[effect]?.[language].test(words))
        expect(said.sort(), `${language}: ${words}`).toEqual(
          says.filter((effect) => !notAtAGlance.includes(effect)).sort(),
        )
      }
    },
  )

  it('says at a glance which sense is lost, though not every check that fails', () => {
    const { glance } = conditionLines.find((line) => line.id === 'condition.blinded')!
    expect(glance!.text).toEqual({
      es: expect.stringMatching(/^No ves\./),
      en: expect.stringMatching(/^You can’t see\./),
    })
  })

  it('orders them by the name the reader sees', () => {
    const names = (language: 'es' | 'en') =>
      sortedByName(conditionLines, language).map((line) => line.name[language])
    expect(names('es').slice(0, 2)).toEqual(['Agarrado', 'Apresado'])
    expect(names('es')).toEqual(conditionLines.map((line) => line.name.es))
    expect(names('en').slice(0, 3)).toEqual(['Blinded', 'Charmed', 'Deafened'])
  })
})
