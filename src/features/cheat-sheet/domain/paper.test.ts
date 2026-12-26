import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPaper, type PaperCopy, type SavedNote } from './paper'

/** The database's paper, one device's storage, and what can go wrong between them. */
function table(start: SavedNote = { note: 'Odo', revision: 3 }) {
  const server = { ...start }
  const stored: { copy: PaperCopy | null } = { copy: null }
  const saves: string[] = []
  let trouble: 'none' | 'cut' | 'refused' | 'answer lost' = 'none'
  let gate: Promise<void> | null = null
  let fresh = false
  const deps = {
    save: vi.fn(async (note: string, seen: number) => {
      saves.push(note)
      if (gate) await gate
      if (trouble === 'cut') throw new Error('lost')
      if (trouble === 'refused') throw new Error('failed')
      if (server.note !== note) {
        if (server.revision !== seen) return 'stale' as const
        Object.assign(server, { note, revision: seen + 1 })
      }
      if (trouble === 'answer lost') throw new Error('lost')
      return { revision: server.revision }
    }),
    read: vi.fn(async () => {
      if (trouble === 'cut') throw new Error('lost')
      return { ...server }
    }),
    unanswered: (error: unknown) => error instanceof Error && error.message === 'lost',
    copy: {
      // One tab: what is on the device is another's only when the paper is opened.
      take: () => {
        const copy = fresh ? stored.copy : null
        fresh = false
        return copy
      },
      write: (copy: PaperCopy) => {
        stored.copy = structuredClone(copy)
        return true
      },
      clear: () => {
        stored.copy = null
      },
    },
    onSaved: vi.fn(),
  }
  return {
    server,
    stored,
    saves,
    deps,
    open: () => {
      fresh = true
      return createPaper(deps)
    },
    /** Another device saves over whatever there is. */
    elsewhere: (note: string) => Object.assign(server, { note, revision: server.revision + 1 }),
    turn: (next: typeof trouble) => {
      trouble = next
    },
    hold() {
      let release = () => {}
      gate = new Promise<void>((resolve) => (release = resolve))
      return () => {
        gate = null
        release()
      }
    },
  }
}
const rest = () => vi.advanceTimersByTimeAsync(800)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('RYT-268 the paper', () => {
  it('is on the device at every key, and on the server once the hand rests', async () => {
    const world = table()
    const paper = world.open()
    paper.write('nothing to write on yet')
    expect(paper.get().text).toBeNull()
    paper.seen({ ...world.server })
    paper.write('Odo m')
    expect(world.stored.copy).toMatchObject({ note: 'Odo', revision: 3, text: 'Odo m' })
    await vi.advanceTimersByTimeAsync(500)
    paper.write('Odo miente')
    await vi.advanceTimersByTimeAsync(500)
    expect(world.saves).toEqual([])
    await vi.advanceTimersByTimeAsync(300)
    expect(world.saves).toEqual(['Odo miente'])
    expect(world.server).toEqual({ note: 'Odo miente', revision: 4 })
    expect(world.stored.copy).toBeNull()
    expect(paper.get()).toEqual({ text: 'Odo miente', trouble: null, kept: true })
    expect(world.deps.onSaved).toHaveBeenCalledWith({ note: 'Odo miente', revision: 4 })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(world.saves).toHaveLength(1)
  })

  it('saves at once when the hand leaves it, and what is written meanwhile after', async () => {
    const world = table()
    const paper = world.open()
    paper.seen({ ...world.server })
    paper.write('uno')
    const release = world.hold()
    void paper.push()
    expect(world.saves).toEqual(['uno'])
    paper.write('uno dos')
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(world.server.note).toBe('uno')
    expect(world.stored.copy).toMatchObject({ note: 'uno', text: 'uno dos' })
    await rest()
    expect(world.server).toEqual({ note: 'uno dos', revision: 5 })
    expect(world.stored.copy).toBeNull()
  })

  it('joins what another device wrote, without asking', async () => {
    const world = table()
    const paper = world.open()
    paper.seen({ ...world.server })
    paper.write('Odo\nla barca')
    world.elsewhere('Odo\nel faro')
    await rest()
    expect(world.server.note).toBe('Odo\nel faro\nla barca')
    expect(paper.get()).toMatchObject({ text: 'Odo\nel faro\nla barca', trouble: null })
    expect(world.stored.copy).toBeNull()
  })

  it('loses nothing when the server had taken the empty-handed row away', async () => {
    const world = table({ note: 'Odo\nel faro', revision: 5 })
    const paper = world.open()
    paper.seen({ ...world.server })
    paper.write('Odo\nel faro\nla barca')
    Object.assign(world.server, { note: '', revision: 0 })
    await rest()
    expect(world.server).toEqual({ note: 'Odo\nel faro\nla barca', revision: 1 })
    expect(paper.get().text).toBe('Odo\nel faro\nla barca')
  })

  it('knows its own words when only the answer was lost', async () => {
    const world = table()
    const paper = world.open()
    paper.seen({ ...world.server })
    world.turn('answer lost')
    paper.write('Odo mie')
    await rest()
    expect(paper.get().trouble).toBe('waiting')
    world.turn('none')
    paper.write('Odo miente')
    await rest()
    // Not "Odo mie" and "Odo miente", one under the other.
    expect(world.server.note).toBe('Odo miente')
    expect(paper.get()).toMatchObject({ text: 'Odo miente', trouble: null })
  })

  it('waits without connection, tries by itself, and starts again from the device', async () => {
    const world = table()
    const paper = world.open()
    paper.seen({ ...world.server })
    world.turn('cut')
    paper.write('Odo\nla barca')
    await rest()
    expect(paper.get().trouble).toBe('waiting')
    expect(world.stored.copy?.text).toBe('Odo\nla barca')
    paper.drop()
    // The tab was closed; meanwhile another device wrote.
    world.elsewhere('Odo\nel faro')
    world.turn('none')
    const next = world.open()
    expect(next.get().text).toBe('Odo\nla barca')
    expect(next.unsaved()).toBe(true)
    await next.push()
    expect(world.server.note).toBe('Odo\nel faro\nla barca')
    expect(world.stored.copy).toBeNull()

    world.turn('cut')
    next.write('otra')
    await rest()
    world.turn('none')
    await vi.advanceTimersByTimeAsync(15_000)
    expect(world.server.note).toBe('otra')
    expect(next.get().trouble).toBeNull()
  })

  it('says a refusal apart from a lost connection', async () => {
    const world = table()
    const paper = world.open()
    paper.seen({ ...world.server })
    world.turn('refused')
    paper.write('uno')
    await rest()
    expect(paper.get().trouble).toBe('failed')
    world.turn('none')
    await paper.push()
    expect(paper.get().trouble).toBeNull()
    expect(world.server.note).toBe('uno')
  })

  it('takes what was written elsewhere, but not from under the hand', () => {
    const world = table()
    const paper = world.open()
    paper.seen({ ...world.server })
    paper.seen({ note: 'Odo y Bruna', revision: 4 })
    expect(paper.get().text).toBe('Odo y Bruna')
    // A slow answer never takes back a newer one.
    paper.seen({ note: 'Odo', revision: 3 })
    expect(paper.get().text).toBe('Odo y Bruna')
    paper.hold()
    paper.seen({ note: 'Odo y Sael', revision: 5 })
    expect(paper.get().text).toBe('Odo y Bruna')
    paper.release()
    expect(paper.get().text).toBe('Odo y Sael')
    paper.write('Odo y nadie')
    paper.seen({ note: 'Tomas', revision: 6 })
    expect(paper.get().text).toBe('Odo y nadie')
  })

  it('keeps what does not fit on the device until it does', async () => {
    const world = table()
    const paper = world.open()
    paper.seen({ ...world.server })
    paper.write('é'.repeat(4001))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(world.saves).toEqual([])
    expect(world.stored.copy?.text).toHaveLength(4001)
    // The database counts characters, not halves of them.
    paper.write('🜂'.repeat(4000))
    await rest()
    expect(world.saves).toHaveLength(1)
  })

  it('sends what is left when the campaign changes, and nothing after signing out', async () => {
    const world = table()
    const paper = world.open()
    paper.seen({ ...world.server })
    paper.write('uno')
    const settled = vi.fn()
    paper.leave(settled)
    await vi.advanceTimersByTimeAsync(0)
    expect(world.server.note).toBe('uno')
    expect(world.stored.copy).toBeNull()
    expect(settled).toHaveBeenCalledOnce()

    const next = world.open()
    next.seen({ ...world.server })
    next.write('dos')
    const release = world.hold()
    await rest()
    // Signing out empties the device first, and then the paper is told.
    world.stored.copy = null
    next.drop()
    release()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(next.get().text).toBeNull()
    expect(world.stored.copy).toBeNull()
    expect(world.saves).toEqual(['uno', 'dos'])
  })
})
