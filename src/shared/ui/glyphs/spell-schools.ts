import { CastingHandGlyph } from './drawings/casting-hand'
import { CrystalBallGlyph } from './drawings/crystal-ball'
import { GateGlyph } from './drawings/gate'
import { HeartKeyGlyph } from './drawings/heart-key'
import { RisingHandGlyph } from './drawings/rising-hand'
import { SplitMaskGlyph } from './drawings/split-mask'
import { StarShieldGlyph } from './drawings/star-shield'
import { TransformGlyph } from './drawings/transform'

export const schoolGlyphs = {
  abjuration: StarShieldGlyph,
  conjuration: GateGlyph,
  divination: CrystalBallGlyph,
  enchantment: HeartKeyGlyph,
  evocation: CastingHandGlyph,
  illusion: SplitMaskGlyph,
  necromancy: RisingHandGlyph,
  transmutation: TransformGlyph,
} as const
