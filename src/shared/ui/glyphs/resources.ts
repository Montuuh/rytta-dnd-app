import { ArmorGlyph } from './drawings/armor'
import { BootsGlyph } from './drawings/boots'
import { CoinsGlyph } from './drawings/coins'
import { DashGlyph } from './drawings/dash'
import { DropsGlyph } from './drawings/drops'
import { HeartGlyph } from './drawings/heart'
import { MeatGlyph } from './drawings/meat'
import { TiredEyeGlyph } from './drawings/tired-eye'

/** The figures a table asks for by name. */
export const resourceGlyphs = {
  gold: CoinsGlyph,
  water: DropsGlyph,
  rations: MeatGlyph,
  hitPoints: HeartGlyph,
  armorClass: ArmorGlyph,
  initiative: DashGlyph,
  speed: BootsGlyph,
  exhaustion: TiredEyeGlyph,
} as const
