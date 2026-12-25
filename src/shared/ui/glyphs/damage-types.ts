import { AcidGlyph } from './drawings/acid'
import { ArrowPointGlyph } from './drawings/arrow-point'
import { ClawMarksGlyph } from './drawings/claw-marks'
import { FlameGlyph } from './drawings/flame'
import { HalfSkullGlyph } from './drawings/half-skull'
import { HammerGlyph } from './drawings/hammer'
import { LightningGlyph } from './drawings/lightning'
import { MagicPalmGlyph } from './drawings/magic-palm'
import { MindStormGlyph } from './drawings/mind-storm'
import { PoisonBottleGlyph } from './drawings/poison-bottle'
import { SnowflakeGlyph } from './drawings/snowflake'
import { SoundBurstGlyph } from './drawings/sound-burst'
import { SunGlyph } from './drawings/sun'

/** The thirteen types of damage. The flame is fire and nothing else in the application. */
export const damageGlyphs = {
  acid: AcidGlyph,
  bludgeoning: HammerGlyph,
  cold: SnowflakeGlyph,
  fire: FlameGlyph,
  force: MagicPalmGlyph,
  lightning: LightningGlyph,
  necrotic: HalfSkullGlyph,
  piercing: ArrowPointGlyph,
  poison: PoisonBottleGlyph,
  psychic: MindStormGlyph,
  radiant: SunGlyph,
  slashing: ClawMarksGlyph,
  thunder: SoundBurstGlyph,
} as const
