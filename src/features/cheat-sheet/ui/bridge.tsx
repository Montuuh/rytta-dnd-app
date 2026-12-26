import { useEffect } from 'react'
import { useGlossary } from '@/features/glossary'
import { usePackOrigins } from '@/shared/ui/pack-origins-context'
import { sheetStore } from './store'

/** Inside the campaign's glossary layer: hands the glossary to the sheet, which lies above it. */
export function CheatSheetBridge() {
  const value = useGlossary()
  const origins = usePackOrigins()
  useEffect(() => sheetStore.link(value && { value, origins }), [value, origins])
  useEffect(() => () => sheetStore.link(null), [])
  return null
}
