import type { ShownItem } from './shows'

/** "Mostrado": what is kept, by day and episode. */
export type WallGroup = { key: string; items: ShownItem[] } & (
  | { kind: 'today' }
  | { kind: 'episode'; episode: { number: number; title: string } }
  | { kind: 'day'; day: string }
)

/** The calendar day of a moment where this device is: 'YYYY-MM-DD'. */
export function dayHere(at: string | number | Date) {
  const date = new Date(at)
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** Newest first. Today's stay together; before that, those of an episode, else those of a day. */
export function wallGroups(items: readonly ShownItem[], today: string): WallGroup[] {
  const groups = new Map<string, WallGroup>()
  const sorted = [...items].sort((a, b) => Date.parse(b.shown_at) - Date.parse(a.shown_at))
  for (const item of sorted) {
    const day = dayHere(item.shown_at)
    const { episode } = item
    const key = day === today ? 'today' : episode ? `episode:${episode.number}` : `day:${day}`
    const group = groups.get(key)
    if (group) group.items.push(item)
    else if (day === today) groups.set(key, { key, kind: 'today', items: [item] })
    else if (episode) groups.set(key, { key, kind: 'episode', episode, items: [item] })
    else groups.set(key, { key, kind: 'day', day, items: [item] })
  }
  return [...groups.values()]
}

/** What a Player has of the DM's own list, for the Player view: theirs, and only what they keep. */
export const shownTo = (items: readonly ShownItem[], userId: string): ShownItem[] =>
  items.flatMap((item) => {
    const mine = item.people.some(({ user_id }) => user_id === userId)
    if (!item.keep || !mine) return []
    const rest = item.for_all ? [] : item.people.filter(({ user_id }) => user_id !== userId)
    // Whoever has no name is counted: without them it would say "solo a ti" when it is not.
    const others = rest.flatMap(({ name }) => name ?? []).slice(0, 3)
    return [
      {
        ...item,
        label: '',
        people: [],
        others,
        more: rest.length - others.length,
      },
    ]
  })
