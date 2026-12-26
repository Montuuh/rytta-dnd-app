import { AmphoraGlyph } from '@/shared/ui/glyphs/drawings/amphora'
import { AnvilGlyph } from '@/shared/ui/glyphs/drawings/anvil'
import { AppleGlyph } from '@/shared/ui/glyphs/drawings/apple'
import { AxeGlyph } from '@/shared/ui/glyphs/drawings/axe'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'
import { BonesGlyph } from '@/shared/ui/glyphs/drawings/bones'
import { BootGlyph } from '@/shared/ui/glyphs/drawings/boot'
import { BowGlyph } from '@/shared/ui/glyphs/drawings/bow'
import { ChainGlyph } from '@/shared/ui/glyphs/drawings/chain'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { CompassGlyph } from '@/shared/ui/glyphs/drawings/compass'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { CrownGlyph } from '@/shared/ui/glyphs/drawings/crown'
import { DropsGlyph } from '@/shared/ui/glyphs/drawings/drops'
import { FeatherGlyph } from '@/shared/ui/glyphs/drawings/feather'
import { FlameGlyph } from '@/shared/ui/glyphs/drawings/flame'
import { GemGlyph } from '@/shared/ui/glyphs/drawings/gem'
import { GiftGlyph } from '@/shared/ui/glyphs/drawings/gift'
import { GlovesGlyph } from '@/shared/ui/glyphs/drawings/gloves'
import { HourglassGlyph } from '@/shared/ui/glyphs/drawings/hourglass'
import { KeyGlyph } from '@/shared/ui/glyphs/drawings/key'
import { LanternGlyph } from '@/shared/ui/glyphs/drawings/lantern'
import { LeatherArmorGlyph } from '@/shared/ui/glyphs/drawings/leather-armor'
import { MapGlyph } from '@/shared/ui/glyphs/drawings/map'
import { MeatGlyph } from '@/shared/ui/glyphs/drawings/meat'
import { MedkitGlyph } from '@/shared/ui/glyphs/drawings/medkit'
import { OpenBookGlyph } from '@/shared/ui/glyphs/drawings/open-book'
import { PendantGlyph } from '@/shared/ui/glyphs/drawings/pendant'
import { PickaxeGlyph } from '@/shared/ui/glyphs/drawings/pickaxe'
import { PotionGlyph } from '@/shared/ui/glyphs/drawings/potion'
import { RibbonGlyph } from '@/shared/ui/glyphs/drawings/ribbon'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'
import { ShellGlyph } from '@/shared/ui/glyphs/drawings/shell'
import { ShieldGlyph } from '@/shared/ui/glyphs/drawings/shield'
import { SkullGlyph } from '@/shared/ui/glyphs/drawings/skull'
import { SparklesGlyph } from '@/shared/ui/glyphs/drawings/sparkles'
import { SpectaclesGlyph } from '@/shared/ui/glyphs/drawings/spectacles'
import { SwordGlyph } from '@/shared/ui/glyphs/drawings/sword'
import { TargetGlyph } from '@/shared/ui/glyphs/drawings/target'
import { TentGlyph } from '@/shared/ui/glyphs/drawings/tent'
import { ToolboxGlyph } from '@/shared/ui/glyphs/drawings/toolbox'
import { WandGlyph } from '@/shared/ui/glyphs/drawings/wand'
import { WarhammerGlyph } from '@/shared/ui/glyphs/drawings/warhammer'
import type { GlyphIcon } from '@/shared/ui/glyphs/create-glyph'

// The keys are stored on item definitions, so they keep the names they were saved with.
export const itemIcons: Record<string, GlyphIcon> = {
  package: ChestGlyph,
  sword: SwordGlyph,
  swords: CrossedSwordsGlyph,
  axe: AxeGlyph,
  hammer: WarhammerGlyph,
  'bow-arrow': BowGlyph,
  target: TargetGlyph,
  'wand-sparkles': WandGlyph,
  shield: ShieldGlyph,
  shirt: LeatherArmorGlyph,
  crown: CrownGlyph,
  glasses: SpectaclesGlyph,
  ribbon: RibbonGlyph,
  medal: PendantGlyph,
  hand: GlovesGlyph,
  footprints: BootGlyph,
  gem: GemGlyph,
  link: ChainGlyph,
  'flask-conical': PotionGlyph,
  'heart-pulse': MedkitGlyph,
  amphora: AmphoraGlyph,
  drumstick: MeatGlyph,
  apple: AppleGlyph,
  droplets: DropsGlyph,
  flame: FlameGlyph,
  lamp: LanternGlyph,
  feather: FeatherGlyph,
  scroll: ScrollGlyph,
  'book-open': OpenBookGlyph,
  map: MapGlyph,
  compass: CompassGlyph,
  key: KeyGlyph,
  wrench: ToolboxGlyph,
  pickaxe: PickaxeGlyph,
  anvil: AnvilGlyph,
  backpack: BackpackGlyph,
  tent: TentGlyph,
  coins: CoinsGlyph,
  gift: GiftGlyph,
  hourglass: HourglassGlyph,
  sparkles: SparklesGlyph,
  shell: ShellGlyph,
  bone: BonesGlyph,
  skull: SkullGlyph,
}
export const iconKeys = Object.keys(itemIcons)
