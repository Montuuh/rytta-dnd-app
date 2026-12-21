import { describe, expect, it } from 'vitest'
import { MAX_INVITE_ADDRESSES, parseInviteAddresses } from './invite-addresses'

describe('parseInviteAddresses', () => {
  it('splits on commas, semicolons, spaces and new lines, lower-cased and without repeats', () => {
    expect(
      parseInviteAddresses(
        ' Lucia@Example.com, ivan@example.com;\nmarta@example.com  ivan@example.com ',
      ),
    ).toEqual({
      ok: true,
      addresses: ['lucia@example.com', 'ivan@example.com', 'marta@example.com'],
    })
  })

  it('asks for at least one address', () => {
    expect(parseInviteAddresses('')).toEqual({ ok: false, reason: 'empty' })
    expect(parseInviteAddresses(' ,\n ; ')).toEqual({ ok: false, reason: 'empty' })
  })

  it('names every malformed entry instead of dropping it', () => {
    expect(parseInviteAddresses('lucia@example.com ivan.example.com marta@')).toEqual({
      ok: false,
      reason: 'invalid',
      invalid: ['ivan.example.com', 'marta@'],
    })
  })

  it('takes at most ten different addresses', () => {
    const ten = Array.from({ length: MAX_INVITE_ADDRESSES }, (_, n) => `p${n}@example.com`)
    expect(parseInviteAddresses(ten.join(','))).toEqual({ ok: true, addresses: ten })
    expect(parseInviteAddresses([...ten, 'p0@example.com'].join(' '))).toMatchObject({ ok: true })
    expect(parseInviteAddresses([...ten, 'extra@example.com'].join(' '))).toEqual({
      ok: false,
      reason: 'too-many',
      count: 11,
    })
  })

  it('reports malformed entries before the count', () => {
    const many = Array.from({ length: 12 }, (_, n) => `p${n}@example.com`)
    expect(parseInviteAddresses([...many, 'nope'].join(' '))).toMatchObject({ reason: 'invalid' })
  })
})
