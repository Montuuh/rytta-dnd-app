import { describe, expect, it } from 'vitest'
import { appPath, staysOn } from './notice-path'

const id = '20000000-0000-4000-8000-000000000001'
const base = `/campaign/${id}`

describe('the address of a notice', () => {
  it.each([
    base,
    `${base}/party`,
    `${base}/combat`,
    `${base}/tabletop`,
    `${base}/inventory`,
    `${base}/inventory?character=${id}`,
    `${base}/inventory?view=stash`,
  ])('opens %s', (path) => expect(appPath(path)).toBe(path))

  it.each([
    'https://evil.test/',
    '//evil.test/campaign',
    `//evil.test${base}/combat`,
    `https://evil.test${base}/combat`,
    `${base}/combat/`,
    `${base}/combat?next=//evil.test`,
    `${base}/party?character=${id}`,
    `${base}/inventory?character=x`,
    `${base}/inventory?character=${id}&do=x`,
    `${base}/inventory?view=`,
    `${base}/inventory?view=equipment`,
    `${base}/inventory?view=stash&do=x`,
    `${base}/inventory?character=${id}&view=stash`,
    `${base}/party?view=stash`,
    `${base}/../../admin`,
    `${base}/members`,
    `${base}/combat\n`,
    `${base}#x`,
    '/campaign/abc/combat',
    '/admin',
    'javascript:alert(1)',
    '',
    null,
    undefined,
    7,
    { path: base },
    [base],
  ])('anything else is the start: %j', (path) => expect(appPath(path)).toBe('/'))

  it('an address that ends in /* is itself and everything under it', () => {
    const campaign = [`${base}/*`]
    for (const here of [base, `${base}/`, `${base}/party`, `${base}/tabletop-table`])
      expect(staysOn(here, campaign), here).toBe(true)
    for (const here of ['/', '/campaign', `${base}0`, `${base}0/party`])
      expect(staysOn(here, campaign), here).toBe(false)
  })

  it('a fight and a map are the section with their own page; the rest are one page', () => {
    const turn = [`${base}/combat`, `${base}/tabletop`]
    expect(staysOn(`${base}/combat`, turn)).toBe(true)
    expect(staysOn(`${base}/combat/one`, turn)).toBe(true)
    expect(staysOn(`${base}/tabletop/one/`, turn)).toBe(true)
    expect(staysOn(`${base}/tabletop-table`, turn)).toBe(false)
    expect(staysOn(`${base}/party`, turn)).toBe(false)
    expect(staysOn(`${base}/`, [base])).toBe(true)
    expect(staysOn(`${base}/session`, [base])).toBe(false)
    expect(staysOn(`${base}/party/${id}`, [`${base}/party`])).toBe(false)
    expect(staysOn(base, 'x')).toBe(false)
    expect(staysOn(base, [7])).toBe(false)
  })
})
