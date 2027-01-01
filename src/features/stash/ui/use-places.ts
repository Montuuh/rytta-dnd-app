import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { StashThing } from '../domain/things'
import { clearPlaces, keepPlaces } from '../domain/places'
import { holdSecondTap, pairLeft } from '@/shared/ui/use-second-tap'

const keptMs = 5_000

/** The things in their places. An emptied one is kept for a while, and closes only when nobody has just
 * touched the page. */
export function usePlaces(things: readonly StashThing[]) {
  const [seen, setSeen] = useState(things)
  const [places, setPlaces] = useState(() => keepPlaces([], things))
  if (seen !== things) {
    setSeen(things)
    setPlaces(keepPlaces(places, things))
  }
  const emptied = places.flatMap((place) => (place.gone ? [place.thing.key] : [])).join()
  useEffect(() => {
    if (!emptied) return
    let timer = 0
    const close = () => {
      const wait = pairLeft()
      if (wait > 0) timer = window.setTimeout(close, wait)
      else setPlaces(clearPlaces)
    }
    timer = window.setTimeout(close, keptMs)
    return () => window.clearTimeout(timer)
  }, [emptied])
  // Whatever moved them, a second tap does not fall on what came to lie there.
  const order = places.map((place) => place.thing.key).join()
  const drawn = useRef(order)
  useLayoutEffect(() => {
    if (drawn.current === order) return
    drawn.current = order
    holdSecondTap()
  }, [order])
  return places
}
