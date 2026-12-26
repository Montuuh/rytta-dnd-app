import type { PushState } from '../domain/state'

export type LineLook = 'offer' | 'working' | 'error' | 'on' | 'refused'

/** What the line under a card draws. `asked`: it was touched in this visit. */
export function lineLook(state: PushState, asked: boolean): LineLook | null {
  switch (state.at) {
    case 'install':
    case 'ask':
    case 'off':
      return 'offer'
    case 'error':
      return 'error'
    // Said once, to whoever has just asked; afterwards the card goes back to its own business.
    case 'on':
    case 'refused':
    case 'working':
      return asked ? state.at : null
    default:
      return null
  }
}

/** A change made in Ajustes, which this line stays out of until it is settled. */
export const elsewhere = (state: PushState, steady: PushState, asked: boolean) =>
  (state.at === 'working' && (steady.at === 'on' || !asked)) ||
  (state.at === 'error' && state.why === 'save')
