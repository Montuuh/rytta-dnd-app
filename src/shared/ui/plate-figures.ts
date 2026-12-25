import { MINUS } from '@/shared/lib/signed'

/** What is stamped: whole, with the true minus, and never more than three figures. */
export function plateFigures(value: number) {
  const whole = Math.round(value)
  const figures = String(Math.min(999, Math.abs(whole)))
  return whole < 0 ? `${MINUS}${figures}` : figures
}
