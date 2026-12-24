import type { LucideIcon } from 'lucide-react'
import type { GlossaryEntry, HomebrewEntry } from '@/features/glossary'
import type { QuestStatus } from '@/features/quests'

/** Every kind of result, in the order its group is drawn: fixed, so the hand learns it. */
export const searchKinds = [
  'rule',
  'house',
  'item',
  'creature',
  'store',
  'quest',
  'person',
  'shop',
  'character',
  'go',
] as const
export type SearchKind = (typeof searchKinds)[number]

/** Who the results are for. The DM in Player view searches as `player`. */
export type SearchRole = 'player' | 'dm'

/** `hidden` wins over the others: it is the one a DM must not miss, and no Player ever gets it. */
export type SearchMark = 'hidden' | 'done' | 'closed' | 'archived'

export type SearchDoc = {
  /** Unique inside its kind. */
  id: string
  kind: SearchKind
  /** As shown, in the reader's language. */
  name: string
  /** Aliases and the name in the other language. */
  also: readonly string[]
  /** Words that find it without being shown (the places and actions of "Ir a"). */
  words: string
  /** Longer text, a last resort: it never makes a best match. */
  text: string
  mark?: SearchMark
  /** A spell is likelier meant than the kind of damage its name mentions. */
  sort?: 'spell' | 'damage'
}

/** What a result is made of, for its answer, its second line and where it leads. */
export type SearchSource =
  | { kind: 'rule'; entry: GlossaryEntry }
  | { kind: 'house'; entry: GlossaryEntry; homebrew: HomebrewEntry }
  | {
      kind: 'item'
      itemId: string
      characterId: string
      description: string
      quantity: number
      equipped: boolean
    }
  | {
      kind: 'creature'
      key: string
      /** The official creature that a campaign version stands for. */
      srdId?: string
      ac: number
      hp: number
      cr: string | null
    }
  | { kind: 'store'; definitionId: string; description: string; rarity: StoreRarity }
  | { kind: 'quest'; questId: string; status: QuestStatus; next: string | null }
  | { kind: 'person'; personId: string; faction: boolean; role: string; place: string }
  | {
      kind: 'shop'
      shopId: string
      sold: { listingId: string; shop: string; price: number } | null
    }
  | { kind: 'character'; characterId: string; className: string; sheet: boolean }
  | {
      kind: 'go'
      /** Null for the cheat sheet, which opens over whatever screen the reader is on. */
      to: string | null
      icon: LucideIcon
      place: 'panel' | 'action' | 'screen'
      /** Found by typing only: the list before typing has to fit above a phone's keyboard. */
      typed?: true
    }
export type StoreRarity = 'common' | 'uncommon' | 'rare' | 'very_rare' | 'legendary' | 'artifact'

/** A document of one kind with the source of that kind. */
export type SearchEntry = {
  [K in SearchKind]: SearchDoc & { kind: K; source: Extract<SearchSource, { kind: K }> }
}[SearchKind]
export type SearchEntryOf<K extends SearchKind> = Extract<SearchEntry, { kind: K }>
