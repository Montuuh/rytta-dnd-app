import { z } from 'zod'
import type { QueryClient } from '@tanstack/react-query'
import { clearDevice, readDevice, writeDevice } from '@/shared/lib/device-data'
import { createPaper, type Paper, type PaperCopy, type SavedNote } from '../domain/paper'
import { CheatError, loadOwnSheet, reasonOf, saveNote, type OwnSheet } from './repository'

export type PaperPlace = { userId: string; campaignId: string }

export const ownSheetKey = ({ userId, campaignId }: PaperPlace) =>
  ['private', userId, 'campaign', campaignId, 'cheat-sheet'] as const

/** Under a prefix that signing out forgets, with a warning (`shared/lib/device-data.ts`). */
const copyKey = ({ userId, campaignId }: PaperPlace) => `rytta.cheat.note.${userId}.${campaignId}`
const copySchema = z.object({
  text: z.string(),
  note: z.string(),
  revision: z.number().int(),
  sent: z.array(z.string()),
})
function parseCopy(raw: string | null): PaperCopy | null {
  try {
    return raw ? (copySchema.safeParse(JSON.parse(raw)).data ?? null) : null
  } catch {
    // Damaged: it holds nothing of ours.
    return null
  }
}

/** The words of this paper on the device. Those another tab left there are not this one's to clear. */
function deviceCopy(place: PaperPlace) {
  const key = copyKey(place)
  let mine: string | null = null
  return {
    read() {
      mine = readDevice(key)
      return parseCopy(mine)
    },
    write(copy: PaperCopy) {
      mine = JSON.stringify(copy)
      return writeDevice(key, mine)
    },
    clear() {
      if (mine !== null && readDevice(key) === mine) clearDevice(key)
      mine = null
    },
  }
}

const open = (place: PaperPlace, cache: QueryClient) =>
  createPaper({
    save: (note, seen) => saveNote(place.campaignId, note, seen),
    async read() {
      const sheet = await loadOwnSheet(place.campaignId)
      if (!sheet) throw new CheatError('forbidden')
      return sheet
    },
    unanswered: (error) => reasonOf(error) === 'lost',
    copy: deviceCopy(place),
    onSaved: ({ note, revision }: SavedNote) =>
      // Nothing is put back in the memory of a campaign that was left.
      void cache.setQueryData<OwnSheet | null>(
        ownSheetKey(place),
        (sheet) => sheet && { ...sheet, note, revision },
      ),
  })

const papers = new Map<string, PaperPlace & { paper: Paper }>()

/** The paper of where the DM is, made when it is first asked for. */
export function paperAt(place: PaperPlace, cache: QueryClient): Paper {
  const key = copyKey(place)
  const known = papers.get(key)
  if (known) return known.paper
  const paper = open(place, cache)
  papers.set(key, { ...place, paper })
  return paper
}

/** Told by the app's frame of every change of campaign or account. */
export function followPaper(place: PaperPlace | null, userId: string | null, cache: QueryClient) {
  const here = place && copyKey(place)
  for (const [key, { userId: owner, paper }] of papers) {
    if (key === here) continue
    papers.delete(key)
    // With another account, or none, nothing more is sent either.
    if (owner === userId) paper.leave()
    else paper.drop()
  }
  // Words that did not reach the server the last time go now, with the leaf closed too.
  if (place && !papers.has(copyKey(place)) && readDevice(copyKey(place)) !== null)
    void paperAt(place, cache).push()
}

/** The connection is back, or the DM is: no need to wait for the next try. */
export function pushPapers() {
  for (const { paper } of papers.values()) if (paper.unsaved()) void paper.push()
}
/** Closing the tab now would lose words. */
export const paperAtRisk = () => [...papers.values()].some(({ paper }) => !paper.get().kept)
