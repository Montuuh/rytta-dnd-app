import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { placeWords } from '../../src/shared/lib/failures/place.ts'

// RYT-276: a screen is named in a failure by the words of its address. A new route needs its word there.
it('the failures know every word of the router', () => {
  const router = readFileSync('src/app/router.tsx', 'utf8')
  const words = [...router.matchAll(/<Route\s[^>]*?path="([^"]+)"/g)]
    .flatMap(([, path]) => path!.split('/'))
    .filter((part) => part && !/[:*]/.test(part))
  expect(words.length).toBeGreaterThan(20)
  expect(words.filter((word) => !placeWords.has(word))).toEqual([])
})
