import type { TFunction } from 'i18next'

/** Health band of the HP ring and previews: over half, over a quarter, or critical. */
export function toneOf(current: number, max: number) {
  const ratio = (current / Math.max(1, max)) * 100
  return ratio > 50 ? 'healthy' : ratio > 25 ? 'wounded' : 'critical'
}

/** Death saving throws at 0 HP: three failures end the character, three successes stabilise it. */
export type DeathState = 'dead' | 'stable' | 'dying'
export function deathState(saves: { death_successes: number; death_failures: number }): DeathState {
  return saves.death_failures >= 3 ? 'dead' : saves.death_successes >= 3 ? 'stable' : 'dying'
}

/** "Agonizando: 1 éxito, 2 fallos": each count agrees with its own word. */
export function deathWords(
  t: TFunction,
  saves: { death_successes: number; death_failures: number },
): string {
  const state = deathState(saves)
  if (state !== 'dying') return t(`sheet.deathState.${state}`)
  return t('sheet.deathState.dying', {
    successes: t('sheet.deathSuccesses', { count: saves.death_successes }),
    failures: t('sheet.deathFailures', { count: saves.death_failures }),
  })
}
