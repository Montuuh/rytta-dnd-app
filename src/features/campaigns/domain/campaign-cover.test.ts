import { describe, expect, it } from 'vitest'
import { coverChangeSchema, createCoverRequest } from './campaign-cover'

const requests = () => {
  let n = 0
  return createCoverRequest(() => `id-${++n}`)
}

describe('RYT-262 cover request ids', () => {
  it('repeats the id when the same change is tried again', () => {
    const request = requests()
    expect(request.idFor('coast')).toBe('id-1')
    expect(request.idFor('coast')).toBe('id-1')
  })

  it('never replays an old answer: coast (reply lost), frost, coast again', () => {
    const request = requests()
    const lost = request.idFor('coast')
    request.idFor('frost')
    expect(request.idFor('coast')).not.toBe(lost)
  })

  it('gives a new id after a success, and tells null from a cover', () => {
    const request = requests()
    const first = request.idFor('coast')
    request.forget()
    expect(request.idFor('coast')).not.toBe(first)
    expect(request.idFor(null)).not.toBe(request.idFor('coast'))
  })
})

describe('RYT-262 the answer of a cover change', () => {
  it('keeps null apart from a cover and refuses anything else', () => {
    expect(coverChangeSchema.parse({ cover: 'frost', previous: null })).toEqual({
      cover: 'frost',
      previous: null,
    })
    expect(coverChangeSchema.safeParse({ cover: 'moon', previous: null }).success).toBe(false)
    expect(coverChangeSchema.safeParse({ cover: 'frost' }).success).toBe(false)
  })
})
