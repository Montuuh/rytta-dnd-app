import type { Both, SrdSource } from './lines'

/** `glance`, for the whole sheet, which also does without the details. */
export type SheetCell = { text: Both; detail?: Both; glance?: Both }
export type SheetTable = {
  id: string
  title: Both
  /** The title of the whole sheet, where a narrow leaf holds it on one line. */
  glance?: Both
  /** One per column; the first is the name of the row. */
  columns: Both[]
  rows: SheetCell[][]
} & ({ entry: string; source?: undefined } | { entry: null; source: SrdSource })

const same = (value: string | number): SheetCell => ({
  text: { es: String(value), en: String(value) },
})
const cell = (es: string, en: string, detail?: Both): SheetCell => ({
  text: { es, en },
  ...(detail && { detail }),
})
const short = (one: SheetCell, es: string, en: string): SheetCell => ({
  ...one,
  glance: { es, en },
})
const coins = { cp: 'pc', sp: 'pp', gp: 'po' }
const price = (amount: number, coin: keyof typeof coins) =>
  cell(`${amount} ${coins[coin]}`, `${amount} ${coin}`)

/** The names on the ruler. */
export const difficulties: {
  entry: null
  source: SrdSource
  steps: { dc: number; name: Both }[]
} = {
  entry: null,
  source: { doc: '5.2.1', page: { en: 6, es: 7 } },
  steps: [
    { dc: 5, name: { es: 'Muy fácil', en: 'Very easy' } },
    { dc: 10, name: { es: 'Fácil', en: 'Easy' } },
    { dc: 15, name: { es: 'Media', en: 'Medium' } },
    { dc: 20, name: { es: 'Difícil', en: 'Hard' } },
    { dc: 25, name: { es: 'Muy difícil', en: 'Very hard' } },
    { dc: 30, name: { es: 'Casi imposible', en: 'Nearly impossible' } },
  ],
}

export const objectArmor: SheetTable = {
  id: 'object.armor',
  entry: 'rule.breaking-objects',
  title: { es: 'CA de un objeto', en: 'AC of an object' },
  columns: [
    { es: 'Material', en: 'Material' },
    { es: 'CA', en: 'AC' },
  ],
  rows: [
    [
      short(cell('Tela, papel, cuerda', 'Cloth, paper, rope'), 'Tela, cuerda', 'Cloth, rope'),
      same(11),
    ],
    [
      short(cell('Cristal, vidrio, hielo', 'Crystal, glass, ice'), 'Cristal, hielo', 'Glass, ice'),
      same(13),
    ],
    [cell('Madera', 'Wood'), same(15)],
    [cell('Piedra', 'Stone'), same(17)],
    [cell('Hierro, acero', 'Iron, steel'), same(19)],
    [cell('Mithral', 'Mithral'), same(21)],
    [cell('Adamantina', 'Adamantine'), same(23)],
  ],
}

export const objectHitPoints: SheetTable = {
  id: 'object.hit-points',
  entry: 'rule.breaking-objects',
  title: { es: 'Puntos de golpe de un objeto', en: 'Hit Points of an object' },
  glance: { es: 'PG de un objeto', en: 'Object HP' },
  columns: [
    { es: 'Tamaño', en: 'Size' },
    { es: 'Frágil', en: 'Fragile' },
    { es: 'Resistente', en: 'Resilient' },
  ],
  rows: [
    [cell('Diminuto', 'Tiny', { es: 'botella, cerradura', en: 'bottle, lock' }), same(2), same(5)],
    [cell('Pequeño', 'Small', { es: 'cofre, laúd', en: 'chest, lute' }), same(3), same(10)],
    [
      cell('Mediano', 'Medium', { es: 'barril, candelabro', en: 'barrel, chandelier' }),
      same(4),
      same(18),
    ],
    [
      cell('Grande', 'Large', { es: 'carreta, mesa de comedor', en: 'cart, dining table' }),
      same(5),
      same(27),
    ],
  ],
}

export const damageByLevel: SheetTable = {
  id: 'damage.by-level',
  entry: null,
  source: { doc: '5.1', page: { en: 196 } },
  title: { es: 'Daño según el nivel', en: 'Damage by level' },
  columns: [
    { es: 'Nivel', en: 'Level' },
    { es: 'Molesta', en: 'Setback' },
    { es: 'Peligrosa', en: 'Dangerous' },
    { es: 'Mortal', en: 'Deadly' },
  ],
  rows: [
    [cell('1 a 4', '1–4'), same('1d10'), same('2d10'), same('4d10')],
    [cell('5 a 10', '5–10'), same('2d10'), same('4d10'), same('10d10')],
    [cell('11 a 16', '11–16'), same('4d10'), same('10d10'), same('18d10')],
    [cell('17 a 20', '17–20'), same('10d10'), same('18d10'), same('24d10')],
  ],
}

/** The Spanish edition prints 3 po for a wealthy meal, dearer than the aristocratic one: a misprint. */
export const innPrices: SheetTable = {
  id: 'inn',
  entry: null,
  source: { doc: '5.2.1', page: { en: 101, es: 110 } },
  title: { es: 'Posada y comida', en: 'Inn and food' },
  columns: [
    { es: 'Calidad', en: 'Quality' },
    { es: 'Noche', en: 'Night' },
    { es: 'Comida', en: 'Meal' },
  ],
  rows: [
    [cell('Miserable', 'Squalid'), price(7, 'cp'), price(1, 'cp')],
    [cell('Pobre', 'Poor'), price(1, 'sp'), price(2, 'cp')],
    [cell('Modesta', 'Modest'), price(5, 'sp'), price(1, 'sp')],
    [cell('Cómoda', 'Comfortable'), price(8, 'sp'), price(2, 'sp')],
    [cell('Lujosa', 'Wealthy'), price(2, 'gp'), price(3, 'sp')],
    [cell('Aristocrática', 'Aristocratic'), price(4, 'gp'), price(6, 'sp')],
  ],
}
