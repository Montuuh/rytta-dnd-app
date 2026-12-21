import { describe, expect, it } from 'vitest'
import {
  askLoses,
  canSend,
  mustAsk,
  startSummary,
  summaryFlow,
  summaryLine,
  type SummaryAsk,
  type SummaryEvent,
} from './summary-flow'

const opened = (over: Partial<Parameters<typeof startSummary>[0]> = {}) =>
  startSummary({ held: false, clash: false, titled: true, online: true, ...over })
const run = (flow: ReturnType<typeof opened>, ...events: SummaryEvent[]) =>
  events.reduce(summaryFlow, flow)

describe('opening the summary editor', () => {
  it('goes on in the text, or starts in a title still to write', () => {
    expect(opened()).toMatchObject({ phase: 'writing', focus: { on: 'text' } })
    expect(opened({ titled: false })).toMatchObject({ phase: 'writing', focus: { on: 'title' } })
  })
  it('shows only their text while someone else writes, whatever waits on the device', () => {
    expect(opened({ held: true, clash: true })).toMatchObject({
      phase: 'reading',
      focus: { on: 'pen' },
    })
  })
  it('shows both texts when someone saved after the copy on this device', () => {
    expect(opened({ clash: true })).toMatchObject({ phase: 'choosing', focus: { on: 'choice' } })
  })
})

describe('someone holds the pen', () => {
  it('turns the untouched box into their text, and leaves a started one alone', () => {
    expect(run(opened(), { type: 'penHeld', typed: false })).toMatchObject({
      phase: 'reading',
      focus: { on: 'pen', n: 2 },
    })
    const typed = opened()
    expect(run(typed, { type: 'penHeld', typed: true })).toBe(typed)
  })
  it('opens the box once it is the writer’s turn, or both texts when a copy waited', () => {
    const held = opened({ held: true })
    expect(run(held, { type: 'turn', titled: true, clash: false })).toMatchObject({
      phase: 'writing',
      focus: { on: 'text' },
    })
    expect(run(held, { type: 'turn', titled: true, clash: true }).phase).toBe('choosing')
  })
  it('shows both texts when a save finds it taken, and takes no focus when it is let go', () => {
    const taken = run(opened(), { type: 'save' }, { type: 'refused', code: 'pen' })
    expect(taken).toMatchObject({ phase: 'choosing', busy: false, focus: { on: 'choice' } })
    expect(run(taken, { type: 'freed' }).focus).toMatchObject({ on: 'choice', soft: true })
  })
})

describe('saving', () => {
  it('keeps the box, busy and without moving the keyboard, and sends once', () => {
    const before = opened()
    const saving = run(before, { type: 'save' })
    expect(saving).toMatchObject({ phase: 'writing', busy: true })
    expect(saving.focus).toBe(before.focus)
    expect(canSend(saving)).toBe(false)
    expect(run(saving, { type: 'save' })).toBe(saving)
  })
  it('saved: the episode’s heading is next, and nothing after that changes it', () => {
    const done = run(opened(), { type: 'save' }, { type: 'saved' })
    expect(done).toMatchObject({ phase: 'writing', done: true, focus: { on: 'heading' } })
    expect(run(done, { type: 'connection', online: false })).toBe(done)
    expect(canSend(done)).toBe(false)
  })
  it('failed: the box says why and the keyboard stays on Guardar', () => {
    const before = opened()
    const failed = run(before, { type: 'save' }, { type: 'refused', code: 'unavailable' })
    expect(failed).toMatchObject({ phase: 'writing', busy: false, problem: 'unavailable' })
    expect(failed.focus).toBe(before.focus)
    expect(summaryLine(failed)).toBe('unavailable')
    expect(summaryLine(run(failed, { type: 'save' }))).toBeNull()
  })
  it('stale: both texts, and choosing theirs or saving over it ends the same way', () => {
    const stale = run(opened(), { type: 'save' }, { type: 'refused', code: 'stale' })
    expect(stale).toMatchObject({ phase: 'choosing', busy: false, focus: { on: 'choice' } })
    expect(run(stale, { type: 'keepTheirs' })).toMatchObject({
      phase: 'choosing',
      done: true,
      focus: { on: 'heading' },
    })
    const again = run(stale, { type: 'save' })
    expect(again).toMatchObject({ phase: 'choosing', busy: true })
    expect(run(again, { type: 'keepTheirs' })).toBe(again)
    const twice = run(again, { type: 'refused', code: 'stale' })
    expect(twice.focus!.n).toBeGreaterThan(stale.focus!.n)
  })
})

describe('closing the session', () => {
  it('a journal that was not saved leaves the box as it was, with nothing more to say', () => {
    const before = opened()
    const stopped = run(before, { type: 'save' }, { type: 'stopped' })
    expect(stopped).toMatchObject({ phase: 'writing', busy: false, problem: null })
    expect(stopped.focus).toBe(before.focus)
  })
  it('goes back from both texts to the box, except while one is being saved', () => {
    const stale = run(opened(), { type: 'save' }, { type: 'refused', code: 'stale' })
    expect(run(stale, { type: 'rewrite' })).toMatchObject({
      phase: 'writing',
      focus: { on: 'text' },
    })
    const saving = run(stale, { type: 'save' })
    expect(run(saving, { type: 'rewrite' })).toBe(saving)
  })
})

describe('leaving something typed behind', () => {
  const both = run(opened(), { type: 'save' }, { type: 'refused', code: 'stale' })
  const ask = (about: SummaryAsk, unsaved: boolean): SummaryEvent => ({
    type: 'ask',
    ask: about,
    unsaved,
  })
  const cancel: SummaryAsk = { about: 'cancel' }
  const link: SummaryAsk = { about: 'route', route: '/campaign/x/party' }
  const skip: SummaryAsk = { about: 'skip' }
  const theirs: SummaryAsk = { about: 'theirs' }

  it('Cancelar, a link and closing without the episode ask only when there is something', () => {
    for (const one of [cancel, link, skip]) {
      expect(run(opened(), ask(one, true)).asking).toEqual(one)
      expect(run(both, ask(one, true)).asking).toEqual(one)
      const clean = opened()
      expect(run(clean, ask(one, false))).toBe(clean)
    }
  })
  it('keeping their text always asks, and only beside both texts', () => {
    expect(run(both, ask(theirs, false)).asking).toEqual(theirs)
    expect(mustAsk(opened(), theirs, true)).toBe(false)
  })
  it('asks nothing while a save is on its way, once saved, or with only their text on screen', () => {
    const saving = run(opened(), { type: 'save' })
    for (const flow of [saving, run(saving, { type: 'saved' }), opened({ held: true })])
      expect(mustAsk(flow, cancel, true)).toBe(false)
  })
  it('answered, the screen is as it was', () => {
    const before = run(opened(), { type: 'save' }, { type: 'refused', code: 'stale' })
    const after = run(before, ask(theirs, true), { type: 'answered' })
    expect(after).toEqual(before)
  })
  it('a link leaves the text on this device; anything else loses it, as a link without one does', () => {
    expect(askLoses(link, true)).toBe(false)
    expect(askLoses(link, false)).toBe(true)
    for (const one of [cancel, skip, theirs]) expect(askLoses(one, true)).toBe(true)
  })
})

describe('the line that says why it is not saved', () => {
  const failed = run(opened(), { type: 'save' }, { type: 'refused', code: 'unavailable' })
  it('is the length while the text is too long, over an earlier failure', () => {
    expect(summaryLine(opened(), true)).toBe('over')
    expect(summaryLine(failed, true)).toBe('over')
    expect(summaryLine(failed)).toBe('unavailable')
  })
  it('is the connection before anything else, and nothing once saved', () => {
    expect(summaryLine(run(opened(), { type: 'connection', online: false }), true)).toBe('offline')
    expect(summaryLine(run(opened(), { type: 'save' }, { type: 'saved' }), true)).toBeNull()
  })
})

describe('without a connection', () => {
  it('writing goes on, saving waits and is never automatic', () => {
    const off = run(opened(), { type: 'connection', online: false })
    expect(off).toMatchObject({ phase: 'writing', busy: false })
    expect(summaryLine(off)).toBe('offline')
    expect(run(off, { type: 'save' })).toBe(off)
    const back = run(off, { type: 'connection', online: true })
    expect(back).toMatchObject({ phase: 'writing', busy: false })
    expect(canSend(back)).toBe(true)
    expect(summaryLine(back)).toBeNull()
  })
  it('a save cut halfway says so, and the notice leaves with the cut', () => {
    const cut = run(
      opened(),
      { type: 'save' },
      { type: 'connection', online: false },
      { type: 'refused', code: 'unavailable' },
    )
    expect(summaryLine(cut)).toBe('offline')
    expect(summaryLine(run(cut, { type: 'connection', online: true }))).toBeNull()
  })
  it('opens without one too', () => {
    expect(summaryLine(opened({ online: false }))).toBe('offline')
  })
})
