import { Activity, BellRing, CircleDot, CircleSlash, Link2, type LucideIcon } from 'lucide-react'
import type { GlossaryCategory } from '../domain/catalog'
import type { FactKey } from '../domain/types'
import { BatteredFaceGlyph } from '@/shared/ui/glyphs/drawings/battered-face'
import { BicepsGlyph } from '@/shared/ui/glyphs/drawings/biceps'
import { BootsGlyph } from '@/shared/ui/glyphs/drawings/boots'
import { BurstConeGlyph } from '@/shared/ui/glyphs/drawings/burst-cone'
import { CastleGlyph } from '@/shared/ui/glyphs/drawings/castle'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { DiceGlyph } from '@/shared/ui/glyphs/drawings/dice'
import { DoorGlyph } from '@/shared/ui/glyphs/drawings/door'
import { HalfHeartGlyph } from '@/shared/ui/glyphs/drawings/half-heart'
import { HourglassGlyph } from '@/shared/ui/glyphs/drawings/hourglass'
import { LaurelsGlyph } from '@/shared/ui/glyphs/drawings/laurels'
import { OpenBookGlyph } from '@/shared/ui/glyphs/drawings/open-book'
import { QuillGlyph } from '@/shared/ui/glyphs/drawings/quill'
import { RockfallGlyph } from '@/shared/ui/glyphs/drawings/rockfall'
import { ShieldGlyph } from '@/shared/ui/glyphs/drawings/shield'
import { SwordGlyph } from '@/shared/ui/glyphs/drawings/sword'
import { SwordArmGlyph } from '@/shared/ui/glyphs/drawings/sword-arm'
import { TalkGlyph } from '@/shared/ui/glyphs/drawings/talk'
import { TargetGlyph } from '@/shared/ui/glyphs/drawings/target'
import { WandGlyph } from '@/shared/ui/glyphs/drawings/wand'

export const categoryIcons: Record<GlossaryCategory, LucideIcon> = {
  condition: BatteredFaceGlyph,
  action: SwordArmGlyph,
  rule: OpenBookGlyph,
  area: BurstConeGlyph,
  attitude: TalkGlyph,
  hazard: RockfallGlyph,
  ability: BicepsGlyph,
  skill: TargetGlyph,
  damage: HalfHeartGlyph,
  property: SwordGlyph,
  mastery: CrossedSwordsGlyph,
  spell: WandGlyph,
  feature: LaurelsGlyph,
  lore: CastleGlyph,
  other: QuillGlyph,
}

export const factIcons: Record<FactKey, LucideIcon> = {
  action: SwordArmGlyph,
  cause: Link2,
  trigger: BellRing,
  effect: CircleDot,
  attack: CrossedSwordsGlyph,
  save: ShieldGlyph,
  check: DiceGlyph,
  speed: BootsGlyph,
  damage: HalfHeartGlyph,
  duration: HourglassGlyph,
  escape: DoorGlyph,
  ends: CircleSlash,
}
export const customFactIcon = Activity
