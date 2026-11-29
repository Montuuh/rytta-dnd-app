export type TarotEntry = {
  kind: string
  key: string
  name_en: string
  name_es: string
  data: { index?: Record<string, unknown>; en?: unknown; es?: unknown }
}
export type Named = { key: string; en: string; es: string }
export const source: { title: string; url: string; license: string }
export const suits: Named[]
export const ranks: Named[]
export const majors: [string, string, string, string, string][]
export const cardKey: (suit: string, rank: string) => string
export const majorKey: (key: string) => string
export const entries: TarotEntry[]
export const contentFile: { format: 'rytta-content'; version: 1; entries: TarotEntry[] }
