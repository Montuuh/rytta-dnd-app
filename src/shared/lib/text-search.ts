import { foldSearch } from './search-rank'

/**
 * Scores how well what someone typed names something: accents and case ignored, every word matched
 * on its own and one small mistake forgiven per word. Shared by the glossary and the campaign
 * search, so both answer the same words in the same way.
 */

/** Search key: accents and case folded, punctuation collapsed to spaces. */
export const searchKey = foldSearch

/** A text folded once, to be compared with many queries. */
export type TextKey = { key: string; words: readonly string[] }
export type TextQuery = TextKey & {
  /** The words that must match: articles and prepositions do not count beside others. */
  needed: readonly string[]
}

const splitWords = (key: string) => (key ? key.split(' ') : [])

export function textKey(text: string): TextKey {
  const key = searchKey(text)
  return { key, words: splitWords(key) }
}

/** Articles, prepositions and conjunctions of both languages, folded. */
const joining = new Set(
  (
    'a al con de del e el en la las lo los o para por sin u un una unas unos y ' +
    'an and at by for from in of on or the to with'
  ).split(' '),
)

export function textQuery(raw: string): TextQuery {
  const query = textKey(raw)
  const needed = query.words.filter((word) => !joining.has(word))
  return { ...query, needed: needed.length > 0 ? needed : query.words }
}

/** Whether one edit (a letter more, less, changed, or two swapped) turns one word into the other. */
export function distanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  let j = 0
  let edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++
      j++
      continue
    }
    if (++edits > 1) return false
    if (a.length > b.length) i++
    else if (b.length > a.length) j++
    else {
      // Substitution or adjacent transposition.
      if (a[i + 1] === b[j] && a[j + 1] === b[i]) {
        i += 2
        j += 2
        continue
      }
      i++
      j++
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1
}

export const textTiers = {
  exact: 100,
  start: 80,
  wordStart: 60,
  everyWord: 50,
  contains: 40,
  typo: 25,
  body: 10,
  someWord: 5,
} as const

/** A mistake is forgiven from five letters; "fugo" is one letter short of "fuego". */
const typoLength = 5

/** How every needed word is found: `clean` as written, `typo` with a mistake, or null. */
function matchEveryWord(query: TextQuery, words: readonly string[]): 'clean' | 'typo' | null {
  // Alone, a four-letter word is too short to guess from; beside others it only narrows them.
  const shortest = query.words.length > 1 ? typoLength - 1 : typoLength
  let found: 'clean' | 'typo' = 'clean'
  for (const needed of query.needed) {
    if (words.some((word) => word.startsWith(needed))) continue
    const mistyped =
      needed.length >= shortest &&
      words.some(
        (word) =>
          Math.max(word.length, needed.length) >= typoLength && distanceAtMostOne(word, needed),
      )
    if (!mistyped) return null
    found = 'typo'
  }
  return found
}

/** How well a name answers the query, 0 when it does not. Closer lengths win inside a tier. */
export function scoreText(query: TextQuery, text: TextKey, weight = 1): number {
  const { key, words } = text
  if (!key || !query.key) return 0
  if (key === query.key) return textTiers.exact * weight
  const apart = Math.min(20, Math.abs(key.length - query.key.length)) / 10
  if (key.startsWith(query.key)) return textTiers.start * weight - apart
  if (words.some((word) => word.startsWith(query.key))) return textTiers.wordStart * weight
  const every = matchEveryWord(query, words)
  if (every === 'clean') return textTiers.everyWord * weight - apart
  if (key.includes(query.key)) return textTiers.contains * weight
  // The whole query too: "fire ball" is one space away from "fireball".
  if (
    every === 'typo' ||
    (query.key.length >= typoLength && words.some((word) => distanceAtMostOne(word, query.key)))
  )
    return textTiers.typo * weight - apart
  return 0
}

/** Whether a longer text says the query: as typed, or every needed word anywhere in it. */
export function textMentions(query: TextQuery, key: string): boolean {
  if (query.key.length < 3 || !key) return false
  if (key.includes(query.key)) return true
  return (
    query.words.length > 1 &&
    query.needed.every((word) => key.startsWith(word) || key.includes(` ${word}`))
  )
}

/** Whether a name shares at least one meaningful word (four letters or more) with the query. */
export function sharesWord(query: TextQuery, text: TextKey): boolean {
  return (
    query.words.length > 1 &&
    query.needed.some(
      (needed) => needed.length >= 4 && text.words.some((word) => word.startsWith(needed)),
    )
  )
}
