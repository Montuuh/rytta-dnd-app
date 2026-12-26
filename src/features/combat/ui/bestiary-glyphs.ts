import { DevilMaskGlyph } from '@/shared/ui/glyphs/drawings/devil-mask'
import { DragonCrestGlyph } from '@/shared/ui/glyphs/drawings/dragon-crest'
import { FairyGlyph } from '@/shared/ui/glyphs/drawings/fairy'
import { GiantGlyph } from '@/shared/ui/glyphs/drawings/giant'
import { GolemGlyph } from '@/shared/ui/glyphs/drawings/golem'
import { GriffinGlyph } from '@/shared/ui/glyphs/drawings/griffin'
import { HauntingGlyph } from '@/shared/ui/glyphs/drawings/haunting'
import { PersonGlyph } from '@/shared/ui/glyphs/drawings/person'
import { SlimeGlyph } from '@/shared/ui/glyphs/drawings/slime'
import { TentaclesGlyph } from '@/shared/ui/glyphs/drawings/tentacles'
import { TwistedTreeGlyph } from '@/shared/ui/glyphs/drawings/twisted-tree'
import { WhirlwindGlyph } from '@/shared/ui/glyphs/drawings/whirlwind'
import { WingsGlyph } from '@/shared/ui/glyphs/drawings/wings'
import { WolfGlyph } from '@/shared/ui/glyphs/drawings/wolf'
import type { GlyphIcon } from '@/shared/ui/glyphs/create-glyph'
import type { CreatureType } from '@/features/bestiary'

/**
 * One glyph per creature type (ADR 029): the type tiles, and the list tokens of creatures without
 * an image, so the eye can find "the undead" or "the dragons" in a long list. Skull stays reserved
 * for defeat.
 */
export const typeGlyphs: Record<CreatureType, GlyphIcon> = {
  aberration: TentaclesGlyph,
  beast: WolfGlyph,
  celestial: WingsGlyph,
  construct: GolemGlyph,
  dragon: DragonCrestGlyph,
  elemental: WhirlwindGlyph,
  fey: FairyGlyph,
  fiend: DevilMaskGlyph,
  giant: GiantGlyph,
  humanoid: PersonGlyph,
  monstrosity: GriffinGlyph,
  ooze: SlimeGlyph,
  plant: TwistedTreeGlyph,
  undead: HauntingGlyph,
}
