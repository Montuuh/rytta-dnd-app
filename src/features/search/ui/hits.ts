import { textQuery } from '@/shared/lib/text-search'

export type NamePart = { text: string; hit: boolean }

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()
const isWord = (letter: string | undefined) => letter !== undefined && /[\p{L}\p{N}]/u.test(letter)

/** Which part of a name says what was typed, accents and case aside; a forgiven typo marks nothing. */
export function nameParts(name: string, rawQuery: string): NamePart[] {
  const { needed, words } = textQuery(rawQuery)
  const letters = [...name.normalize('NFC')]
  const folded = letters.map(fold)
  const hit = letters.map(() => false)
  const startsAt = (word: string, from: number) => {
    let at = from
    let rest = word
    while (rest && at < folded.length) {
      const letter = folded[at]!
      if (!letter || !rest.startsWith(letter)) return null
      rest = rest.slice(letter.length)
      at += 1
    }
    return rest ? null : at
  }
  const mark = (word: string, wordStart: boolean) => {
    let marked = false
    for (let from = 0; from < letters.length; from += 1) {
      if (wordStart && isWord(folded[from - 1])) continue
      const end = startsAt(word, from)
      if (end === null) continue
      hit.fill(true, from, end)
      marked = true
    }
    return marked
  }
  for (const word of needed) if (!mark(word, true) && word.length > 2) mark(word, false)

  // Two marked words with only small or typed ones between them ("Bola de fuego") read as one.
  let last = -1
  hit.forEach((marked, at) => {
    if (!marked) return
    const between = folded
      .slice(last + 1, at)
      .join('')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
    if (last >= 0 && between.every((word) => word.length <= 3 || words.includes(word)))
      hit.fill(true, last + 1, at)
    last = at
  })

  const parts: NamePart[] = []
  letters.forEach((letter, at) => {
    const last = parts.at(-1)
    if (last && last.hit === hit[at]) last.text += letter
    else parts.push({ text: letter, hit: hit[at]! })
  })
  return parts
}
