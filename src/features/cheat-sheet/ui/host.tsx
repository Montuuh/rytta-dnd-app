import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router'
import type { Reach } from '../domain/reach'
import { readMark, writeMark } from '../domain/mark'
import { firstLeaf } from '../domain/leaves'
import { fightOn } from './fight-on'
import { keepSheet } from './leaves-part'
import { leaveCheatSheet, startFrom, stepBack } from './open-sheet'
import { PinHost } from './pin-host'
import { SheetPlaceContext } from './place'
import { CheatSheet } from './sheet'
import { sheetStore, useSheetStore } from './store'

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
  const { pathname } = useLocation()
  const { open, leaf } = useSheetStore()
  const place = useMemo(() => ({ userId: reader, campaignId }), [reader, campaignId])

  useEffect(() => {
    startFrom(() =>
      reader && campaignId && fightOn(cache, reader, campaignId)
        ? { leaf: firstLeaf, fromTop: true }
        : { leaf: readMark(reader)?.leaf ?? firstLeaf, fromTop: false },
    )
  }, [cache, reader, campaignId])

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
    leaveCheatSheet()
  }, [pathname])

  // The first opening leaves the sheet ready for a table without signal, and every new build has it
  // again: its files are named anew and nothing else would ask for them before they are missed.
  useEffect(() => {
    if (!open || !reader) return
    writeMark(reader, { leaf })
  }, [open, reader, leaf])
  useEffect(() => {
    if (open) keepSheet()
    else if (!cut && readMark(reader)) return whenIdle(keepSheet)
  }, [open, reader, cut])

  // The glossary layer registers its Escape on the window and stops it there while a definition is
  // open over the sheet; this one is on the document, so it only hears what nobody took.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || !sheetStore.get().open) return
      const { target } = event
      const dialog = target instanceof Element ? target.closest('[role="dialog"]') : null
      if (dialog && !dialog.classList.contains('chs-content')) return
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
