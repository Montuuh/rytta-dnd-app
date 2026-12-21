import { describe, expect, it } from 'vitest'
import {
  buildGaps,
  chooseBackground,
  chooseClass,
  stepGaps,
} from '../../../../tests/fixtures/srd/with-classes'
import {
  assignStandard,
  classChangeLoss,
  classSpellTargets,
  creationSteps,
  initialDraft,
  pointBuyCeiling,
  spellTally,
  stepApplies,
  suggestedHpFor,
  suggestedSpellList,
} from './creation'
import * as creation from './creation'
import { classDefFor } from './class-catalog'
import { srdClasses } from '../../../../tests/fixtures/srd/classes'
import { reseedStandard, standardAbilitiesFor } from './quick'
import { syncChanges, syncProgression } from './progression'
import { pointBuySpent, standardArrayValid } from './rules'
import { pointBuyStart } from './creation'

const name = (_kind: 'trait' | 'feat', key: string) => key

describe('wizard class change (RYT-124)', () => {
  it('drops the subclass and the class skill picks, keeps background skills, and says what went', () => {
    let build = initialDraft().build
    build = chooseBackground(build, 'acolyte', 'Acólito', name)
    build = chooseClass(build, 'wizard', 'Mago')
    build = {
      ...build,
      subclass: 'Evocador',
      subclassKey: 'evoker',
      spells: [
        {
          id: 's1',
          name: 'Bola de fuego',
          level: 3,
          concentration: false,
          ritual: false,
          prepared: true,
          notes: '',
        },
      ],
      skills: { ...build.skills, arcana: 'proficient', history: 'proficient' },
    }
    const next = chooseClass(build, 'fighter', 'Guerrero')
    expect(next.subclass).toBe('')
    expect(next.subclassKey).toBe('')
    expect(Object.keys(next.skills).sort()).toEqual(['insight', 'religion'])
    expect(classChangeLoss(build, next)).toEqual({ subclass: 'Evocador', skills: 2, spells: 1 })
    // Picking the same class again changes nothing and loses nothing.
    expect(chooseClass(next, 'fighter', 'Guerrero')).toEqual(next)
    expect(classChangeLoss(next, chooseClass(next, 'fighter', 'Guerrero'))).toBeNull()
  })
  it('places the standard array by class and re-places it only while it is still the seed', () => {
    const wizard = standardAbilitiesFor('wizard')
    expect(wizard.int).toBe(15)
    expect(standardArrayValid(wizard)).toBe(true)
    expect(standardAbilitiesFor('').str).toBe(15)
    const start = initialDraft().build
    const asWizard = reseedStandard(start, chooseClass(start, 'wizard', 'Mago'))
    expect(asWizard.baseAbilities).toEqual(wizard)
    const asFighter = reseedStandard(asWizard, chooseClass(asWizard, 'fighter', 'Guerrero'))
    expect(asFighter.baseAbilities).toEqual(standardAbilitiesFor('fighter'))
    // A player's own arrangement survives a class change.
    const own = { ...asWizard, baseAbilities: { ...wizard, int: 8, str: 15 } }
    expect(reseedStandard(own, chooseClass(own, 'fighter', 'Guerrero')).baseAbilities).toEqual(
      own.baseAbilities,
    )
  })
  it('suggested HP follows class, level and Constitution', () => {
    const draft = initialDraft(3)
    const barbarian = { ...draft, build: chooseClass(draft.build, 'barbarian', 'Bárbaro') }
    expect(suggestedHpFor(barbarian)).toBeGreaterThan(suggestedHpFor(draft))
  })
})

describe('open choices (RYT-124)', () => {
  it('names unassigned ability increases and missing class skills, and only those', () => {
    let build = initialDraft().build
    expect(stepGaps('origin', build)).toEqual([])
    build = chooseBackground(build, 'acolyte', 'Acólito', name)
    expect(stepGaps('origin', build)).toEqual([{ kind: 'bonuses' }])
    expect(stepGaps('skills', build)).toEqual([])
    build = chooseClass(build, 'wizard', 'Mago')
    expect(stepGaps('skills', build)).toEqual([{ kind: 'skills', missing: 2 }])
    build = { ...build, bonuses: { ...build.bonuses, int: 2, wis: 1 } }
    build = { ...build, skills: { ...build.skills, arcana: 'proficient' } }
    // RYT-247: a Wizard without spells also has its cantrips and its book open.
    expect(buildGaps(build)).toEqual([
      { step: 'skills', gap: { kind: 'skills', missing: 1 } },
      { step: 'spells', gap: { kind: 'cantrips', missing: 3 } },
      { step: 'spells', gap: { kind: 'spells', missing: 6 } },
    ])
    // A homebrew class has no skill count to miss.
    expect(stepGaps('skills', { ...build, classKey: 'custom' })).toEqual([])
  })
})

describe('the full wizard with a starting kit and suggested spells (RYT-247, S9)', () => {
  const def = (key: string) => classDefFor(srdClasses, key)
  /** Library rows for the spells a test names: id, name and level. */
  const library = (rows: [string, number][]) =>
    rows.map(([id, level]) => ({
      id,
      name: id.slice(6),
      level,
      concentration: false,
      ritual: false,
    }))
  const clericLibrary = library([
    ['spell.guidance', 0],
    ['spell.sacred-flame', 0],
    ['spell.thaumaturgy', 0],
    ['spell.bless', 1],
    ['spell.cure-wounds', 1],
    ['spell.guiding-bolt', 1],
    ['spell.shield-of-faith', 1],
  ])
  const cleric = () => chooseClass(initialDraft().build, 'cleric', 'Clérigo')

  it('asks for the equipment after the spells and before the details, for casters and not', () => {
    expect(creationSteps.slice(-3)).toEqual(['spells', 'equipment', 'details'])
    const fighter = chooseClass(initialDraft().build, 'fighter', 'Guerrero')
    expect(creationSteps.filter((step) => stepApplies(step, fighter))).toEqual([
      'class',
      'origin',
      'abilities',
      'skills',
      'combat',
      'equipment',
      'details',
    ])
    expect(creationSteps.filter((step) => stepApplies(step, cleric()))).toContain('spells')
  })

  it('offers the suggested cantrips and spells, prepared, only to a build that has none', () => {
    const build = cleric()
    const list = suggestedSpellList(build, def('cleric'), 1, clericLibrary)
    expect(list.map((spell) => [spell.ref, spell.level, spell.prepared])).toEqual([
      ['spell.guidance', 0, false],
      ['spell.sacred-flame', 0, false],
      ['spell.thaumaturgy', 0, false],
      ['spell.bless', 1, true],
      ['spell.cure-wounds', 1, true],
      ['spell.guiding-bolt', 1, true],
      ['spell.shield-of-faith', 1, true],
    ])
    // A list the player started, even with one spell, is never replaced.
    expect(
      suggestedSpellList({ ...build, spells: [list[0]!] }, def('cleric'), 1, clericLibrary),
    ).toEqual([])
    // Nothing for a non-caster, a class typed by hand or a definition of another class.
    const fighter = chooseClass(initialDraft().build, 'fighter', 'Guerrero')
    expect(suggestedSpellList(fighter, def('fighter'), 1, clericLibrary)).toEqual([])
    expect(
      suggestedSpellList({ ...build, classKey: 'custom' }, def('cleric'), 1, clericLibrary),
    ).toEqual([])
    expect(suggestedSpellList(build, def('wizard'), 1, clericLibrary)).toEqual([])
    // A spell the library does not hold is left out.
    expect(suggestedSpellList(build, def('cleric'), 1, clericLibrary.slice(0, 4))).toHaveLength(4)
  })

  it('counts cantrips and spells against the class at its level and names what is open', () => {
    const build = cleric()
    expect(classSpellTargets(build, def('cleric'), 1)).toEqual({
      cantrips: 3,
      prepared: 4,
      spellbook: 0,
    })
    expect(classSpellTargets(build, def('cleric'), 2)?.prepared).toBe(5)
    expect(creation.stepGaps('spells', build, def('cleric'))).toEqual([
      { kind: 'cantrips', missing: 3 },
      { kind: 'spells', missing: 4 },
    ])
    const seeded = {
      ...build,
      spells: suggestedSpellList(build, def('cleric'), 1, clericLibrary),
    }
    expect(spellTally(seeded)).toEqual({ cantrips: 3, spells: 4, prepared: 4 })
    expect(creation.stepGaps('spells', seeded, def('cleric'))).toEqual([])
    // At level 2 a Cleric prepares one more.
    expect(creation.stepGaps('spells', seeded, def('cleric'), 2)).toEqual([
      { kind: 'spells', missing: 1 },
    ])
    expect(
      creation.buildGaps(seeded, def('cleric'), 2).filter(({ step }) => step === 'spells'),
    ).toEqual([{ step: 'spells', gap: { kind: 'spells', missing: 1 } }])
    // A Wizard's spells are counted against the book of six.
    const wizard = chooseClass(initialDraft().build, 'wizard', 'Mago')
    expect(classSpellTargets(wizard, def('wizard'), 1)).toEqual({
      cantrips: 3,
      prepared: 4,
      spellbook: 6,
    })
    // Non-casters and classes typed by hand have no spell gaps.
    const fighter = chooseClass(initialDraft().build, 'fighter', 'Guerrero')
    expect(creation.stepGaps('spells', fighter, def('fighter'))).toEqual([])
    expect(creation.stepGaps('spells', { ...build, classKey: 'custom' }, def('cleric'))).toEqual([])
    // The equipment step is never a gap: the kit has defaults.
    expect(creation.stepGaps('equipment', build, def('cleric'))).toEqual([])
  })
})

describe('ability scores (RYT-124)', () => {
  it('swaps instead of duplicating in the standard array', () => {
    const scores = standardAbilitiesFor('')
    const swapped = assignStandard(scores, 'str', 8)
    expect(swapped.str).toBe(8)
    expect(swapped.cha).toBe(15)
    expect(standardArrayValid(swapped)).toBe(true)
    expect(assignStandard(scores, 'str', 15)).toEqual(scores)
  })
  it('stops raising a point-buy score at the budget', () => {
    const start = pointBuyStart()
    expect(pointBuyCeiling(start, 'str')).toBe(15)
    const spent = { ...start, str: 15, dex: 15, con: 15 }
    expect(pointBuySpent(spent)).toBe(27)
    expect(pointBuyCeiling(spent, 'int')).toBe(8)
    expect(pointBuyCeiling(spent, 'str')).toBe(15)
  })
})

describe('resource names (RYT-124)', () => {
  const library = [] as never[]
  const build = () => {
    let next = initialDraft().build
    next = chooseClass(next, 'barbarian', 'Bárbaro')
    return next
  }
  it('stores the key, adopts a hand-typed localized name, and reports what a sync changed', () => {
    const names = { resource: (key: string) => key, match: () => ['Furia'] }
    const synced = syncProgression(build(), 1, library, names)
    const rage = synced.trackers.find((tracker) => tracker.key === 'barbarian-rage')
    expect(rage?.name).toBe('barbarian-rage')
    // A resource typed as "Furia" before the sync becomes the managed one.
    const typed = {
      ...build(),
      trackers: [{ id: 'mine', name: 'Furia', max: 9, reset: 'long' as const }],
    }
    const adopted = syncProgression(typed, 1, library, names)
    expect(adopted.trackers).toHaveLength(1)
    expect(adopted.trackers[0]).toMatchObject({ id: 'mine', key: 'barbarian-rage', name: 'Furia' })
    const changes = syncChanges(typed, adopted)
    expect(changes.changed).toEqual([{ tracker: adopted.trackers[0], from: 9 }])
    expect(changes.added).toEqual([])
    expect(changes.addedFeatures).toEqual([])
  })
})

describe('blankDraft at higher levels', () => {
  it('populates class, pack subclass, species choices, and trackers at level 10', async () => {
    const { blankDraft } = await import('./quick')
    const barbarianDef = {
      key: 'barbarian',
      srd: true,
      name: null,
      hitDie: 12 as const,
      saves: ['str', 'con'] as const,
      skillCount: 2,
      skills: ['athletics', 'perception'] as const,
      caster: 'none' as const,
      spellAbility: null,
      subclassLevel: 3,
      improvementLevels: [4, 8, 12, 16, 19],
      prepared: null,
      cantrips: false,
    }
    const elf = {
      key: 'elf',
      srd: true,
      name: { en: 'Elf', es: 'Elfo' },
      speed: 30,
      size: 'medium' as const,
      traits: [{ key: 'elvenLineage', name: { en: 'Elven Lineage', es: 'Linaje élfico' } }],
      choices: [
        {
          trait: 'elvenLineage',
          options: [{ key: 'high', name: { en: 'High Elf', es: 'Alto elfo' } }],
        },
      ],
    }
    const packLib = [
      {
        id: 'feature.barbarian-rage',
        name: 'Furia',
        classKey: 'barbarian',
        level: 1,
        subclass: null,
      },
      {
        id: 'feature.a1b2c3d4--barbarian-ember-heart-warmth',
        name: 'Warmth of the Ember',
        classKey: 'barbarian',
        level: 3,
        subclass: 'a1b2c3d4--ember-heart',
      },
      {
        id: 'feature.a1b2c3d4--barbarian-ember-heart-sparks',
        name: 'Sparks of the Ember',
        classKey: 'barbarian',
        level: 6,
        subclass: 'a1b2c3d4--ember-heart',
      },
      {
        id: 'feature.a1b2c3d4--barbarian-ember-heart-ashes',
        name: 'Ashes of the Ember',
        classKey: 'barbarian',
        level: 10,
        subclass: 'a1b2c3d4--ember-heart',
      },
    ]
    const draft = blankDraft({
      classKey: 'barbarian',
      classLabel: 'Bárbaro',
      classDef: barbarianDef,
      subclassKey: 'a1b2c3d4--ember-heart',
      subclass: 'Path of the Ember Heart',
      level: 10,
      speciesKey: 'elf',
      speciesLabel: 'Elfo',
      speciesDef: elf,
      choices: { elvenLineage: 'high' },
      language: 'es',
      library: packLib,
      names: { resource: (key: string) => key },
    })
    expect(draft.level).toBe(10)
    expect(draft.build.subclassKey).toBe('a1b2c3d4--ember-heart')
    expect(draft.build.choices).toEqual({ elvenLineage: 'high' })
    const refs = draft.build.features.map((f) => f.ref)
    expect(refs).toContain('feature.barbarian-rage')
    expect(refs).toContain('feature.a1b2c3d4--barbarian-ember-heart-warmth')
    expect(refs).toContain('feature.a1b2c3d4--barbarian-ember-heart-sparks')
    expect(refs).toContain('feature.a1b2c3d4--barbarian-ember-heart-ashes')
    const trackerKeys = draft.build.trackers.map((t) => t.key)
    expect(trackerKeys).toContain('barbarian-rage')
    expect(trackerKeys).toContain('elf-detect-magic')
    expect(trackerKeys).toContain('elf-misty-step')
  })
})

describe('wizard species options (RYT-111)', () => {
  it('blocks the origin step until a required species option is chosen', async () => {
    const { chooseSpecies, validateStep } =
      await import('../../../../tests/fixtures/srd/with-classes')
    const { grantedResources } = await import('./resources')
    const draft = initialDraft()
    const gnome = { ...draft, build: chooseSpecies(draft.build, 'gnome', 'Gnomo', name) }
    expect(validateStep('origin', gnome)).toContain('chooseSpeciesOption')
    const chosen = { ...gnome, build: { ...gnome.build, choices: { gnomishLineage: 'forest' } } }
    expect(validateStep('origin', chosen)).not.toContain('chooseSpeciesOption')
    // The same build.choices the sheet writes, so the lineage tracker is granted alike.
    expect(grantedResources(chosen.build, 1).map((spec) => spec.key)).toContain(
      'gnome-speak-with-animals',
    )
    // A species without options never asks; a new species drops the old choice.
    const human = { ...draft, build: chooseSpecies(chosen.build, 'human', 'Humano', name) }
    expect(validateStep('origin', human)).not.toContain('chooseSpeciesOption')
    expect(human.build.choices).toBeUndefined()
  })
})
