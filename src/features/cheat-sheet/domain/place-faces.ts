export const lowest = 5
export const highest = 30
export const onRuler = (value: number) => Math.min(highest, Math.max(lowest, value))

/** What the ruler is drawn in: its width, and the size of the reader's letters in it. */
export type RulerBox = {
  width: number
  letter: number
  /** The leaf is low, as on a phone lying down: everything has to be in sight at once all the same. */
  low?: boolean
}
/** With less leaf than this the ruler, its party and what they say would not be seen together. */
export const isLow = (height: number, letter: number) => height < 22.5 * letter

/** The ends of the ruler stay clear of its edges, so that their names and the mark fit. */
const margin = ({ letter }: RulerBox) => 2 * letter
const reach = (box: RulerBox) => box.width - 2 * margin(box)
/** Where a difficulty is, from the left edge. */
export const markAt = (value: number, box: RulerBox) =>
  margin(box) + ((onRuler(value) - lowest) / (highest - lowest)) * reach(box)
/** The difficulty nearest to a point. */
export const valueAt = (x: number, box: RulerBox) =>
  onRuler(Math.round(lowest + ((x - margin(box)) / reach(box)) * (highest - lowest)))

export type FacePlace = {
  /** The middle of the face. */
  x: number
  /** 0 is the row next to the ruler. */
  row: 0 | 1
  /** The point of the ruler it stands on. */
  mark: number
}
export type FacePlaces = {
  size: number
  rows: 1 | 2
  /** The room of a name over its face. */
  room: number
  /** In the order of the values given. */
  places: FacePlace[]
}

/**
 * Keeps the order and moves the least: neighbours that would touch go apart around the middle of
 * the marks they stand on.
 */
function spread(marks: readonly number[], gap: number, from: number, to: number): number[] {
  type Group = { middle: number; marks: number[] }
  const settle = (marks: number[]): Group => {
    const half = ((marks.length - 1) / 2) * gap
    const middle = marks.reduce((sum, mark) => sum + mark, 0) / marks.length
    return { marks, middle: Math.min(Math.max(middle, from + half), to - half) }
  }
  const edge = ({ middle, marks }: Group, side: -1 | 1) =>
    middle + (side * (marks.length - 1) * gap) / 2
  const groups: Group[] = []
  for (const mark of marks) {
    let group = settle([mark])
    for (let last = groups.at(-1); last; last = groups.at(-1)) {
      // A hair of slack: rounding must not join what fits exactly.
      if (edge(group, -1) - edge(last, 1) >= gap - 0.001) break
      groups.pop()
      group = settle([...last.marks, ...group.marks])
    }
    groups.push(group)
  }
  return groups.flatMap((group) => group.marks.map((_, at) => edge(group, -1) + at * gap))
}

/** The smallest room in which a face and its name are told apart. */
const leastRoom = (letter: number) => Math.max(40, 2.5 * letter)

/**
 * The party standing on the ruler, each over their own value with a stem to its exact mark. Equal
 * values stand side by side, in the order given. With less than 40 px for each they take two rows,
 * by turns, and the stems of the far row pass between the faces of the near one.
 */
export function placeFaces(values: readonly number[], box: RulerBox): FacePlaces {
  const { width, letter, low } = box
  const count = Math.max(1, values.length)
  const rows = width / count < leastRoom(letter) ? 2 : 1
  // The first and the last face have half their room on the outer side.
  const gap = Math.min(width / (count + rows - 1), 4.75 * letter)
  const room = gap * rows
  const most = low ? 32 : rows === 2 || width < 19 * letter ? 38 : 54
  const size = Math.round(Math.max(32, Math.min(most, room - 4)))
  const order = values
    .map((value, at) => ({ at, mark: markAt(value, box) }))
    .sort((a, b) => a.mark - b.mark || a.at - b.at)
  const across = spread(
    order.map(({ mark }) => mark),
    gap,
    room / 2,
    width - room / 2,
  )
  const places: FacePlace[] = []
  order.forEach(({ at, mark }, turn) => {
    places[at] = { x: across[turn]!, row: rows === 2 && turn % 2 === 0 ? 1 : 0, mark }
  })
  return { size, rows, room, places }
}
