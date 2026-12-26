import { describe, expect, it } from 'vitest'
import type { Catalog, GlossaryEntry } from '@/features/glossary'
import type { ItemDefinition, ItemStack } from '@/features/inventory'
import type { Quest } from '@/features/quests'
import type { ShopAdmin, Storefront } from '@/features/shops'
import {
  characterDocs,
  creatureDocs,
  itemDocs,
  personDocs,
  questDocs,
  ruleDocs,
  shopAdminDocs,
  storeDocs,
  storefrontDocs,
} from './documents'
import { rankSearch } from './rank'
import type { SearchEntry, SearchRole } from './types'

const uuid = (at: number) => `00000000-0000-4000-8000-${String(at).padStart(12, '0')}`
/** The word only the DM may read. */
const secret = 'quimera'

const entry = (over: Partial<GlossaryEntry>): GlossaryEntry => ({
  id: 'rule.cover',
  category: 'rule',
  source: 'srd',
  edition: '2024',
  name: 'Cobertura',
  otherName: 'Cover',
  aliases: ['Parapeto'],
  otherAliases: ['Screen'],
  autolink: true,
  ...over,
})
const quest = (over: Partial<Quest> = {}): Quest => ({
  id: uuid(1),
  title: 'Fuego en los muelles',
  summary: 'Alguien quema los almacenes.',
  status: 'active',
  published: true,
  revision: 1,
  note: null,
  changed_at: null,
  updated_at: null,
  seen_at: null,
  objectives: [],
  ...over,
})
const objective = (at: number, body: string, over = {}) => ({
  id: uuid(at),
  body,
  visible: true,
  done: false,
  changed_at: null,
  ...over,
})
const person = (over = {}) => ({
  id: uuid(20),
  name: 'Nadia',
  kind: 'person' as const,
  aliases: ['La del faro'],
  role: 'Farera',
  place: 'La Puerta de Sal',
  faction: '',
  dm_only: false,
  archived: false,
  note: null as string | null,
  facts: [] as { body: string; dm_only: boolean }[],
  ...over,
})
const definition = (at: number, name: string, over: Partial<ItemDefinition> = {}) =>
  ({
    id: uuid(at),
    campaign_id: uuid(900),
    name,
    category: 'gear',
    icon: 'box',
    rarity: 'common',
    weight_tenths: 0,
    value_gp: null,
    description: '',
    translations: null,
    slot_kind: 'none',
    properties: {},
    origin: 'dm',
    archived: false,
    created_by: null,
    revision: 1,
    ...over,
  }) satisfies ItemDefinition
const stack = (at: number, definitionId: string, over: Partial<ItemStack> = {}) =>
  ({
    id: uuid(at),
    campaign_id: uuid(900),
    character_id: uuid(800),
    definition_id: definitionId,
    quantity: 1,
    equipped_slot: null,
    source: 'dm',
    notes: '',
    custom_name: null,
    image_path: null,
    revision: 1,
    ...over,
  }) satisfies ItemStack

const find = (docs: readonly SearchEntry[], query: string, role: SearchRole) => {
  const result = rankSearch(docs, query, { role })
  return [result.best, ...result.groups.flatMap((group) => group.rows)].filter(
    (one) => one !== null,
  )
}

describe('RYT-257 documents: rules', () => {
  it('lists what the campaign offers, never what it hid', () => {
    const cover = entry({})
    const hidden = entry({ id: 'rule.hidden', name: 'Regla retirada' })
    const catalog: Pick<Catalog, 'entries' | 'byId' | 'unlisted'> = {
      entries: [cover],
      byId: new Map([cover, hidden].map((one) => [one.id, one])),
      unlisted: [hidden],
    }
    const docs = ruleDocs(catalog, { 'rule.cover': { summary: 'Protege a quien está detrás.' } })
    expect(docs.map((doc) => doc.name)).toEqual(['Cobertura'])
    for (const query of ['cobertura', 'cover', 'parapeto', 'screen', 'protege'])
      expect(find(docs, query, 'player'), query).toHaveLength(1)
  })

  it('answers a kind of damage with the spell named after it', () => {
    const lightning = entry({ id: 'damage.lightning', category: 'damage', name: 'Relámpago' })
    const bolt = entry({
      id: 'spell.lightning-bolt',
      category: 'spell',
      name: 'Relámpago en línea',
      spell: { level: 3, school: 'evocation', classes: [], concentration: false, ritual: false },
    } as unknown as Partial<GlossaryEntry>)
    const docs = ruleDocs({ entries: [lightning, bolt] }, null)
    expect(find(docs, 'relampago', 'player').map((doc) => doc.id)).toEqual([bolt.id, lightning.id])
  })

  it('keeps house rules as their own kind', () => {
    const homebrew = {
      id: uuid(5),
      campaign_id: uuid(900),
      category: 'rule' as const,
      name: 'Marea viva',
      aliases: [],
      summary: 'Cada seis horas sube el agua.',
      body: '',
      facts: [],
      srd_ref: null,
      revision: 1,
      created_by: null,
      updated_by: null,
      updated_at: '',
    }
    const [doc] = ruleDocs({ entries: [entry({ source: 'homebrew', homebrew })] }, null)
    expect(doc).toMatchObject({ kind: 'house', text: homebrew.summary })
  })
})

describe('RYT-257 documents: what a character carries', () => {
  const rope = definition(1, 'Rope', { translations: { es: { name: 'Cuerda' } } })
  const loose = definition(2, 'Propuesta sin aceptar')

  it('indexes the stacks, not every definition that arrives with them', () => {
    const docs = itemDocs({ stacks: [stack(10, rope.id)], definitions: [rope, loose] }, 'es')
    expect(docs.map((doc) => doc.name)).toEqual(['Cuerda'])
    expect(find(docs, 'rope', 'player')).toHaveLength(1)
  })

  it('21. joins equal units and keeps a personal copy apart', () => {
    const stacks = [
      stack(10, rope.id, { quantity: 2 }),
      stack(11, rope.id, { quantity: 5 }),
      stack(12, rope.id, { custom_name: 'La fiel', notes: 'Regalo de Bruna' }),
      stack(13, rope.id, { quantity: 0 }),
    ]
    const docs = itemDocs({ stacks, definitions: [rope] }, 'es')
    expect(docs.map((doc) => [doc.name, doc.source.quantity, doc.source.itemId])).toEqual([
      ['Cuerda', 7, uuid(11)],
      ['La fiel', 1, uuid(12)],
    ])
    expect(find(docs, 'regalo bruna', 'player')).toEqual([docs[1]])
    expect(find(docs, 'cuerda', 'player')).toHaveLength(2)
  })
})

describe('RYT-257 documents: nothing hidden for a Player, no private note for the DM (S4)', () => {
  const quests = {
    dm: true,
    quests: [
      quest({
        note: `La ${secret} manda sobre los incendiarios`,
        objectives: [
          objective(2, 'Hablar con la farera', { done: true }),
          objective(3, `Encontrar la ${secret}`, { visible: false }),
          objective(4, 'Vigilar el muelle'),
        ],
      }),
      quest({ id: uuid(5), title: 'El trato oculto', published: false, status: 'completed' }),
    ],
  }
  const people = [
    person({
      note: `Trabaja para la ${secret}`,
      facts: [{ body: `Vio a la ${secret}`, dm_only: false }],
    }),
    person({ id: uuid(21), name: 'Rizz', dm_only: true, archived: true }),
  ]

  it('leaves drafts, hidden people and hidden objectives out of a Player search', () => {
    const docs = [...questDocs(quests, 'player'), ...personDocs(people, 'player')]
    expect(docs.map((doc) => doc.name)).toEqual(['Fuego en los muelles', 'Nadia'])
    for (const query of [secret, 'oculto', 'rizz']) expect(find(docs, query, 'player')).toEqual([])
    expect(JSON.stringify(docs)).not.toMatch(new RegExp(`${secret}|oculto|Rizz`))
  })

  it('finds them by name for the DM, marked as hidden before anything else', () => {
    const docs = [...questDocs(quests, 'dm'), ...personDocs(people, 'dm')]
    expect(find(docs, 'trato', 'dm')[0]).toMatchObject({ mark: 'hidden' })
    expect(find(docs, 'rizz', 'dm')[0]).toMatchObject({ mark: 'hidden' })
  })

  it('never reads a private note, a fact or a hidden objective, even for the DM', () => {
    const docs = [
      ...questDocs(quests, 'dm'),
      ...personDocs(people, 'dm'),
      ...creatureDocs([{ key: 'hb:1', name: 'Vigía', cr: '1', ac: 14, hp: 22 }]),
    ]
    expect(find(docs, secret, 'dm')).toEqual([])
    expect(JSON.stringify(docs)).not.toContain(secret)
  })

  it('answers a quest with the next open objective the Players see', () => {
    const [open] = questDocs(quests, 'dm')
    expect(open!.source.next).toBe('Vigilar el muelle')
    const [over] = questDocs(
      { quests: [quest({ status: 'failed', objectives: [objective(9, 'Tarde')] })] },
      'player',
    )
    expect(over).toMatchObject({ mark: 'done', source: { next: null } })
  })

  it('finds a person by role, place and alias, and marks the archived', () => {
    const docs = personDocs([person({ archived: true })], 'player')
    for (const query of ['farera', 'puerta de sal', 'la del faro'])
      expect(find(docs, query, 'player'), query).toHaveLength(1)
    expect(docs[0]!.mark).toBe('archived')
  })
})

describe('RYT-257 documents: shops, storeroom and party', () => {
  const wand = definition(30, 'Varita de chispas', { value_gp: 999 })
  const shop = { id: uuid(40), name: 'Almacén del puerto', description: '', is_open: true }

  it('finds a shop and what it sells, at the price of this character', () => {
    const storefront = {
      shops: [
        {
          ...shop,
          is_open: false,
          listings: [
            { id: uuid(41), price: 100, unit_price: 90, stock: 1, exclusive: false, item: wand },
          ],
        } as unknown as Storefront['shops'][number],
      ],
    }
    const docs = storefrontDocs(storefront, 'es')
    expect(docs.map((doc) => [doc.name, doc.mark])).toEqual([
      ['Almacén del puerto', 'closed'],
      ['Varita de chispas', 'closed'],
    ])
    expect(docs[1]!.source.sold).toEqual({
      listingId: uuid(41),
      shop: 'Almacén del puerto',
      price: 90,
    })
  })

  it('marks for the DM the shops and goods nobody can see', () => {
    const goods = (at: number, visibility: string, access: string[] = []) => ({
      id: uuid(at),
      definition_id: wand.id,
      price: 5,
      stock: null,
      visibility,
      access,
      revision: 1,
    })
    const admin = {
      items: [wand],
      shops: [
        {
          ...shop,
          visibility: 'party',
          access: [],
          listings: [
            goods(50, 'shop'),
            goods(51, 'hidden'),
            goods(52, 'selected'),
            goods(53, 'selected', [uuid(800)]),
          ],
        },
        { ...shop, id: uuid(60), visibility: 'hidden', access: [], listings: [goods(61, 'shop')] },
      ],
    } as unknown as Pick<ShopAdmin, 'items' | 'shops'>
    expect(shopAdminDocs(admin, 'es').map((doc) => doc.mark)).toEqual([
      undefined,
      undefined,
      'hidden',
      'hidden',
      undefined,
      'hidden',
      'hidden',
    ])
  })

  it('leaves what was archived out of the storeroom', () => {
    const items = [wand, definition(31, 'Varita rota', { archived: true })]
    expect(storeDocs(items, 'es').map((doc) => doc.name)).toEqual(['Varita de chispas'])
  })

  it('reads only names and classes of the party', () => {
    const member = (at: number, name: string, over = {}) => ({
      id: uuid(at),
      name,
      is_own: false,
      is_assigned: true,
      class_key: 'wizard',
      class_label: null,
      current_hp: 7,
      conditions: ['poisoned'],
      ...over,
    })
    const party = [
      member(70, 'Ilse', { is_own: true }),
      member(71, 'Tomás'),
      member(72, 'Reserva', { is_assigned: false }),
    ]
    const docs = characterDocs(party, 'player', () => 'Maga')
    expect(docs.map((doc) => [doc.name, doc.source.sheet])).toEqual([
      ['Ilse', true],
      ['Tomás', false],
    ])
    expect(JSON.stringify(docs)).not.toMatch(/poisoned|current_hp/)
    expect(characterDocs(party, 'dm', () => '')).toHaveLength(3)
  })
})
