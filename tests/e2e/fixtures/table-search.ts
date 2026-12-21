import type { Page } from '@playwright/test'
import { chronicleServer, fact, person } from './chronicles.ts'
import { combatServer } from './combat.ts'
import { characterId, identityFixture, rulePackState } from './identity.ts'
import { questServer } from './quests.ts'
import { shopsFixture } from './shops.ts'

/**
 * RYT-257: a campaign with something of every kind to find, and beside each a thing no Player may
 * learn of, named with a word that appears nowhere else.
 */
export const secrets = {
  rule: 'Agarrado',
  house: 'Zumbalarde',
  item: 'Quimerílex',
  quest: 'Oxidrante',
  objective: 'Verlunio',
  person: 'Tasmorda',
  fact: 'Grevillo',
  shop: 'Bóveda del contrabandista',
  creature: 'Yurmolga',
} as const
const everyModule = ['party', 'inventory', 'shops', 'quests', 'chronicles', 'combat', 'glossary']

export async function searchTable(
  page: Page,
  options: {
    as?: 'player' | 'dm'
    modules?: string[]
    /** Arin's conditions, as the sheet keeps them. */
    conditions?: string[]
    /** A fight is on and Arin acts first. */
    fight?: boolean
    fixture?: Parameters<typeof identityFixture>[1]
  } = {},
) {
  const dm = options.as === 'dm'
  await page.emulateMedia({ reducedMotion: 'reduce' })
  rulePackState.hidden = []
  const fixture = await identityFixture(page, {
    player: !dm,
    linkedPlayer: dm,
    party: true,
    inventory: true,
    sheet: 'complete',
    homebrew: true,
    modules: options.modules ?? everyModule,
    ...options.fixture,
  })
  if (options.conditions) fixture.vitalsOf(characterId)!.conditions = options.conditions
  // A thing the storeroom holds and nobody carries; a Player's payload can still name it.
  fixture.inventory.definitions.push({
    ...fixture.inventory.definitions[0]!,
    id: '80000000-0000-4000-8000-0000000000e1',
    name: `Yelmo ${secrets.item}`,
    description: '',
  })
  fixture.changeHomebrew('50000000-0000-4000-8000-000000000001', {
    summary: `Dormir al raso con un ${secrets.house} cerca no cuenta.`,
  })
  await page.route('**/rest/v1/character_resources?select=gold**', (route) =>
    route.fulfill({ json: [{ gold: 25 }] }),
  )
  const combat = combatServer()
  combat.act('save_combatant_template', {
    target_template: null,
    expected_revision: null,
    data: {
      name: secrets.creature,
      side: 'enemy',
      max_hp: 21,
      armor_class: 14,
      initiative_bonus: 1,
      legendary_max: 0,
      notes: '',
    },
    request_id: crypto.randomUUID(),
  })
  if (options.fight) combat.seedActive()
  await combat.install(page)
  const chronicles = chronicleServer({
    dm,
    campaign: {
      people: [
        person('70000000-0000-4000-8000-0000000000a1', 'Nadia del faro', {
          role: 'Farera',
          place: 'El faro viejo',
        }),
        person('70000000-0000-4000-8000-0000000000a2', `${secrets.person} la Sombra`, {
          role: 'Espía',
          dm_only: true,
        }),
      ],
      facts: [
        fact('70000000-0000-4000-8000-0000000000a1', {
          kind: 'milestone',
          status: null,
          body: `Sirve a ${secrets.fact}`,
          dm_only: true,
        }),
      ],
    },
  })
  await chronicles.install(page)
  const quests = questServer({ dm })
  const [lighthouse] = quests.quests()
  lighthouse!.title = 'Luces en el faro'
  lighthouse!.objectives.at(-1)!.body = `Romper el sello de ${secrets.objective}`
  quests.quests().at(-1)!.title = `La luna de ${secrets.quest}`
  await quests.install(page)
  await shopsFixture(page, fixture)
  return { fixture, combat, chronicles, quests }
}
