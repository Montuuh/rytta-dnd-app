import { firstLeaf, isLeaf, type LeafKey } from './leaves'

/**
 * That a DM has opened the sheet on this device, for each account: where they left it and whether
 * it stays at the side. Nothing of a campaign. With it the sheet is kept ready for a table without
 * signal, and offered where no campaign can be read (ADR 082). Signing out removes it.
 */
export type SheetMark = { v: 1; kept: boolean; leaf: LeafKey }

const prefix = 'rytta-cheat:'
const keyFor = (userId: string) => `${prefix}${userId}`

function parse(raw: string | null): SheetMark | null {
  if (!raw) return null
  const value = JSON.parse(raw) as Partial<Record<keyof SheetMark, unknown>> | null
  if (typeof value !== 'object' || value?.v !== 1) return null
  return { v: 1, kept: value.kept === true, leaf: isLeaf(value.leaf) ? value.leaf : firstLeaf }
}

export function readMark(userId: string | null): SheetMark | null {
  try {
    return userId ? parse(localStorage.getItem(keyFor(userId))) : null
  } catch {
    return null
  }
}

export function writeMark(userId: string, change: Partial<Omit<SheetMark, 'v'>>) {
  const next = { v: 1, kept: false, leaf: firstLeaf, ...readMark(userId), ...change }
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(next))
  } catch {
    // Without storage the sheet opens at its first leaf, and only where the campaign can be read.
  }
}

/** Whose device this is while the session cannot be read: signing in leaves one account's mark. */
export function markOwner(): string | null {
  try {
    for (let at = 0; at < localStorage.length; at += 1) {
      const key = localStorage.key(at)
      const userId = key?.startsWith(prefix) ? key.slice(prefix.length) : ''
      if (readMark(userId)) return userId
    }
  } catch {
    // A blocked storage marks nobody.
  }
  return null
}

/** Removes the mark of every account on this device, or of every account but `keep`. */
export function forgetMarks(keep?: string) {
  try {
    for (let at = localStorage.length - 1; at >= 0; at -= 1) {
      const key = localStorage.key(at)
      if (key?.startsWith(prefix) && (!keep || key !== keyFor(keep))) localStorage.removeItem(key)
    }
  } catch {
    // Nothing to remove when storage is unavailable.
  }
}
