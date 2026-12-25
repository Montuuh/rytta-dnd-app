import { paintingUrl } from './paintings'

/** The painted emblem of a class: 512px for plates, 128px for small medallions. */
export type ClassEmblem = { thumb: string; full: string }

/** What a face wears without a portrait: null for the initial; `waiting` while what decides it is on
 * its way, so nothing stands in for it. */
export type FaceEmblem = ClassEmblem | 'waiting' | null

const srdClasses: ReadonlySet<string> = new Set([
  'barbarian',
  'bard',
  'cleric',
  'druid',
  'fighter',
  'monk',
  'paladin',
  'ranger',
  'rogue',
  'sorcerer',
  'warlock',
  'wizard',
])
/** RYT-188: the Tarot Master, a class of the Rytta Homebrew pack (`<pack ref>--tarot-master`). */
const tarotMaster = /^[0-9a-f]{8}--tarot-master$/

const painting = (name: string): ClassEmblem => ({
  thumb: paintingUrl(`classes/thumbs/${name}`),
  full: paintingUrl(`classes/${name}`),
})

/** RYT-269: worn by own classes, pack classes without a picture and characters without a class. */
export const adventurerEmblem = painting('adventurer')

/**
 * The emblem of a class: the picture its pack gives it, else its painting. Null for a class nobody
 * painted. Fight tokens and the class chooser use this one.
 */
export function classEmblem(
  key: string | null | undefined,
  packPicture?: string | null,
): ClassEmblem | null {
  if (packPicture) return { thumb: packPicture, full: packPicture }
  if (!key) return null
  if (srdClasses.has(key)) return painting(key)
  return tarotMaster.test(key) ? painting('tarot-master') : null
}

/**
 * RYT-269: what stands where the portrait of a character would: the emblem of their class, else the
 * adventurer. `undefined` is a class nobody could tell: the initial stays.
 */
export const faceEmblem = (
  key: string | null | undefined,
  packPicture?: string | null,
): FaceEmblem => (key === undefined ? null : (classEmblem(key, packPicture) ?? adventurerEmblem))

/** Under this a painting is a smudge and the initial says more. */
export const smallestEmblem = 36
/** The thumbnail stays sharp up to here on a phone's screen. */
const largestThumb = 56

/** The file of an emblem for a square of `size` px, or null where the initial stays. */
export const emblemAt = (emblem: FaceEmblem, size: number) =>
  !emblem || emblem === 'waiting' || size < smallestEmblem
    ? null
    : size <= largestThumb
      ? emblem.thumb
      : emblem.full
