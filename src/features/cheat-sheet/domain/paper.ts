import { joinNotes } from './join-notes'

export type SavedNote = { note: string; revision: number }
/**
 * Words the server does not have yet, as the device keeps them: what they were written over, and
 * what was sent without knowing whether it arrived.
 */
export type PaperCopy = SavedNote & { text: string; sent: string[] }
/** `waiting`: there is no connection. `failed`: there is, and the save was refused. */
export type PaperTrouble = 'waiting' | 'failed'
export type PaperState = {
  /** Null until the paper has been read once. */
  text: string | null
  trouble: PaperTrouble | null
  /** The device keeps what is not saved, so the tab can be closed. */
  kept: boolean
}
export type PaperDeps = {
  /** Answers 'stale' when the paper has other words since it was read. */
  save: (note: string, seenRevision: number) => Promise<{ revision: number } | 'stale'>
  read: () => Promise<SavedNote>
  /** Whether trying again by itself makes sense: nobody answered. */
  unanswered: (error: unknown) => boolean
  copy: {
    /** What another tab left on the device, once: from then on it is this one's to write over. */
    take: () => PaperCopy | null
    write: (copy: PaperCopy) => boolean
    clear: () => void
  }
  onSaved: (saved: SavedNote) => void
}

export const paperLimit = 4000
/** As the database counts them. */
export const lengthOf = (text: string) => [...text].length

const restMs = 800
const againMs = 15_000
/** Another device writing all the time would keep both going round. */
const rounds = 5
const remembered = 6

/**
 * The DM's paper while the app is open, whichever screen is on. Every key is on the device before
 * anything else, and leaves it when the server has it. It outlives the leaf that draws it: closing
 * the sheet with a save on its way changes nothing.
 */
export function createPaper(deps: PaperDeps) {
  const copy = deps.copy.take()
  let base: SavedNote | null = copy && { note: copy.note, revision: copy.revision }
  let text: string | null = copy?.text ?? null
  /** What was sent and nobody answered: found on the server, it is mine and no conflict. */
  let sent: string[] = copy?.sent ?? []
  /** What this tab last put on the device: another that wrote over it began from there. */
  let written = text
  let trouble: PaperTrouble | null = null
  let kept = true
  /** Read while the DM was writing: it takes its place when they stop. */
  let held: SavedNote | null = null
  let writing = false
  let saving = false
  /** The campaign was left: what to do once there is nothing more to be done for this paper. */
  let onSettled: (() => void) | null = null
  let dropped = false
  /** Asked again after each wait: signing out may have come between. */
  const gone = () => dropped
  let timer: ReturnType<typeof setTimeout> | undefined
  let state: PaperState = { text, trouble, kept }
  const listeners = new Set<() => void>()

  const publish = () => {
    if (state.text === text && state.trouble === trouble && state.kept === kept) return
    state = { text, trouble, kept }
    for (const listener of listeners) listener()
  }
  const unsaved = () => text !== null && base !== null && text !== base.note
  const fits = () => lengthOf(text ?? '') <= paperLimit
  const recall = (...texts: string[]) => {
    sent = [...new Set([...sent, ...texts])].slice(-remembered)
  }

  /**
   * Another tab of the same person, closed perhaps, has words on the device. The device holds one
   * text, so they are joined here before anything is written over them.
   */
  const absorb = () => {
    const other = deps.copy.take()
    if (!other) return false
    if (text === null || !base) {
      text = other.text
      base = { note: other.note, revision: other.revision }
    } else {
      // Both come from the older of the two papers, unless the other tab began from what this one
      // had left on the device.
      const from = written ?? (other.revision < base.revision ? other.note : base.note)
      text = joinNotes(from, text, other.text)
      if (other.revision > base.revision) base = { note: other.note, revision: other.revision }
    }
    recall(...other.sent)
    return true
  }
  const keep = () => {
    if (unsaved()) absorb()
    if (text !== null && base && unsaved()) {
      kept = deps.copy.write({ ...base, text, sent })
      written = text
    } else {
      deps.copy.clear()
      written = null
      kept = true
      trouble = null
    }
  }
  const later = (ms: number) => {
    clearTimeout(timer)
    if (!dropped) timer = setTimeout(() => void push(), ms)
  }
  /** Left, it goes on until its words are saved or, refused, are safe on the device. */
  const settled = () =>
    onSettled !== null && (!unsaved() || (kept && (trouble === 'failed' || !fits())))

  /** What the server has now, met with what is written here. */
  const meet = (fresh: SavedNote) => {
    if (text !== null && base && !sent.includes(fresh.note))
      // An older revision is a sheet made anew (the retention took the row): nobody erased a word.
      text = joinNotes(fresh.revision < base.revision ? '' : base.note, text, fresh.note)
    base = fresh
    sent = []
  }

  async function push(): Promise<void> {
    clearTimeout(timer)
    if (saving || gone()) return
    saving = true
    let wait = restMs
    try {
      for (let round = 1; text !== null && base && unsaved(); round += 1) {
        keep()
        if (!unsaved() || !fits()) return
        const sending = text
        recall(sending)
        keep()
        const answer = await deps.save(sending, base.revision)
        if (gone()) return
        if (answer !== 'stale') {
          base = { note: sending, revision: answer.revision }
          sent = []
          trouble = null
          keep()
          deps.onSaved(base)
          break
        }
        if (round === rounds) throw new Error('stale')
        const fresh = await deps.read()
        if (gone()) return
        meet(fresh)
        keep()
        if (!unsaved()) deps.onSaved(fresh)
      }
    } catch (error) {
      if (gone()) return
      const unanswered = deps.unanswered(error)
      trouble = unanswered ? 'waiting' : 'failed'
      wait = againMs
    } finally {
      saving = false
      if (!gone()) {
        publish()
        if (settled()) onSettled?.()
        // Left with newer words than the ones that went, nobody is going to write more.
        else if (unsaved() && fits()) later(onSettled && !trouble ? 0 : wait)
      }
    }
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    unsaved,
    /** What the server answered to a reading. */
    seen(fresh: SavedNote) {
      if (dropped) return
      if (!base) {
        base = fresh
        text = fresh.note
        // With words waiting the next save finds out: until then what is written stays.
      } else if (unsaved() || saving || fresh.revision < base.revision) return
      else if (writing && fresh.note !== text) held = fresh
      else {
        base = fresh
        text = fresh.note
      }
      publish()
    },
    write(next: string) {
      if (text === null || dropped) return
      // PostgreSQL does not store a zero character; pasted text may carry one.
      text = next.replaceAll('\0', '')
      keep()
      publish()
      if (unsaved()) later(restMs)
      else if (!saving) clearTimeout(timer)
    },
    /** The DM has the paper in hand: nothing read meanwhile takes its place. */
    hold() {
      writing = true
    },
    /** They let go of it. What is not saved goes with its timer, or now with `push`. */
    release() {
      writing = false
      const waiting = held
      held = null
      if (waiting) this.seen(waiting)
    },
    push,
    /** The signal is back, or the DM is: what a closed tab left goes too. */
    wake() {
      if (dropped) return
      if (absorb() || !unsaved()) keep()
      publish()
      if (unsaved()) void push()
    },
    /** Another campaign. What is not saved goes now, and is tried again until `done`. */
    leave(done: () => void) {
      onSettled = done
      void push()
    },
    /** The DM came back before that. */
    stay() {
      onSettled = null
    },
    /** Another account, or none: it leaves memory, and nothing more is sent nor written. */
    drop() {
      dropped = true
      clearTimeout(timer)
      text = null
      base = held = null
      written = null
      sent = []
      publish()
      listeners.clear()
    },
  }
}
export type Paper = ReturnType<typeof createPaper>
