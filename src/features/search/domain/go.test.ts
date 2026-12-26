import { describe, expect, it } from 'vitest'
import { es } from '@/shared/i18n/es'
import { goDocs, type GoInput } from './go'
import { rankSearch } from './rank'
import { exploreRoute, searchRoute } from './routes'

const go = (over: Partial<GoInput> = {}) =>
  goDocs({
    role: 'dm',
    campaignId: 'c1',
    modules: ['party', 'inventory', 'glossary'],
    pathname: '/campaign/c1/shops',
    search: '?shop=s1',
    t: (key) => es[key],
    ...over,
  })

describe('RYT-257 "Ir a"', () => {
  it('gives the DM the ten places and eight actions of the quick switcher', () => {
    const own = go().filter(({ source }) => source.place !== 'screen')
    expect(own.map((doc) => [doc.id, doc.name, doc.source.to])).toEqual([
      ['panel-home', 'Inicio', '/campaign/c1'],
      ['panel-bestiary', 'Bestiario', '/campaign/c1/members?panel=bestiary'],
      ['panel-items', 'Almacén de objetos', '/campaign/c1/members?panel=items'],
      ['panel-members', 'Miembros', '/campaign/c1/members'],
      ['panel-treasury', 'Tesorería', '/campaign/c1/members?panel=treasury'],
      ['panel-modules', 'Módulos activos', '/campaign/c1/members?panel=modules'],
      ['panel-dice', 'Dados', '/campaign/c1/members?panel=dice'],
      ['panel-content', 'Contenido', '/campaign/c1/members?panel=content'],
      ['panel-ai', 'IA externa', '/campaign/c1/members?panel=ai'],
      ['panel-audit', 'Auditoría', '/campaign/c1/members?panel=audit'],
      ['action-invite', 'Invitar jugador', '/campaign/c1/members?do=invite'],
      ['action-loot', 'Repartir botín', '/campaign/c1/members?panel=items&do=loot'],
      ['action-reward', 'Recompensa', '/campaign/c1/shops?shop=s1&do=reward'],
      ['action-show', 'Mostrar', '/campaign/c1/shops?shop=s1&do=show'],
      ['action-newCreature', 'Nueva criatura', '/campaign/c1/members?panel=bestiary&do=new'],
      ['action-newItem', 'Nuevo objeto', '/campaign/c1/members?panel=items&do=new'],
      ['action-setLevel', 'Fijar nivel del grupo', '/campaign/c1/party?level=set'],
      ['action-viewPlayer', 'Ver como jugador', '/campaign/c1/shops?shop=s1&do=view-player'],
    ])
  })

  it('finds them by name, by their hidden words, and by a word of each', () => {
    const best = (query: string) => rankSearch(go(), query, { role: 'dm' }).best?.id
    expect(best('bestiario')).toBe('panel-bestiary')
    expect(best('monstruos')).toBe('panel-bestiary')
    expect(best('nueva monstruo')).toBe('action-newCreature')
    expect(best('nivel')).toBe('action-setLevel')
    expect(best('botin')).toBe('action-loot')
    expect(best('ver como')).toBe('action-viewPlayer')
    expect(best('vista jugador')).toBe('action-viewPlayer')
  })

  it('opens the cheat sheet by its words, for whoever has it (RYT-268)', () => {
    const best = (query: string, over: Partial<GoInput> = {}) =>
      rankSearch(go({ cheatSheet: true, ...over }), query, { role: 'dm' }).best?.id
    for (const query of ['chuleta', 'abrir la chuleta', 'pantalla del dm'])
      expect(best(query), query).toBe('action-cheatSheet')
    expect(best('chuleta', { cheatSheet: false })).toBeUndefined()
    expect(best('chuleta', { role: 'player' })).toBeUndefined()
    const doc = go({ cheatSheet: true }).find(({ id }) => id === 'action-cheatSheet')!
    expect(doc.source.typed).toBe(true)
    expect(searchRoute('c1', doc.source)).toBeNull()
  })

  it('gives the DM every screen too, also the ones closed to Players', () => {
    const screens = go({ modules: [] }).filter(({ source }) => source.place === 'screen')
    expect(screens.map(({ name }) => name)).toEqual([
      ...['Grupo', 'Inventario', 'Alijo', 'Tiendas', 'Misiones', 'Crónicas'],
      ...['Combate', 'Mesa', 'Glosario', 'Próxima sesión'],
    ])
    const best = (query: string) => rankSearch(go(), query, { role: 'dm' }).best?.name
    for (const [query, name] of [
      ['misiones', 'Misiones'],
      ['tiendas', 'Tiendas'],
      ['cronicas', 'Crónicas'],
      ['mapa', 'Mesa'],
      ['inventario', 'Inventario'],
      ['combate', 'Combate'],
    ])
      expect(best(query!)).toBe(name)
  })

  it('finds the next session by its name and by asking when: the DM’s page, a Player’s card', () => {
    for (const [role, to] of [
      ['dm', '/campaign/c1/next-session'],
      ['player', '/campaign/c1/party'],
    ] as const)
      for (const query of ['proxima sesion', 'fecha', 'calendario', 'cuando jugamos'])
        expect(rankSearch(go({ role }), query, { role }).best?.source).toMatchObject({ to })
    // Without Grupo a Player has no card to be led to.
    const closed = go({ role: 'player', modules: ['inventory'] })
    expect(closed.map(({ name }) => name)).toEqual(['Inventario', 'Alijo'])
  })

  it('finds the stash by its name and by what others call it (RYT-265)', () => {
    for (const role of ['dm', 'player'] as const)
      for (const query of ['alijo', 'botin comun', 'cofre', 'fondo', 'bolsa'])
        expect(rankSearch(go({ role }), query, { role }).best?.id, query).toBe('screen-stash')
    // What the DM hands out keeps its word, and a closed inventory has no stash.
    expect(rankSearch(go(), 'botin', { role: 'dm' }).best?.id).toBe('action-loot')
    expect(go({ role: 'player', modules: ['party'] }).map(({ id }) => id)).not.toContain(
      'screen-stash',
    )
  })

  it('gives a Player the screens they have open and nothing of the DM (S5)', () => {
    const screens = go({ role: 'player' })
    expect(screens.map((doc) => [doc.name, doc.source.to, doc.source.place])).toEqual([
      ['Grupo', '/campaign/c1/party', 'screen'],
      ['Inventario', '/campaign/c1/inventory', 'screen'],
      ['Alijo', '/campaign/c1/inventory?view=stash', 'screen'],
      ['Glosario', '/campaign/c1/glossary', 'screen'],
      ['Próxima sesión', '/campaign/c1/party', 'screen'],
    ])
    expect(go({ role: 'player', modules: [] })).toEqual([])
  })
})

describe('RYT-257 where a result leads', () => {
  it('opens a rule over the results and everything else on its page', () => {
    const to = (source: Parameters<typeof searchRoute>[1]) => searchRoute('c1', source)
    expect(to({ kind: 'rule', entry: {} as never })).toBeNull()
    expect(to({ kind: 'house', entry: {} as never, homebrew: {} as never })).toBeNull()
    expect(
      to({
        kind: 'item',
        itemId: 'i1',
        characterId: 'p1',
        description: '',
        quantity: 1,
        equipped: false,
      }),
    ).toBe('/campaign/c1/inventory?character=p1&item=i1')
    expect(to({ kind: 'creature', key: 'srd:goblin', ac: 1, hp: 1, cr: null })).toBe(
      '/campaign/c1/members?panel=bestiary&creature=srd%3Agoblin',
    )
    expect(to({ kind: 'store', definitionId: 'd1', description: '', rarity: 'common' })).toBe(
      '/campaign/c1/members?panel=items&item=d1',
    )
    expect(to({ kind: 'quest', questId: 'q1', status: 'active', next: null })).toBe(
      '/campaign/c1/quests?quest=q1',
    )
    expect(to({ kind: 'person', personId: 'n1', faction: false, role: '', place: '' })).toBe(
      '/campaign/c1/chronicles/cast?person=n1',
    )
    expect(to({ kind: 'shop', shopId: 's1', sold: null })).toBe('/campaign/c1/shops?shop=s1')
    expect(to({ kind: 'shop', shopId: 's1', sold: { listingId: 'l1', shop: '', price: 1 } })).toBe(
      '/campaign/c1/shops?shop=s1&listing=l1',
    )
    const character = { kind: 'character', characterId: 'p1', className: '' } as const
    expect(to({ ...character, sheet: true })).toBe('/campaign/c1/party/p1')
    expect(to({ ...character, sheet: false })).toBe('/campaign/c1/party')
    expect(to(go()[0]!.source)).toBe('/campaign/c1')
  })

  it('carries what was typed to the glossary page, only for who has it', () => {
    expect(exploreRoute('/campaign/c1/glossary', ' muro de fuego ')).toBe(
      '/campaign/c1/glossary?q=muro+de+fuego',
    )
    expect(exploreRoute('/campaign/c1/glossary', ' ')).toBe('/campaign/c1/glossary')
    expect(exploreRoute(null, 'muro')).toBeNull()
  })
})
