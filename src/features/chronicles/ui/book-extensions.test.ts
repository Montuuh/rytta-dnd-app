import { describe, expect, it } from 'vitest'
import { toBookDoc } from './book-extensions'

describe('toBookDoc', () => {
  it('keeps only the attributes the book stores', () => {
    const doc = toBookDoc({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { id: 'abcdef12', textAlign: 'left' },
          content: [
            { type: 'text', text: 'Hola ', marks: [{ type: 'bold', attrs: { x: 1 } }] },
            {
              type: 'mention',
              attrs: { id: '00000000-0000-4000-8000-000000000001', label: 'Vela' },
            },
          ],
        },
        {
          type: 'orderedList',
          attrs: { id: 'abcdef13', start: 1, type: null },
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'uno' }] }],
            },
          ],
        },
      ],
    })
    expect(doc).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { id: 'abcdef12' },
          content: [
            { type: 'text', text: 'Hola ', marks: [{ type: 'bold' }] },
            { type: 'mention', attrs: { id: '00000000-0000-4000-8000-000000000001' } },
          ],
        },
        {
          type: 'orderedList',
          attrs: { id: 'abcdef13', start: null, type: null },
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'uno' }] }],
            },
          ],
        },
      ],
    })
  })

  it('refuses nodes the book does not have', () => {
    expect(toBookDoc({ type: 'doc', content: [{ type: 'codeBlock', content: [] }] })).toBeNull()
    expect(
      toBookDoc({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link' }] }] },
        ],
      }),
    ).toBeNull()
  })
})
