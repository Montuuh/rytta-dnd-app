import { lazyPart } from '@/shared/lib/failed-parts'

// RYT-263: the next session. The lead sits in the frame of Grupo; the rest loads where it is used.
export { NextSessionLead } from './ui/next-session-lead'
export { PersonFace } from './ui/who-comes'
export const NextSessionPage = lazyPart(() =>
  import('./ui/next-session-page').then((module) => ({ default: module.NextSessionPage })),
)
export const DmDateBlock = lazyPart(() =>
  import('./ui/dm-date-block').then((module) => ({ default: module.DmDateBlock })),
)
export const AwayLines = lazyPart(() =>
  import('./ui/away-lines').then((module) => ({ default: module.AwayLines })),
)
export const CloseNextDate = lazyPart(() =>
  import('./ui/close-next-date').then((module) => ({ default: module.CloseNextDate })),
)
export const CloseNextLine = lazyPart(() =>
  import('./ui/close-next-date').then((module) => ({ default: module.CloseNextLine })),
)

export {
  deviceZone,
  nextSessionKey,
  nextSessionQuery,
  useAnswerNextSession,
  useFinishGame,
  useNextSession,
  useRemoveNextSession,
  useSetNextSession,
} from './api'
export {
  closeNextSchema,
  NextSessionError,
  type Answer,
  type CloseNext,
  type DateDraft,
  type LastDate,
  type NextDate,
  type NextPerson,
  type NextSession,
  type NextSessionReason,
} from './domain/next-session'
export { asPlayer, awayOf, type AwayLine } from './domain/people'
export { closeOffer, type CloseOffer } from './domain/close-offer'
export { dayIn, dayText, nextPhase, whenText, type NextPhase } from './domain/when'
