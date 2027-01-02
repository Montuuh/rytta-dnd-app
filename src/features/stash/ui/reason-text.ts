import { useTranslation } from 'react-i18next'
import type { StashReason } from '../domain/stash'

const keys = {
  gone: 'stash.error.gone',
  less: 'stash.error.less',
  gold: 'stash.error.gold',
  stale: 'stash.shareChanged',
  full: 'stash.error.full',
  character: 'stash.error.character',
  forbidden: 'stash.error.forbidden',
  nothing: 'stash.error.nothing',
  cursed: 'secret.error.cursed',
  offline: 'stash.error.offline',
  lost: 'stash.error.lost',
  unavailable: 'stash.error.move',
} as const satisfies Record<StashReason, string>

/** Why nothing was moved, and what to do, in the reader's words. */
export function useStashReasonText() {
  const { t } = useTranslation()
  return (reason: StashReason) => t(keys[reason])
}
