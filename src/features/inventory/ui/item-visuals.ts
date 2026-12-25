import { Ban, Check, GitMerge, Hourglass, X, type LucideIcon } from 'lucide-react'
import type { ProposalStatus } from '../domain/catalogue'
import type { EquipmentSlot, ItemCategory } from '../domain/item'
import type { GlyphIcon } from '@/shared/ui/glyphs/create-glyph'
import { SwordGlyph } from '@/shared/ui/glyphs/drawings/sword'
import { LeatherArmorGlyph } from '@/shared/ui/glyphs/drawings/leather-armor'
import { ShieldGlyph } from '@/shared/ui/glyphs/drawings/shield'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'
import { PotionGlyph } from '@/shared/ui/glyphs/drawings/potion'
import { QuiverGlyph } from '@/shared/ui/glyphs/drawings/quiver'
import { ToolboxGlyph } from '@/shared/ui/glyphs/drawings/toolbox'
import { GemGlyph } from '@/shared/ui/glyphs/drawings/gem'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'
import { HelmGlyph } from '@/shared/ui/glyphs/drawings/helm'
import { PendantGlyph } from '@/shared/ui/glyphs/drawings/pendant'
import { CloakGlyph } from '@/shared/ui/glyphs/drawings/cloak'
import { CuirassGlyph } from '@/shared/ui/glyphs/drawings/cuirass'
import { GlovesGlyph } from '@/shared/ui/glyphs/drawings/gloves'
import { BeltGlyph } from '@/shared/ui/glyphs/drawings/belt'
import { BootGlyph } from '@/shared/ui/glyphs/drawings/boot'
import { RingGlyph } from '@/shared/ui/glyphs/drawings/ring'

// Shared icon and rarity marks for satchel tiles, the storeroom and shops.
export const categoryIcons: Record<ItemCategory, string> = {
  weapon: 'sword',
  armor: 'shirt',
  shield: 'shield',
  gear: 'backpack',
  consumable: 'flask-conical',
  ammo: 'feather',
  tool: 'wrench',
  treasure: 'gem',
  quest: 'scroll',
}
/** What a category is drawn as. Ammunition is stored with the feather of its fletching. */
export const categoryGlyphs: Record<ItemCategory, GlyphIcon> = {
  weapon: SwordGlyph,
  armor: LeatherArmorGlyph,
  shield: ShieldGlyph,
  gear: BackpackGlyph,
  consumable: PotionGlyph,
  ammo: QuiverGlyph,
  tool: ToolboxGlyph,
  treasure: GemGlyph,
  quest: ScrollGlyph,
}
export const slotGlyphs: Record<EquipmentSlot, GlyphIcon> = {
  head: HelmGlyph,
  neck: PendantGlyph,
  cloak: CloakGlyph,
  body: CuirassGlyph,
  hands: GlovesGlyph,
  belt: BeltGlyph,
  feet: BootGlyph,
  ring_1: RingGlyph,
  ring_2: RingGlyph,
  main_hand: SwordGlyph,
  off_hand: ShieldGlyph,
}
export const rarityPips = {
  common: 1,
  uncommon: 2,
  rare: 3,
  very_rare: 4,
  legendary: 5,
  artifact: 6,
}

/** RYT-105 proposal states; the word always travels with the glyph. */
export const statusGlyphs: Record<ProposalStatus, LucideIcon> = {
  pending: Hourglass,
  accepted: Check,
  merged: GitMerge,
  rejected: X,
  cancelled: Ban,
}
