import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { campaignId, characterId, identityFixture } from './identity.ts'
import type { Face } from './secrets.ts'
import { localPaintings, stashFixture } from './stash.ts'

/** RYT-290: a character with the real things of the rules: what each one is and does comes from the SRD files. */
type Index = {
  key: string
  category: string
  icon: string
  slot_kind: string
  rarity?: string
  weightLb: number
  properties?: Record<string, unknown>
}
type Entry = {
  key: string
  name_en: string
  name_es: string
  data: { index: Index; en: { description: string }; es: { description: string } }
}
const read = <T>(name: string): T =>
  JSON.parse(readFileSync(`tests/fixtures/srd/items/${name}.json`, 'utf8')) as T
const magic = new Map(
  read<{ entries: Entry[] }>('magic-items').entries.map((entry) => [entry.key, entry]),
)
const basic = new Map(
  read<{ items: (Index & { name: { en: string; es: string } })[] }>('basic-items').items.map(
    (item) => [item.key, item],
  ),
)
const known = (key: string) => {
  const found = magic.get(key)
  if (found)
    return {
      index: found.data.index,
      en: { name: found.name_en, description: found.data.en.description },
      es: { name: found.name_es, description: found.data.es.description },
    }
  const item = basic.get(key)
  if (!item) throw new Error(`No item ${key}`)
  return {
    index: item,
    en: { name: item.name.en, description: '' },
    es: { name: item.name.es, description: '' },
  }
}

export async function wardrobe(
  page: Page,
  options: Parameters<typeof identityFixture>[1] = {},
  build: Record<string, unknown> = {},
) {
  const fixture = await identityFixture(page, {
    player: true,
    party: true,
    sheet: 'complete',
    inventory: true,
    ...options,
  })
  await localPaintings(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const sheet = fixture.sheetOf(characterId)!
  Object.assign(sheet, {
    level: 5,
    max_hp: 44,
    build: {
      ...sheet.build,
      classKey: 'fighter',
      classLabel: 'Guerrero',
      acOverride: null,
      baseAbilities: { str: 14, dex: 14, con: 14, int: 10, wis: 12, cha: 10 },
      bonuses: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
      ...build,
    },
  })
  const { definitions, stacks } = fixture.inventory
  const shape = definitions[0]!
  stacks.splice(0)
  const define = (key: string, over: Record<string, unknown> = {}) => {
    const { index, en, es } = known(key)
    const definition = {
      ...shape,
      id: crypto.randomUUID(),
      name: es.name,
      category: index.category,
      icon: index.icon,
      slot_kind: index.slot_kind,
      rarity: index.rarity ?? 'common',
      weight_lb: index.weightLb,
      weight_tenths: Math.round(index.weightLb * 10),
      properties: index.properties ?? {},
      description: es.description,
      translations: { en, es },
      basic_key: index.key,
      value_gp: 1,
      ...over,
    }
    definitions.push(definition as never)
    return definition
  }
  let next = 1
  /** `quantity` of one in a satchel, or one of them on. */
  const put = (
    key: string,
    over: Record<string, unknown> & { slot?: string; who?: string } = {},
    item: Record<string, unknown> = {},
  ) => {
    const definition = define(key, item)
    const { slot = null, who = characterId, ...rest } = over
    const stack = {
      id: `9${String(next++).padStart(7, '0')}-0000-4000-8000-000000000000`,
      campaign_id: campaignId,
      character_id: who,
      definition_id: definition.id as string,
      attunement: null as string | null,
      quantity: 1,
      equipped_slot: slot,
      source: 'dm',
      notes: '',
      revision: 0,
      ...rest,
    }
    stacks.push(stack as never)
    return { definition, stack }
  }
  /** RYT-293: the same, given as something else. */
  const hide = (key: string, face: Partial<Face>, over: Parameters<typeof put>[1] = {}) => {
    const { definition: truth, stack } = put(key, over)
    const { secrets } = fixture.inventory
    const seems: Face = {
      hidden: true,
      name: 'Cosa',
      description: '',
      translations: null,
      looks: null,
      value_gp: null,
      sealed: true,
      by_rest: true,
      curse: 'acts',
      ...face,
    }
    stack.definition_id = secrets.hide(truth as never, seems).id
    return { truth, stack }
  }
  return { fixture, sheet, define, put, hide, stash: () => stashFixture(page) }
}
