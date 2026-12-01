import { useEffect, useRef, useState } from 'react'
import { callForge, ForgeError, type ForgeRequest } from '../data/repository'

export type ForgeState =
  | { phase: 'idle' }
  | { phase: 'working'; step: string | null; correcting: boolean }
  | { phase: 'done' }
  | { phase: 'error'; code: string }

/**
 * RYT-192, RYT-193: one Forge request at a time, with the tool the server is running as its step.
 * Unmounting or "Stop" ends the request; the server settles what it used.
 */
export function useForgeRequest(campaignId: string | null) {
  const [state, setState] = useState<ForgeState>({ phase: 'idle' })
  const abort = useRef<AbortController | null>(null)
  // A reply that came back unreadable is asked for again once before the error shows.
  const retried = useRef(false)
  useEffect(() => () => abort.current?.abort(), [])

  const run = async (
    input: ForgeRequest,
    options: { correcting?: boolean; onEntry?: (entry: unknown) => void } = {},
  ) => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setState({ phase: 'working', step: null, correcting: options.correcting ?? false })
    try {
      const done = await callForge({
        requestId: crypto.randomUUID(),
        campaignId,
        input,
        signal: controller.signal,
        onEntry: options.onEntry,
        onStep: (tool) =>
          setState((current) =>
            current.phase === 'working' ? { ...current, step: tool } : current,
          ),
      })
      if (controller.signal.aborted) return null
      setState({ phase: 'done' })
      return done
    } catch (error) {
      const code = error instanceof ForgeError ? error.code : 'unavailable'
      if (code === 'bad_output' && !retried.current && !controller.signal.aborted) {
        retried.current = true
        return run(input, options)
      }
      setState(code === 'stopped' ? { phase: 'idle' } : { phase: 'error', code })
      return null
    } finally {
      if (abort.current === controller) retried.current = false
    }
  }
  const stop = () => {
    abort.current?.abort()
    abort.current = null
    setState({ phase: 'idle' })
  }
  const reset = () => setState({ phase: 'idle' })
  return { state, run, stop, reset, busy: state.phase === 'working' }
}
