import { useEffect, useState } from 'react'

/**
 * How wide words really are, in em of their own letters. A width in em holds at any size, so the rest is
 * CSS: the letters follow the sheet when it changes, enlarged or at 150%, without measuring again.
 */
const literata = "'Literata Variable', Georgia, Cambria, serif"
const faces = {
  text: { weight: 480, family: literata, spacing: 0 },
  strong: { weight: 650, family: literata, spacing: 0 },
  /** The title and the reward of a poster. */
  poster: { weight: 700, family: literata, spacing: -0.025 },
  hand: { weight: 400, family: "'Marck Script', 'Segoe Script', cursive", spacing: 0 },
} as const
export type Face = keyof typeof faces
const fontOf = (face: Face) => `${faces[face].weight} 100px ${faces[face].family}`

/** The browser rounds, and draws lining figures that a canvas does not. */
const air = 1.03
let pen: CanvasRenderingContext2D | null = null
const known = new Map<string, number>()
function widthOf(text: string, face: Face, loaded: boolean) {
  const key = `${face}|${loaded}|${text}`
  let width = known.get(key)
  if (width === undefined) {
    pen ??= document.createElement('canvas').getContext('2d')
    if (!pen) return text.length * 0.65
    pen.font = fontOf(face)
    width = (pen.measureText(text).width / 100 + faces[face].spacing * text.length) * air
    if (known.size > 5000) known.clear()
    known.set(key, width)
  }
  return width
}

/** What stays on one line: between spaces, and up to the dash that closes a piece. */
const pieces = (text: string) => text.match(/[^\s\-–—]*[-–—]+|[^\s\-–—]+/g) ?? []
export const widestWord = (text: string, face: Face, loaded: boolean) =>
  Math.max(0.5, ...[...new Set(pieces(text))].map((word) => widthOf(word, face, loaded)))
export const lineWidth = (text: string, face: Face, loaded: boolean) =>
  Math.max(0.5, widthOf(text, face, loaded))

/** The longest a paper waits for its letters; then it goes in the next face of the list. */
const patience = 1500

const loadedNow = (texts: readonly [Face, string][]) =>
  texts.every(([face, text]) => text === '' || document.fonts.check(fontOf(face), text))

/**
 * Whether the faces of these texts are here, and whether to draw yet: a paper waits for its letters
 * instead of changing them, and their size, in front of its reader. Once drawn it stays.
 */
export function useFaces(texts: readonly [Face, string][]) {
  const [, look] = useState(0)
  const [drawn, setDrawn] = useState(false)
  const loaded = loadedNow(texts)
  if (loaded && !drawn) setDrawn(true)
  const wanted = JSON.stringify(texts)
  useEffect(() => {
    if (loaded) return
    let gone = false
    const again = () => {
      if (!gone) look((count) => count + 1)
    }
    const timer = window.setTimeout(() => setDrawn(true), patience)
    const all = (JSON.parse(wanted) as [Face, string][]).map(([face, text]) =>
      document.fonts.load(fontOf(face), text),
    )
    void Promise.allSettled(all).then(again)
    return () => {
      gone = true
      window.clearTimeout(timer)
    }
  }, [loaded, wanted])
  return { loaded, drawn: drawn || loaded }
}

// Asked for as soon as a paper may be drawn, before there is one.
if (typeof document !== 'undefined' && 'fonts' in document)
  for (const face of Object.keys(faces) as Face[])
    void document.fonts.load(fontOf(face), 'áÑ').catch(() => {
      // The next face of the list stands in.
    })
