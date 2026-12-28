import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ThreadWrites } from '../threads-api'
import {
  draftsOfOps,
  invertOps,
  type BatchAnswer,
  type BatchOp,
  type Draft,
} from '../domain/faction-convert'
import {
  kindDraft,
  threadDraft,
  type ArrangePayload,
  type KindDraft,
  type MoveItem,
  type Point,
  type PlotDraft,
  type StickyDraft,
  type ThreadDraft,
} from '../domain/threads'

type Drafts = {
  kind: KindDraft
  thread: ThreadDraft
  sticky: StickyDraft
  plot: PlotDraft
}
export type ElementKind = keyof Drafts

/** One step the table can take back: it knows how to undo and redo itself. */
type Step = { label: string; undo: () => Promise<void>; redo: () => Promise<void> }

/**
 * The map's edits with undo and redo (round two M10, round five H3). Each step writes through the
 * same RPCs with the revision it produced, so undoing something another member has since changed
 * is refused and that element reloads.
 */
export function useMapActions(writes: ThreadWrites) {
  const [done, setDone] = useState<Step[]>([])
  const [undone, setUndone] = useState<Step[]>([])
  const busy = useRef(false)
  // Undo from a notice runs after later renders: it reads the stacks as they are now.
  const stacks = useRef({ done, undone })
  useEffect(() => {
    stacks.current = { done, undone }
  }, [done, undone])

  const set = useCallback(
    async <K extends ElementKind>(
      kind: K,
      id: string,
      expected: number | null,
      target: Drafts[K] | null,
    ): Promise<number | null> => {
      if (target === null) {
        if (expected === null) return null
        const remove = {
          kind: () => writes.removeKind.mutateAsync({ id, revision: expected, moveTo: null }),
          thread: () => writes.removeThread.mutateAsync({ id, revision: expected }),
          sticky: () => writes.removeSticky.mutateAsync({ id, revision: expected }),
          plot: () => writes.removePlot.mutateAsync({ id, revision: expected }),
        }[kind]
        await remove()
        return null
      }
      const input = { id, revision: expected }
      const saved = await {
        kind: () => writes.kind.mutateAsync({ ...input, draft: target as KindDraft }),
        thread: () => writes.thread.mutateAsync({ ...input, draft: target as ThreadDraft }),
        sticky: () => writes.sticky.mutateAsync({ ...input, draft: target as StickyDraft }),
        plot: () => writes.plot.mutateAsync({ ...input, draft: target as PlotDraft }),
      }[kind]()
      return saved.revision
    },
    [writes],
  )

  const push = useCallback((step: Step) => {
    // Written at once: an Undo pressed before the next render takes back this step, not the one before.
    const done = [...stacks.current.done.slice(-49), step]
    stacks.current = { done, undone: [] }
    setDone(done)
    setUndone([])
  }, [])

  /**
   * Writes an element: `before` null creates it, `after` null deletes it. Returns the new revision.
   */
  const change = useCallback(
    async <K extends ElementKind>(
      label: string,
      kind: K,
      id: string,
      revision: number | null,
      before: Drafts[K] | null,
      after: Drafts[K] | null,
    ) => {
      let rev = await set(kind, id, revision, after)
      push({
        label,
        undo: async () => {
          rev = await set(kind, id, rev, before)
        },
        redo: async () => {
          rev = await set(kind, id, rev, after)
        },
      })
      return rev
    },
    [push, set],
  )

  /** Moves people; `before` holds where each was (null: in the row). */
  const move = useCallback(
    async (label: string, items: (MoveItem & { before: Point | null })[]) => {
      const map = writes.current()
      const revisions = new Map(
        items.map((item) => [
          item.person_id,
          map?.positions.find((p) => p.person_id === item.person_id)?.revision ?? null,
        ]),
      )
      const send = async (to: (item: (typeof items)[number]) => Point | null) => {
        const moved = await writes.move.mutateAsync(
          items.map((item) => {
            const at = to(item)
            return {
              person_id: item.person_id,
              x: at?.x ?? null,
              y: at?.y ?? null,
              revision: revisions.get(item.person_id) ?? null,
            }
          }),
        )
        for (const entry of moved)
          revisions.set(entry.person_id, 'removed' in entry ? null : entry.revision)
      }
      const after = (item: (typeof items)[number]) =>
        item.x === null || item.y === null ? null : { x: item.x, y: item.y }
      await send(after)
      push({
        label,
        undo: () => send((item) => item.before),
        redo: () => send(after),
      })
    },
    [push, writes],
  )

  /**
   * One arrangement of many elements (Rearrange, a faction dragged with its people): one step.
   * Undo reverts that arrangement by its id and redo reverts the revert, so each answers for
   * exactly what it did. The returned `undo` does the same for a notice, wherever the step is by then.
   */
  const arrange = useCallback(
    async (label: string, payload: ArrangePayload) => {
      // Where each thing was and where this leaves it, to go back by hand when the server cannot.
      type Spots = {
        people: Map<string, Point>
        plots: Map<string, Point>
        stickies: Map<string, Point>
      }
      const spotsNow = (): Spots => {
        const map = writes.current()
        const at = (list: { id: string; x: number; y: number }[] | undefined, ids: string[]) =>
          new Map(
            (list ?? []).filter((e) => ids.includes(e.id)).map((e) => [e.id, { x: e.x, y: e.y }]),
          )
        return {
          people: at(
            map?.positions.map((p) => ({ id: p.person_id, x: p.x, y: p.y })),
            (payload.people ?? []).map((p) => p.person_id),
          ),
          plots: at(
            map?.plots,
            (payload.plots ?? []).map((p) => p.id),
          ),
          stickies: at(
            map?.stickies,
            (payload.stickies ?? []).map((p) => p.id),
          ),
        }
      }
      const before = spotsNow()
      const first = await writes.arrange.mutateAsync(payload)
      // Nothing moved: there is nothing to undo.
      if (first.arrangement === null) return { undo: null }
      let id: string = first.arrangement
      const list = <T>(value: T[] | undefined) => value ?? []
      const after: Spots = {
        people: new Map(list(payload.people).map((p) => [p.person_id, { x: p.x, y: p.y }])),
        plots: new Map(list(payload.plots).map((p) => [p.id, { x: p.x, y: p.y }])),
        stickies: new Map(list(payload.stickies).map((p) => [p.id, { x: p.x, y: p.y }])),
      }
      let there = after
      let back = before
      /**
       * The server undoes an arrangement only while nothing has written over it, and the undo of a
       * later one is a write too. When all of it stands where this step left it, the way back is
       * another arrangement; when somebody has moved any of it since, it is refused.
       */
      const byHand = async (error: Error) => {
        const map = writes.current()
        const now = spotsNow()
        const same = (a: Point | undefined, b: Point | undefined) =>
          !!a && !!b && Math.abs(a.x - b.x) < 0.06 && Math.abs(a.y - b.y) < 0.06
        const kinds = ['people', 'plots', 'stickies'] as const
        const whole = kinds.every((kind) =>
          [...there[kind]].every(
            ([key, at]) => same(now[kind].get(key), at) && back[kind].has(key),
          ),
        )
        if (!map || !whole) throw error
        const revisions = new Map<string, number>([
          ...map.positions.map((p) => [p.person_id, p.revision] as const),
          ...map.plots.map((p) => [p.id, p.revision] as const),
          ...map.stickies.map((p) => [p.id, p.revision] as const),
        ])
        const items = (kind: (typeof kinds)[number]) =>
          [...back[kind]].map(([key, at]) => ({ key, ...at, revision: revisions.get(key) ?? 0 }))
        const done = await writes.arrange.mutateAsync({
          people: items('people').map(({ key, ...to }) => ({ person_id: key, ...to })),
          plots: items('plots').map(({ key, ...to }) => ({ id: key, ...to })),
          stickies: items('stickies').map(({ key, ...to }) => ({ id: key, ...to })),
        })
        return done.arrangement
      }
      const flip = async () => {
        const unavailable = new Error('unavailable')
        const done = await writes.undoArrange
          .mutateAsync(id)
          .then((answer) => answer.arrangement)
          .catch((error: Error) => {
            if (error.message !== 'stale') throw error
            return null
          })
        const next = done ?? (await byHand(unavailable))
        // The revert moved nothing (it was already done): the step is spent.
        if (next === null) throw unavailable
        id = next
        ;[there, back] = [back, there]
      }
      const step: Step = { label, undo: flip, redo: flip }
      push(step)
      return {
        undo: async () => {
          if (busy.current) return
          if (!stacks.current.done.includes(step)) return
          busy.current = true
          const done = stacks.current.done.filter((x) => x !== step)
          try {
            await flip()
            const undone = [...stacks.current.undone, step]
            stacks.current = { done, undone }
            setDone(done)
            setUndone(undone)
          } catch (error) {
            // Refused: the step can no longer apply, as with the toolbar's Undo.
            stacks.current = { ...stacks.current, done }
            setDone(done)
            throw error
          } finally {
            busy.current = false
          }
        },
      }
    },
    [push, writes],
  )

  /** Deletes a kind; its threads move to `moveTo` and come back on undo. */
  const removeKind = useCallback(
    async (label: string, id: string, moveTo: string | null) => {
      const map = writes.current()
      const kind = map?.kinds.find((k) => k.id === id)
      if (!kind) return
      const moved = (map?.threads ?? []).filter((t) => t.kind_id === id).map((t) => t.id)
      await writes.removeKind.mutateAsync({ id, revision: kind.revision, moveTo })
      const draft = kindDraft(kind)
      let rev: number | null = null
      push({
        label,
        undo: async () => {
          rev = (await writes.kind.mutateAsync({ id, revision: null, draft })).revision
          for (const threadId of moved) {
            const thread = writes.current()?.threads.find((t) => t.id === threadId)
            if (thread)
              await writes.thread.mutateAsync({
                id: threadId,
                revision: thread.revision,
                draft: { ...threadDraft(thread), kind_id: id },
              })
          }
        },
        redo: async () => {
          if (rev !== null) await writes.removeKind.mutateAsync({ id, revision: rev, moveTo })
        },
      })
    },
    [push, writes],
  )

  /**
   * RYT-240: a batch of writes as one step (a conversion); undo writes its inverse batch, redo the
   * inverse of that one. `prior` holds what each element it changes held before.
   */
  const batch = useCallback(
    async (
      label: string,
      apply: (ops: BatchOp[]) => Promise<BatchAnswer[]>,
      ops: BatchOp[],
      prior: Map<string, Draft>,
    ) => {
      let forward = ops
      let answers = await apply(forward)
      let back: BatchOp[] = []
      let backAnswers: BatchAnswer[] = []
      const step: Step = {
        label,
        undo: async () => {
          back = invertOps(forward, answers, prior)
          backAnswers = await apply(back)
        },
        redo: async () => {
          forward = invertOps(back, backAnswers, draftsOfOps(forward))
          answers = await apply(forward)
        },
      }
      push(step)
      /** Undoes this step from where it was taken (the assistant), wherever it is in the stack. */
      const undo = async () => {
        if (!stacks.current.done.includes(step)) return
        await step.undo()
        const done = stacks.current.done.filter((s) => s !== step)
        stacks.current = { ...stacks.current, done }
        setDone(done)
      }
      return { answers, undo }
    },
    [push],
  )

  const run = useCallback(async (from: 'undo' | 'redo') => {
    if (busy.current) return null
    const list = from === 'undo' ? stacks.current.done : stacks.current.undone
    const step = list.at(-1)
    if (!step) return null
    busy.current = true
    try {
      await step[from]()
      if (from === 'undo') {
        setDone((l) => l.slice(0, -1))
        setUndone((l) => [...l, step])
      } else {
        setUndone((l) => l.slice(0, -1))
        setDone((l) => [...l, step])
      }
      stacks.current =
        from === 'undo'
          ? { done: list.slice(0, -1), undone: [...stacks.current.undone, step] }
          : { done: [...stacks.current.done, step], undone: list.slice(0, -1) }
      return step.label
    } catch (error) {
      // A step that can no longer apply is dropped: its element changed since.
      const left = list.slice(0, -1)
      stacks.current =
        from === 'undo' ? { ...stacks.current, done: left } : { ...stacks.current, undone: left }
      if (from === 'undo') setDone(left)
      else setUndone(left)
      throw error
    } finally {
      busy.current = false
    }
  }, [])

  return useMemo(
    () => ({
      change,
      move,
      arrange,
      removeKind,
      batch,
      undo: () => run('undo'),
      redo: () => run('redo'),
      undoLabel: done.at(-1)?.label ?? null,
      redoLabel: undone.at(-1)?.label ?? null,
    }),
    [arrange, batch, change, done, move, removeKind, run, undone],
  )
}
export type MapActions = ReturnType<typeof useMapActions>
