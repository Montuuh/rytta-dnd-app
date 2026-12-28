/**
 * RYT-276: what is said of an error. An engine puts in its messages what it was working on, with or
 * without quotes: a JSON reader quotes the text it could not read, `in` prints the whole of its left
 * side. So nothing is taken out of a message; what is known to be of the program is put together anew.
 */
export type Described = {
  /** For whoever repairs it. */
  error: string
  /** The same on every build and browser, so that one failure is one. */
  cause: string
}

/** `e.item.slot`, `Intl.DateTimeFormat`: written in the code, never read from data. */
const expression = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$#][\w$]*){0,6}$/
/** A property may also be a key read from data: a name is written with a capital, a space or an accent. */
const property = /^[a-z_$][\w$]{0,40}$/

type Template = [RegExp, (found: RegExpExecArray) => { text: string; subject?: string } | null]
/** The last part of an expression; one or two bare letters are a name that the next build changes. */
const lastOf = (path: string) => {
  const parts = path.split('.')
  return parts.length > 1 || !/^[\w$]{1,2}$/.test(path) ? parts.at(-1)! : ''
}
const missing = (name: string) => ({
  text: `cannot read ${name}, there is no value`,
  subject: name,
})
const plain = (text: string) => () => ({ text, subject: text })

/** What Chromium, Safari and Firefox say, one mistake in each line. Anything else is not repeated. */
const templates: Template[] = [
  [
    /\((?:reading|setting) '([^']*)'\)/,
    ([, name]) => (property.test(name!) ? missing(name!) : null),
  ],
  [/access property "([^"]*)"/, ([, name]) => (property.test(name!) ? missing(name!) : null)],
  [
    /is not an object \(evaluating '([^'(]*)/,
    ([, path]) => (expression.test(path!) ? missing(lastOf(path!)) : null),
  ],
  [
    /^([\w$.]+)(?:\(\.\.\.\))? is (not a function|not a constructor|not defined|not iterable|undefined|null)\b/,
    ([, path, what]) =>
      expression.test(path!)
        ? { text: `${path} is ${what}`, subject: `${lastOf(path!)} ${what}` }
        : null,
  ],
  [
    /^Can(?:not|'t) (?:access|find variable:?) '?([\w$]+)'?/i,
    () => ({ text: 'a variable used before it is ready', subject: 'variable' }),
  ],
  [
    /^Failed to execute '(\w+)' on '(\w+)'/,
    ([, action, on]) => ({ text: `${action} failed on ${on}`, subject: `${on}.${action}` }),
  ],
  [/Maximum call stack|too much recursion/i, plain('endless recursion')],
  [/Invalid time value|invalid date/i, plain('invalid date')],
  [/time ?zone/i, plain('invalid time zone')],
  [/Invalid (?:array|string) length/i, plain('invalid length')],
  [/operator|is not an Object\. \(evaluating/i, plain('operator on a wrong value')],
  [/JSON/, plain('unreadable JSON')],
  [/regular expression/i, plain('invalid regular expression')],
  [/circular structure|cyclic object/i, plain('circular structure')],
  [/constant variable|read.?only/i, plain('assignment to a constant')],
]

/** Its name when it is one: a library may put a phrase there. */
const nameOf = (error: { name?: unknown }) =>
  typeof error.name === 'string' && /^[A-Z][A-Za-z]{1,30}(?:Error|Exception)$/.test(error.name)
    ? error.name
    : 'Error'

type Issue = { code?: unknown; path?: unknown; expected?: unknown }
const issuesOf = (error: unknown): Issue[] | null => {
  const issues = (error as { issues?: unknown } | null)?.issues
  return Array.isArray(issues) && issues.length > 0 ? (issues as Issue[]) : null
}
/** Where in the data, without the keys that are not of the program (a name used as a key). */
const issuePath = (path: unknown) =>
  Array.isArray(path)
    ? path
        .slice(0, 8)
        .map((key) =>
          typeof key === 'number'
            ? '#'
            : /^[a-z][a-z_]{0,40}$/.test(String(key))
              ? String(key)
              : '*',
        )
        .join('.')
    : ''
const word = (value: unknown) =>
  typeof value === 'string' && /^[a-z_]{1,30}$/i.test(value) ? value : ''

function describeIssues(issues: Issue[]): Described {
  const said = issues.slice(0, 3).map(({ code, path, expected }) => {
    const wanted = word(expected)
    return `${issuePath(path) || '.'}: ${word(code)}${wanted && ` (${wanted})`}`
  })
  return {
    error: `ZodError: ${said.join('; ')}${issues.length > 3 ? ` +${issues.length - 3}` : ''}`,
    cause: `ZodError:${said[0]}`.slice(0, 160),
  }
}

export function describeError(error: unknown): Described {
  const issues = issuesOf(error)
  if (issues) return describeIssues(issues)
  if (typeof error !== 'object' || error === null)
    return { error: `Thrown ${typeof error}`, cause: `thrown:${typeof error}` }
  const name = nameOf(error)
  const message = String((error as { message?: unknown }).message ?? '').slice(0, 2000)
  const react = /Minified React error #(\d{1,4})/.exec(message)?.[1]
  if (react) return { error: `React error #${react}`, cause: `React:${react}` }
  for (const [shape, say] of templates) {
    const found = shape.exec(message)
    const said = found && say(found)
    if (said) return { error: `${name}: ${said.text}`, cause: `${name}:${said.subject ?? ''}` }
  }
  // Of any other only its kind and the file it was thrown in: the trace says the rest.
  const [thrown] = framesOf((error as { stack?: unknown }).stack)
  const file = thrown?.at.replace(/:\d+:\d+$/, '').replace(/-[\w-]{8}(?=\.\w+$)/, '') ?? ''
  return { error: name, cause: `${name}@${file}` }
}

type Frame = { by: string; at: string }
/** The frames in files of the program. A page's address, an extension or an engine's own is not one. */
function framesOf(stack: unknown): Frame[] {
  if (typeof stack !== 'string') return []
  return stack
    .split('\n')
    .slice(0, 80)
    .flatMap((line) => {
      const found =
        /^\s*(?:at (?:async |new )?|async\*)?(?:([\w$.<>/]{1,80})(?: \[as \w+\])?(?:@| \())?@?https?:\/\/[^\s?#()]*\/([\w.-]{1,80}\.(?:m?js|tsx?))(?:\?[^\s:()]*)?(:\d+:\d+)\)?\s*$/.exec(
          line,
        )
      return found ? [{ by: found[1] ?? '', at: `${found[2]}${found[3]}` }] : []
    })
}
export const traceOf = (stack: unknown, frames = 12): string =>
  framesOf(stack)
    .slice(0, frames)
    .map(({ by, at }) => (by ? `${by} (${at})` : at))
    .join('\n')

/** The browser's words for "there was no answer". That is the connection, not Rytta. */
const connection = /fetch|network|load failed|timed? ?out|abort|connection|offline/i

/**
 * Whether an error is a fault of the program: data it does not understand, or code that breaks. What
 * the application says on purpose ("not enough gold") is an Error with a word, and is not.
 */
export function isFault(error: unknown): boolean {
  if (issuesOf(error)) return true
  if (!(error instanceof Error)) return false
  return (
    ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError'].includes(error.name) &&
    !connection.test(error.message)
  )
}
