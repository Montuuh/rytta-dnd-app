import { BicepsGlyph } from './drawings/biceps'
import { BrainGlyph } from './drawings/brain'
import { HandstandGlyph } from './drawings/handstand'
import { HeartbeatGlyph } from './drawings/heartbeat'
import { OwlGlyph } from './drawings/owl'
import { SpeakerGlyph } from './drawings/speaker'

export const abilityGlyphs = {
  str: BicepsGlyph,
  dex: HandstandGlyph,
  con: HeartbeatGlyph,
  int: BrainGlyph,
  wis: OwlGlyph,
  cha: SpeakerGlyph,
} as const
