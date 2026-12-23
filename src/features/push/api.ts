import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { NoticeSwitch, PushDevice } from '@/shared/api/push-functions'
import { pushDevice } from './data/device'
import { noticeSwitches } from './domain/device'
import { pushState, type PushState } from './domain/state'

const useDevice = () => useSyncExternalStore(pushDevice.subscribe, pushDevice.snapshot)

/** One kind of notice, for the screen that offers it. */
export function usePush(kind: NoticeSwitch): {
  state: PushState
  /** Call straight from the tap: it asks the phone before anything else. */
  turnOn(): Promise<void>
} {
  const device = useDevice()
  useEffect(() => pushDevice.watch(kind), [kind])
  const state = useMemo(() => {
    const { busy, failed, ...facts } = device
    const mine = (about: string | undefined) => about === kind || about === 'device'
    return pushState(
      { ...facts, busy: mine(busy ?? undefined), failed: mine(failed?.about) ? failed!.why : null },
      kind,
    )
  }, [device, kind])
  const turnOn = useCallback(() => pushDevice.turnOn(kind), [kind])
  return { state, turnOn }
}

/** Every notice of this device, for Ajustes. `set` turns the first one on: call it from the tap. */
export function usePushSettings(): {
  /** Of the device, whatever the kind: on when any of them is. */
  state: PushState
  device: PushDevice | null
  set(kind: NoticeSwitch, on: boolean): Promise<void>
  mute(on: boolean): Promise<void>
} {
  const device = useDevice()
  useEffect(() => pushDevice.watch('device'), [])
  const state = useMemo(
    () =>
      pushState(
        { ...device, busy: device.busy !== null, failed: device.failed?.why ?? null },
        noticeSwitches.find((kind) => device.device?.switches[kind]) ?? 'turn',
      ),
    [device],
  )
  return { state, device: device.device, set: pushDevice.set, mute: pushDevice.mute }
}

/** On signing out: unsubscribes and closes the notices. At most 2 s; never throws. */
export const forgetPushDevice = (): Promise<void> => pushDevice.forget()

/** Whoever is signed in; a device that has notices is registered again at each opening. */
export const followPushDevice = (user: string | null) => pushDevice.follow(user)
