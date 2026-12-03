import { Compass, Feather, RefreshCcw, Scale, type LucideIcon } from 'lucide-react'
import type { FindingClass } from '../domain/findings'

export const classIcons: Record<FindingClass, LucideIcon> = {
  money: RefreshCcw,
  contradiction: Scale,
  drift: Compass,
  housekeeping: Feather,
}
