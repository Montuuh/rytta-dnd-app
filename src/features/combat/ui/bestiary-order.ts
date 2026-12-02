import { ArrowDown01, ArrowDown10, ArrowDownAZ, ArrowDownZA } from 'lucide-react'
import type { CreatureSort } from '@/features/bestiary'

/** RYT-205: what the creatures are sorted by, and which way. */
export type BestiaryOrder = { sort: CreatureSort; descending: boolean }

/** Names and types read A to Z; numbers read lowest or highest first. */
export const directionKey = (sort: CreatureSort, descending: boolean) =>
  sort === 'name' || sort === 'type'
    ? descending
      ? 'bestiary.sort.za'
      : 'bestiary.sort.az'
    : descending
      ? 'bestiary.sort.high'
      : 'bestiary.sort.low'

/** The glyph of a direction: A-Z or Z-A for words, 0-9 or 9-0 for numbers. */
export const directionIcon = (sort: CreatureSort, descending: boolean) =>
  sort === 'name' || sort === 'type'
    ? descending
      ? ArrowDownZA
      : ArrowDownAZ
    : descending
      ? ArrowDown10
      : ArrowDown01
