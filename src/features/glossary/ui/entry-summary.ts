import { useEffect } from 'react'
import { useGlossary } from './glossary-context'

/** The one-line summary of an entry, or null until the bodies load (asked for on first use). */
export function useGlossarySummary() {
  const glossary = useGlossary()
  const bodies = glossary?.bodies
  useEffect(() => {
    if (glossary && !bodies && !glossary.bodiesError) glossary.requestBodies()
  }, [glossary, bodies])
  return (id: string) => bodies?.[id]?.summary ?? null
}
