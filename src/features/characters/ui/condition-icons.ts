import {
  ArrowDownToLine,
  CircleSlash,
  EarOff,
  Eclipse,
  EyeOff,
  FlaskConical,
  Ghost,
  Hand,
  Heart,
  Lock,
  Moon,
  Mountain,
  Orbit,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { Condition } from '../domain/srd'

/** RYT-112: one icon per condition, shared by the sheet's toggles and the party glance. */
export const conditionIcons: Record<Condition, LucideIcon> = {
  blinded: EyeOff,
  charmed: Heart,
  deafened: EarOff,
  frightened: Ghost,
  grappled: Hand,
  incapacitated: CircleSlash,
  invisible: Eclipse,
  paralyzed: Zap,
  petrified: Mountain,
  poisoned: FlaskConical,
  prone: ArrowDownToLine,
  restrained: Lock,
  stunned: Orbit,
  unconscious: Moon,
}
