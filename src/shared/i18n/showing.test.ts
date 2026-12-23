import { describe, expect, it } from 'vitest'
import { showingEn } from './showing-en'
import { showingEs } from './showing-es'

const holes = (value: string) => (value.match(/\{\{\w+\}\}/g) ?? []).sort()

describe('the words of showing', () => {
  it('fill the same holes in both languages', () => {
    const es: Record<string, string> = showingEs
    for (const [key, value] of Object.entries(showingEn))
      expect([key, holes(es[key] ?? '')]).toEqual([key, holes(value)])
  })
})
