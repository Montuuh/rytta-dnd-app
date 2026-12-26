import type { PreparedFile } from '../domain/shows'

/** `photo`: this browser cannot open it, so trying again changes nothing. */
export type PrepareReason = 'photo' | 'quota' | 'offline' | 'unavailable'
export class PrepareError extends Error {
  reason: PrepareReason
  constructor(reason: PrepareReason) {
    super(reason)
    this.name = 'PrepareError'
    this.reason = reason
  }
}

export type Preparing = {
  state: 'working' | 'ready' | 'failed'
  /** From 0 to 1; null while there is nothing to count. */
  progress: number | null
  reason: PrepareReason | null
}
const working: Preparing = { state: 'working', progress: null, reason: null }

/**
 * RYT-266: the file is made ready while the DM still chooses who sees it. Whoever sends waits for
 * `ready()`, so pressing early is not an error.
 */
export function createPreparing(
  run: (onProgress: (share: number) => void, signal: AbortSignal) => Promise<PreparedFile>,
) {
  let view = working
  let attempt: { file: Promise<PreparedFile>; control: AbortController } | null = null
  const listeners = new Set<() => void>()
  const say = (next: Preparing) => {
    view = next
    for (const listener of listeners) listener()
  }

  function start() {
    if (attempt) return attempt.file
    const control = new AbortController()
    const current = () => attempt?.control === control
    if (view !== working) say(working)
    const file = run((progress) => {
      if (current()) say({ ...working, progress })
    }, control.signal)
    attempt = { file, control }
    file.then(
      () => {
        if (current()) say({ state: 'ready', progress: null, reason: null })
      },
      (error: unknown) => {
        const reason = error instanceof PrepareError ? error.reason : 'unavailable'
        if (current()) say({ state: 'failed', progress: null, reason })
      },
    )
    return file
  }

  return {
    start: () => void start(),
    /** The file, now or when it comes; rejects if this try fails. */
    ready: () => start(),
    retry() {
      if (view.state !== 'failed') return
      attempt = null
      start()
    },
    /** Nobody waits for it any more: what is on its way stops. One already ready stays. */
    drop() {
      if (view.state === 'ready' || !attempt) return
      const { control } = attempt
      attempt = null
      control.abort()
    },
    snapshot: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
