/** Where something lies on the table: `gone` when it was taken a moment ago and its place is kept. */
export type Place<Item extends { key: string }> = { thing: Item; gone: boolean }

/**
 * The places after a change. What went leaves its place empty where it was, beside the same neighbour,
 * so nothing slides under a finger; `clear` the empty ones once nobody is touching the table.
 */
export function keepPlaces<Item extends { key: string }>(
  before: readonly Place<Item>[],
  things: readonly Item[],
): Place<Item>[] {
  const here = new Set(things.map((thing) => thing.key))
  const places = things.map((thing) => ({ thing, gone: false }))
  before.forEach(({ thing }, at) => {
    if (here.has(thing.key)) return
    // Whatever came before it is placed by now, empty places too.
    const neighbour = before[at - 1]?.thing.key
    const after = places.findIndex((place) => place.thing.key === neighbour)
    places.splice(after + 1, 0, { thing, gone: true })
  })
  return places
}

export const clearPlaces = <Item extends { key: string }>(places: readonly Place<Item>[]) =>
  places.filter((place) => !place.gone)
