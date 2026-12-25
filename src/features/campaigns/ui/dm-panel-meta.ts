import { type LucideIcon } from 'lucide-react'
import type { DmPanel, DmPanelGroup } from '../domain/dm-panels'
import { BookshelfGlyph } from '@/shared/ui/glyphs/drawings/bookshelf'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { DiceGlyph } from '@/shared/ui/glyphs/drawings/dice'
import { DragonGlyph } from '@/shared/ui/glyphs/drawings/dragon'
import { GolemGlyph } from '@/shared/ui/glyphs/drawings/golem'
import { PartyGlyph } from '@/shared/ui/glyphs/drawings/party'
import { PuzzleGlyph } from '@/shared/ui/glyphs/drawings/puzzle'
import { QuillGlyph } from '@/shared/ui/glyphs/drawings/quill'

/** The name of each command centre panel: the side navigation, the sheet and the home use it. */
export const dmPanelLabels = {
  bestiary: 'dm.panelBestiary',
  items: 'dm.panelItems',
  members: 'dm.panelMembers',
  treasury: 'dm.panelTreasury',
  modules: 'dm.panelModules',
  dice: 'dm.panelDice',
  content: 'dm.panelContent',
  ai: 'dm.panelAi',
  audit: 'dm.panelAudit',
} as const satisfies Record<DmPanel, string>

export const dmPanelIcons: Record<DmPanel, LucideIcon> = {
  bestiary: DragonGlyph,
  items: ChestGlyph,
  members: PartyGlyph,
  treasury: CoinsGlyph,
  modules: PuzzleGlyph,
  dice: DiceGlyph,
  content: BookshelfGlyph,
  ai: GolemGlyph,
  audit: QuillGlyph,
}

export const dmGroupLabels = {
  table: 'dm.groupTable',
  party: 'dm.groupParty',
  settings: 'dm.groupSettings',
} as const satisfies Record<DmPanelGroup, string>
