import { ArmSlingGlyph } from './drawings/arm-sling'
import { BlindfoldGlyph } from './drawings/blindfold'
import { CrossedEarGlyph } from './drawings/crossed-ear'
import { FallingGlyph } from './drawings/falling'
import { GrabbingHandGlyph } from './drawings/grabbing-hand'
import { HeartsGlyph } from './drawings/hearts'
import { JoltGlyph } from './drawings/jolt'
import { ManaclesGlyph } from './drawings/manacles'
import { PoisonBottleGlyph } from './drawings/poison-bottle'
import { SeeingStarsGlyph } from './drawings/seeing-stars'
import { SleepGlyph } from './drawings/sleep'
import { StoneBustGlyph } from './drawings/stone-bust'
import { TerrorGlyph } from './drawings/terror'
import { TiredEyeGlyph } from './drawings/tired-eye'
import { UnseenFaceGlyph } from './drawings/unseen-face'

/** The fifteen conditions, the same in the sheet, the fight, the Glossary and the DM's cheat sheet. */
export const conditionGlyphs = {
  blinded: BlindfoldGlyph,
  charmed: HeartsGlyph,
  deafened: CrossedEarGlyph,
  exhaustion: TiredEyeGlyph,
  frightened: TerrorGlyph,
  grappled: GrabbingHandGlyph,
  incapacitated: ArmSlingGlyph,
  invisible: UnseenFaceGlyph,
  paralyzed: JoltGlyph,
  petrified: StoneBustGlyph,
  poisoned: PoisonBottleGlyph,
  prone: FallingGlyph,
  restrained: ManaclesGlyph,
  stunned: SeeingStarsGlyph,
  unconscious: SleepGlyph,
} as const
