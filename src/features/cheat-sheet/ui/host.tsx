import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router'
import type { Reach } from '../domain/reach'
import { readMark, writeMark } from '../domain/mark'
import { shownToTable, standsBeside } from '../domain/beside'
import { firstLeaf } from '../domain/leaves'
import { fightOn } from './fight-on'
import { keepSheet } from './leaves-part'
import { dropCheatSheet, returnToSide, startFrom, stepAside, stepBack } from './open-sheet'
import { PinHost } from './pin-host'
import { SheetPlaceContext } from './place'
import { CheatSheet } from './sheet'
import { sheetStore, useSheetStore } from './store'
import { useRoom } from './use-room'

/** Once the page has settled; Safari has no idle callback. */
function whenIdle(run: () => void) {
  if (typeof window.requestIdleCallback !== 'function') {
    const timer = window.setTimeout(run, 2000)
    return () => window.clearTimeout(timer)
  }
  const id = window.requestIdleCallback(run, { timeout: 5000 })
  return () => window.cancelIdleCallback(id)
}

/**
 * RYT-268: the cheat sheet in the app's frame, always at the same place, because after a reload
 * without signal no campaign screen runs and a reconnection must not take away what is being read.
 * It wraps the page so that what the page offers to the sheet can be handed down from here.
 */
export function CheatSheetHost({
  reach,
  reader,
  campaignId,
  cut,
  children,
}: {
  reach: Reach
  /** Whoever has the device; also while the session cannot be read. */
  reader: string | null
  /** The campaign whose data can be read now, or null. */
  campaignId: string | null
  /** The backend does not answer. */
  cut: boolean
  children: ReactNode
}) {
  const cache = useQueryClient()
  const { pathname, search } = useLocation()
  const { open, leaf, kept } = useSheetStore()
  const room = useRoom()
  const beside = room && standsBeside(pathname)
  const place = useMemo(() => ({ userId: reader, campaignId }), [reader, campaignId])

  useEffect(() => {
    startFrom(() =>
      reader && campaignId && fightOn(cache, reader, campaignId)
        ? { leaf: firstLeaf, fromTop: true, beside }
        : { leaf: readMark(reader)?.leaf ?? firstLeaf, fromTop: false, beside },
    )
  }, [cache, reader, campaignId, beside])

  const wasFor = useRef(reader)
  useEffect(() => {
    const other = wasFor.current !== null && reader !== null && wasFor.current !== reader
    if (reader) wasFor.current = reader
    if (reach === 'none' || other) sheetStore.reset()
  }, [reach, reader])
  const wasAt = useRef(pathname)
  useEffect(() => {
    if (wasAt.current === pathname) return
    wasAt.current = pathname
    // From the fight to its map it goes on at the side, as it was.
    if (!beside || sheetStore.get().shape !== 'beside') dropCheatSheet()
  }, [pathname, beside])
  // Kept, it is at the side whenever this is a fight or a map with room for both.
  useEffect(() => {
    if (reach !== 'button' || !reader) return
    if (sheetStore.get().kept === null) sheetStore.keep(readMark(reader)?.kept ?? false)
    const { open, shape, kept } = sheetStore.get()
    if (beside && open && shape === 'over') {
      // The window grew under it.
      sheetStore.keep(true)
      sheetStore.reshape('beside')
    } else if (beside && kept && !open) {
      // The DM's own paper is not put by itself where Players may be looking.
      const leaf = readMark(reader)?.leaf ?? firstLeaf
      returnToSide(leaf === 'mine' && shownToTable(pathname, search) ? firstLeaf : leaf)
    } else if (!beside && open && shape === 'beside') {
      // Whoever is in it goes on with it, over the page; for whoever is not, it makes room.
      if (document.activeElement?.closest('.chs-content')) sheetStore.reshape('over')
      else stepAside()
    } else if (!room && shape === 'whole') sheetStore.reshape('over')
  }, [reach, reader, room, beside, pathname, search])

  // The first opening leaves the sheet ready for a table without signal, and every new build has it
  // again: its files are named anew and nothing else would ask for them before they are missed.
  useEffect(() => {
    if (!reader || kept === null || !(open || readMark(reader))) return
    // Closed, the leaf it was left at is the one the mark has.
    writeMark(reader, open ? { leaf, kept } : { kept })
  }, [open, reader, leaf, kept])
  useEffect(() => {
    if (open) keepSheet()
    else if (!cut && readMark(reader)) return whenIdle(keepSheet)
  }, [open, reader, cut])

  // The glossary layer registers its Escape on the window and stops it there while a definition is
  // open over the sheet; this one is on the document, so it only hears what nobody took.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { open, shape, rule } = sheetStore.get()
      if (event.key !== 'Escape' || event.isComposing || !open) return
      const target = event.target instanceof Element ? event.target : null
      if (shape === 'beside') {
        // The page beside it has its own Escape, and the sheet only a rule to leave.
        if (!rule || !target?.closest('.chs-beside')) return
      } else {
        const dialog = target?.closest('[role="dialog"]')
        if (dialog && !dialog.classList.contains('chs-content')) return
      }
      event.stopPropagation()
      stepBack()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])

  return (
    <SheetPlaceContext value={place}>
      <PinHost>
        {children}
        <CheatSheet />
      </PinHost>
    </SheetPlaceContext>
  )
}
