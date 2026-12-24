/** An empty paper has no lines, not an empty one. */
const linesOf = (text: string) => (text === '' ? [] : text.split('\n'))

/** The longest run of lines two texts share, in order: pairs of places, one in each. */
function sharedLines(a: readonly string[], b: readonly string[]): [number, number][] {
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail += 1
  const rows = a.length - head - tail
  const columns = b.length - head - tail
  // longest[i][j], in one array: how many lines are shared from i and j on.
  const longest = new Uint16Array((rows + 1) * (columns + 1))
  const at = (i: number, j: number) => i * (columns + 1) + j
  for (let i = rows - 1; i >= 0; i -= 1)
    for (let j = columns - 1; j >= 0; j -= 1)
      longest[at(i, j)] =
        a[head + i] === b[head + j]
          ? longest[at(i + 1, j + 1)]! + 1
          : Math.max(longest[at(i + 1, j)]!, longest[at(i, j + 1)]!)
  const pairs: [number, number][] = Array.from({ length: head }, (_, one) => [one, one])
  for (let i = 0, j = 0; i < rows && j < columns;)
    if (a[head + i] === b[head + j]) pairs.push([head + i++, head + j++])
    else if (longest[at(i + 1, j)]! >= longest[at(i, j + 1)]!) i += 1
    else j += 1
  for (let one = tail; one > 0; one -= 1) pairs.push([a.length - one, b.length - one])
  return pairs
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((line, at) => line === b[at])

/** Every line of both, the shared ones once; where they part, theirs and then mine. */
function both(theirs: readonly string[], mine: readonly string[]): string[] {
  const joined: string[] = []
  let [t, m] = [0, 0]
  for (const [inTheirs, inMine] of [
    ...sharedLines(theirs, mine),
    [theirs.length, mine.length] as const,
  ]) {
    joined.push(...theirs.slice(t, inTheirs), ...mine.slice(m, inMine))
    if (inTheirs < theirs.length) joined.push(theirs[inTheirs]!)
    ;[t, m] = [inTheirs + 1, inMine + 1]
  }
  return joined
}

const startsWith = (lines: readonly string[], start: readonly string[]) =>
  same(lines.slice(0, start.length), start)
const endsWith = (lines: readonly string[], end: readonly string[]) =>
  lines.length >= end.length && same(lines.slice(lines.length - end.length), end)

/** Lines next to each other that both sides touched, told apart as far as they can be. */
function apart(was: readonly string[], mine: readonly string[], theirs: readonly string[]) {
  const size = was.length
  if (size === 0) return both(theirs, mine)
  // Each line changed by one of the two, or by both.
  if (mine.length === size && theirs.length === size)
    return was.flatMap((line, at) => {
      const [own, other] = [mine[at]!, theirs[at]!]
      return own === line || own === other ? [other] : other === line ? [own] : [other, own]
    })
  // One side only added lines before or after the ones the other changed.
  if (startsWith(theirs, was)) return [...mine, ...theirs.slice(size)]
  if (endsWith(theirs, was)) return [...theirs.slice(0, -size), ...mine]
  if (startsWith(mine, was)) return [...theirs, ...mine.slice(size)]
  if (endsWith(mine, was)) return [...mine.slice(0, -size), ...theirs]
  return both(theirs, mine)
}
/**
 * One paper out of two that started from the same words, line by line. What only one side changed
 * is taken as that side left it, a line taken away included; what both changed in the same place
 * stays twice, theirs first. Nothing written on either side is lost, so nobody has to be asked.
 */
export function joinNotes(base: string, mine: string, theirs: string): string {
  const [b, m, t] = [base, mine, theirs].map(linesOf) as [string[], string[], string[]]
  const joined = follow(b, m, t)
  // Of a line that was twice, each side may have taken away another one: it is still on both.
  const holds = m.every((line) => !t.includes(line) || joined.includes(line))
  return (holds ? joined : both(t, m)).join('\n')
}

function follow(b: readonly string[], m: readonly string[], t: readonly string[]): string[] {
  const inMine = new Map(sharedLines(b, m))
  const inTheirs = new Map(sharedLines(b, t))
  const joined: string[] = []
  let [fromB, fromM, fromT] = [0, 0, 0]
  const between = (toB: number, toM: number, toT: number) => {
    const [was, own, other] = [b.slice(fromB, toB), m.slice(fromM, toM), t.slice(fromT, toT)]
    if (same(own, was)) joined.push(...other)
    else if (same(other, was)) joined.push(...own)
    else joined.push(...apart(was, own, other))
  }
  b.forEach((line, at) => {
    const [mineAt, theirsAt] = [inMine.get(at), inTheirs.get(at)]
    if (mineAt === undefined || theirsAt === undefined) return
    between(at, mineAt, theirsAt)
    joined.push(line)
    ;[fromB, fromM, fromT] = [at + 1, mineAt + 1, theirsAt + 1]
  })
  between(b.length, m.length, t.length)
  return joined
}

/** Where the caret goes when the text around it changes: it stays with the words it was among. */
export function caretAfter(before: string, after: string, caret: number): number {
  if (after.startsWith(before.slice(0, caret))) return caret
  if (after.endsWith(before.slice(caret))) return after.length - (before.length - caret)
  const start = before.lastIndexOf('\n', caret - 1) + 1
  const end = before.indexOf('\n', caret)
  const line = before.slice(start, end === -1 ? undefined : end)
  // Mine is the last of two equal lines.
  const found = line ? `\n${after}\n`.lastIndexOf(`\n${line}\n`) : -1
  return found === -1 ? Math.min(caret, after.length) : found + (caret - start)
}
