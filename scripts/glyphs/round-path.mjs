const sizes = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }
const number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/iy
const flag = /[01]/y

/** The numbers of one command. The two flags of an arc may be written without anything between. */
function argumentsOf(letter, text) {
  const values = []
  let at = 0
  while (true) {
    while (/[\s,]/.test(text[at] ?? '')) at++
    if (at >= text.length) return values
    const place = values.length % 7
    const reader = letter === 'a' && (place === 3 || place === 4) ? flag : number
    reader.lastIndex = at
    const found = reader.exec(text)
    if (!found) throw new Error(`Cannot read "${text.slice(at, at + 12)}"`)
    values.push(Number(found[0]))
    at = reader.lastIndex
  }
}

const join = (values) =>
  values.map((value, at) => (at && value >= 0 ? ` ${value}` : value)).join('')

/**
 * The same path on whole numbers. Every point is rounded where it is on the page, then written
 * relative to the last one: rounding the steps themselves would let the error add up along the line.
 */
export function roundPath(path) {
  let out = ''
  let last = ''
  let here = [0, 0]
  let start = [0, 0]
  // Where the pen is once rounded, which is what the next step is measured from.
  let drawn = [0, 0]
  let drawnStart = [0, 0]
  for (const [, letter, text] of path.matchAll(/([a-z])([^a-z]*(?:e[+-]?\d[^a-z]*)*)/gi)) {
    let kind = letter.toLowerCase()
    const relative = letter === kind
    if (!(kind in sizes)) throw new Error(`Unknown command ${letter}`)
    if (kind === 'z') {
      out += 'z'
      last = 'z'
      here = start
      drawn = drawnStart
      continue
    }
    const values = argumentsOf(kind, text)
    const size = sizes[kind]
    if (!values.length || values.length % size) throw new Error(`Wrong count after ${letter}`)
    for (let at = 0; at < values.length; at += size) {
      const step = values.slice(at, at + size)
      const [x, y] = relative ? here : [0, 0]
      let written
      if (kind === 'h' || kind === 'v') {
        const axis = kind === 'h' ? 0 : 1
        here = [...here]
        here[axis] = step[0] + (relative ? here[axis] : 0)
        const to = Math.round(here[axis])
        written = [to - drawn[axis]]
        drawn = [...drawn]
        drawn[axis] = to
        if (written[0] === 0) continue
      } else {
        const lead = kind === 'a' ? step.slice(0, 5) : []
        const points = step.slice(lead.length).map((value, i) => value + (i % 2 ? y : x))
        here = points.slice(-2)
        const to = points.map(Math.round)
        // A radius of half a unit would vanish: it keeps one decimal.
        const shape = lead.map((value, i) => (i < 2 ? Math.round(value * 10) / 10 : value))
        written = [...shape, ...to.map((value, i) => value - drawn[i % 2])]
        drawn = to.slice(-2)
        if (kind === 'm') {
          start = here
          drawnStart = drawn
        } else if (written.slice(lead.length).every((value) => value === 0)) continue
      }
      // The first pair after "m" moves; the ones that follow it are lines.
      const command = kind
      if (kind === 'm') kind = 'l'
      const implied = last === command || (last === 'm' && command === 'l')
      const words = join(written)
      out +=
        implied && command !== 'm' ? (words.startsWith('-') ? words : ` ${words}`) : command + words
      last = command
    }
  }
  return out
}
