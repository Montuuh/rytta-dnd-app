import { describe, expect, it } from 'vitest'
import { tableMayLook } from './shared-view'

describe('a screen the table may be looking at', () => {
  it.each(['/campaign/a/combat', '/campaign/a/combat/b', '/campaign/a/combat/b/table'])(
    'keeps what is for some behind its line on %s',
    (path) => {
      expect(tableMayLook(path, false)).toBe(true)
      expect(tableMayLook(path, true)).toBe(false)
    },
  )
  it.each(['/', '/campaign/a', '/campaign/a/party', '/campaign/a/tabletop', '/library/combat'])(
    'is not %s',
    (path) => expect(tableMayLook(path, false)).toBe(false),
  )
})
