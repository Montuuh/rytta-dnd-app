import type { NoticeSwitch, PushDevice } from '@/shared/api/push-functions'

/** Everything the offer of a notice depends on, on this device and at this moment. */
export type PushFacts = {
  /** What get_push_config says; null while unknown. */
  open: boolean | null
  /** Notification, PushManager and a service worker, in a production build. */
  api: boolean
  /** iPhone or iPad: in the browser, or opened from the home screen. */
  apple: 'browser' | 'installed' | null
  permission: NotificationPermission
  device: PushDevice | null
  online: boolean
  now: number
  busy: boolean
  failed: 'subscribe' | 'save' | 'unanswered' | null
}

export type PushState =
  | { at: 'hidden' }
  | { at: 'install' }
  | { at: 'unsupported'; old: boolean }
  | { at: 'refused' }
  | { at: 'offline' }
  | { at: 'working' }
  | { at: 'error'; why: 'subscribe' | 'save' | 'unanswered' }
  | { at: 'ask' }
  | { at: 'off' }
  | { at: 'on'; mutedUntil: string | null }

/** What a screen shows for one kind of notice. The first line that applies wins. */
export function pushState(facts: PushFacts, kind: NoticeSwitch): PushState {
  const { device } = facts
  if (facts.open !== true) return { at: 'hidden' }
  if (facts.apple === 'browser') return { at: 'install' }
  if (!facts.api) return { at: 'unsupported', old: facts.apple === 'installed' }
  if (facts.permission === 'denied') return { at: 'refused' }
  if (facts.busy) return { at: 'working' }
  if (!facts.online) return { at: 'offline' }
  if (facts.failed) return { at: 'error', why: facts.failed }
  if (!device && facts.permission === 'default') return { at: 'ask' }
  if (!device?.switches[kind]) return { at: 'off' }
  const muted = device.muted_until
  return { at: 'on', mutedUntil: muted && Date.parse(muted) > facts.now ? muted : null }
}
