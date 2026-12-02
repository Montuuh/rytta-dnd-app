import { describe, expect, it } from 'vitest'
import { homebrewDraftSchema } from '@/features/glossary'
import { bodyText, destinationOf, toDefinition, toHomebrew, toTemplate } from './convert'
import { checkProposal, type ImportEntry } from './entries'
import { firstCheck, keyOf, missingLanguages, translationGroups, uniqueKeys } from './flow'

// RYT-191: proposals become the records each campaign place already saves.
const spell = {
  kind: 'spell',
  key: 'ember-dart',
  name_en: 'Ember Dart',
  name_es: 'Dardo de ascuas',
  data: {
    index: {
      id: 'spell.ember-dart',
      cat: 'spell',
      en: 'Ember Dart',
      es: 'Dardo de ascuas',
      lv: 1,
      sc: 'evocation',
    },
    es: {
      page: 1,
      summary: 'Un dardo de fuego golpea a una criatura.',
      blocks: [
        { t: 'p', x: 'Haz un ataque de conjuro a distancia.' },
        { t: 'ul', items: ['1d10 de fuego', 'Prende objetos'] },
        { t: 'p', lead: 'Con un espacio superior.', x: '+1d10 por nivel.' },
      ],
      spell: { time: '1 acción', range: '36 m', components: 'SV', duration: 'Instantánea' },
    },
  },
}
const item = {
  kind: 'item',
  key: 'ember-blade',
  name_en: 'Ember Blade',
  name_es: 'Hoja de ascuas',
  data: {
    index: {
      category: 'weapon',
      icon: 'sword',
      slot_kind: 'one_hand',
      weightLb: 3,
      costCp: 2500,
      properties: { dice: '1d8', damageType: 'slashing' },
    },
    en: { description: 'A blade that smoulders.' },
    es: { description: 'Una hoja que humea.' },
  },
}
const creature = {
  kind: 'creature',
  key: 'ash-wolf',
  name_en: '',
  name_es: 'Lobo de ceniza',
  data: {
    index: { cr: '1', ac: 13, hp: 22, init: 2, size: ['medium'], type: 'beast' },
    es: {
      name: 'Lobo de ceniza',
      meta: 'Bestia mediana, sin alineamiento',
      ac: '13',
      initiative: '+2 (12)',
      hp: '22 (4d8 + 4)',
      hpFormula: '4d8+4',
      speed: '12 m',
      abilities: {},
      details: {},
      cr: '1 (PX 200; BC +2)',
      sections: [
        { kind: 'legendaryActions', intro: 'Puede realizar 2 acciones legendarias.', entries: [] },
      ],
    },
  },
}
const entry = (raw: unknown) => {
  const proposal = checkProposal(raw, 'library', 'es')
  if (!proposal.ok) throw new Error(proposal.detail)
  return proposal.entry
}

describe('importer conversion (RYT-191)', () => {
  it('sends each campaign kind to its place', () => {
    expect(destinationOf('creature')).toBe('bestiary')
    expect(destinationOf('item')).toBe('storeroom')
    expect(destinationOf('feat')).toBe('glossary')
  })

  it('turns a spell into a valid glossary homebrew entry with its facts and source', () => {
    const draft = toHomebrew(entry(spell), 'es', 'https://example.com/ember')
    expect(homebrewDraftSchema.safeParse(draft).success).toBe(true)
    expect(draft).toMatchObject({
      category: 'spell',
      name: 'Dardo de ascuas',
      aliases: ['Ember Dart'],
    })
    expect(draft.facts[0]).toEqual({ label: 'Nivel', value: '1' })
    expect(draft.facts.at(-1)).toEqual({ label: 'Fuente', value: 'https://example.com/ember' })
    expect(draft.facts).toContainEqual({ label: 'Componentes', value: 'S, V' })
  })

  it('writes body blocks as plain text with markup only', () => {
    expect(bodyText(entry(spell).data.es as never)).toBe(
      'Haz un ataque de conjuro a distancia.\n\n- 1d10 de fuego\n- Prende objetos\n\n**Con un espacio superior.** +1d10 por nivel.',
    )
  })

  it('turns a creature into a bestiary template', () => {
    expect(toTemplate(entry(creature), 'es', 'foto')).toMatchObject({
      name: 'Lobo de ceniza',
      side: 'enemy',
      max_hp: 22,
      armor_class: 13,
      initiative_bonus: 2,
      legendary_max: 2,
      hp_formula: '4d8+4',
      challenge: '1',
      creature_type: 'beast',
      notes: 'Fuente: foto',
    })
  })

  it('turns an item into a storeroom definition with both languages and known properties only', () => {
    const draft = toDefinition(entry(item), 'es', '')
    expect(draft).toMatchObject({
      name: 'Hoja de ascuas',
      value_gp: 25,
      weight_lb: 3,
      origin: 'dm',
    })
    expect(draft.translations?.en?.name).toBe('Ember Blade')
    expect(draft.properties).toMatchObject({ dice: '1d8', damageType: 'slashing' })
  })

  it('keeps the English name of a forged item written in Spanish only', () => {
    const spanishOnly = { ...item, data: { index: item.data.index, es: item.data.es } }
    const draft = toDefinition(entry(spanishOnly), 'es', '')
    expect(draft.description).toBe('Una hoja que humea.')
    expect(draft.translations).toEqual({
      en: { name: 'Ember Blade', description: '' },
      es: { name: 'Hoja de ascuas', description: 'Una hoja que humea.' },
    })
  })

  it('names the field that is wrong, for the one repair request', () => {
    const broken = { ...item, data: { ...item.data, index: { ...item.data.index, costCp: -5 } } }
    const proposal = checkProposal(broken, 'library', 'es')
    expect(proposal).toMatchObject({ ok: false, problem: 'shape' })
    expect(proposal.ok ? '' : proposal.detail).toContain('data.index.costCp')
  })
})

describe('importer flow (RYT-191)', () => {
  it('completes what a single-language read leaves: index names and empty bodies', () => {
    const onlyEs = {
      ...spell,
      name_en: '',
      data: { ...spell.data, index: { ...spell.data.index, en: '' }, en: {} },
    }
    const proposal = checkProposal(onlyEs, 'campaign', 'es')
    expect(proposal.ok).toBe(true)
    if (proposal.ok) {
      expect((proposal.entry.data.index as { en: string }).en).toBe('Dardo de ascuas')
      expect(proposal.entry.data.en).toBeUndefined()
    }
  })

  it('makes keys from names', () => {
    expect(keyOf('Bola de fuego (versión 2)')).toBe('bola-de-fuego-version-2')
    expect(keyOf('¡¿?!')).toBe('entry')
  })

  it('refuses kinds a campaign does not keep and asks for the reader language', () => {
    const subclass = { ...spell, kind: 'subclass' }
    expect(checkProposal(subclass, 'campaign', 'es')).toMatchObject({ ok: false })
    expect(firstCheck({ ...creature }, 'campaign', 'en')).toMatchObject({ ok: true })
    expect(checkProposal({ ...creature }, 'campaign', 'en')).toMatchObject({
      ok: false,
      problem: 'language',
    })
  })

  it('groups the languages still missing, both for the Library', () => {
    const wolf = entry(creature)
    expect(missingLanguages(wolf, 'campaign', 'es')).toEqual([])
    expect(missingLanguages(wolf, 'library', 'es')).toEqual(['en'])
    expect(translationGroups([{ id: 'a', entry: wolf }], 'library', 'es')).toEqual([
      { language: 'en', items: [{ id: 'a', entry: wolf }] },
    ])
  })

  it('keeps keys unique within one import', () => {
    const a = entry(spell) as ImportEntry
    const keys = uniqueKeys([{ entry: a }, { entry: a }, { entry: a }]).map(
      (item) => item.entry.key,
    )
    expect(keys).toEqual(['ember-dart', 'ember-dart-2', 'ember-dart-3'])
  })
})
