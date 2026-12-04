import { describe, expect, it } from 'vitest'
import bundle from '../../supabase/functions/_shared/ai/import-schema.json' with { type: 'json' }
import { makeAssistants } from '../../supabase/functions/_shared/ai/core.ts'
import {
  parseProseInput,
  prosePlan,
  proseResult,
  proseSource,
  proseSystem,
} from '../../supabase/functions/_shared/ai/chronicle.ts'

// RYT-218: the Forge turns a chapter drafted from live notes into a prose proposal.
const chapterId = '0b6a3c1e-8f4d-4a8e-9a51-1c2d3e4f5a6b'
const andy = '11111111-2222-4333-8444-555555555555'
const fact = '21111111-2222-4333-8444-555555555555'
const picture = '31111111-2222-4333-8444-555555555555'
const input = { purpose: 'chapter-prose', language: 'es', chapterId, revision: 2 }
const body = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { id: 'n1aaaaaa' },
      content: [
        { type: 'mention', attrs: { id: andy } },
        { type: 'text', text: ' sees the <tower>' },
      ],
    },
    { type: 'milestone', attrs: { id: 'n2aaaaaa', fact } },
    { type: 'picture', attrs: { id: 'n3aaaaaa', layout: 'full', pictures: [picture] } },
  ],
}
const context = {
  people: { [andy]: 'Andy' },
  facts: { [fact]: { person: 'Andy', body: 'Swears revenge' } },
  captions: { [picture]: 'The lighthouse' },
}

describe('chapter prose (RYT-218)', () => {
  it('accepts only a chapter id, a language and the revision the writer sees', () => {
    expect(parseProseInput(input)).toEqual({ language: 'es', chapterId, revision: 2 })
    for (const bad of [
      { ...input, purpose: 'proposal' },
      { ...input, language: 'fr' },
      { ...input, chapterId: 'chapter' },
      { ...input, revision: 0 },
      { ...input, revision: 1.5 },
      null,
    ])
      expect(() => parseProseInput(bad)).toThrow()
  })

  it('is a Forge request named chapter-prose, with no tools and a structured answer', () => {
    const plan = makeAssistants(bundle).forge!.plan(input)
    expect(plan).toMatchObject({
      tier: 'standard',
      kind: 'chapter-prose',
      target: 'campaign',
      language: 'es',
      tools: [],
      maxTurns: 1,
      system: proseSystem,
      chapter: { id: chapterId, revision: 2 },
    })
    expect(plan.schema).toBeDefined()
  })

  it('numbers the blocks, names the people and keeps markup out of the draft', () => {
    const source = proseSource(body, context)
    expect(source.blocks).toBe(3)
    expect(source.text).toContain(`@{${andy}} = Andy`)
    expect(source.text).toContain(
      `<block n="0" kind="paragraph">@{${andy}} sees the ‹tower></block>`,
    )
    expect(source.text).toContain('<block n="1" kind="milestone">Andy: Swears revenge</block>')
    expect(source.text).toContain('<block n="2" kind="picture">The lighthouse</block>')
    const plan = prosePlan(parseProseInput(input), source)
    expect((plan.content[0] as { text: string }).text).toMatch(/^Write in Spanish\./)
    expect(plan.maxOutputTokens).toBeGreaterThanOrEqual(2_000)
  })

  it('reads a proposal and refuses one with no prose or a malformed part', () => {
    const good = {
      parts: [
        { kind: 'paragraph', block: 0, text: `@{${andy}} saw the tower.` },
        { kind: 'keep', block: 1, text: '' },
        { kind: 'keep', block: 2, text: '' },
      ],
    }
    expect(proseResult(`Here: ${JSON.stringify(good)}`)).toEqual(good)
    expect(
      makeAssistants(bundle).forge!.result(JSON.stringify(good), {
        kind: 'chapter-prose',
      } as never),
    ).toEqual(good)
    for (const bad of [
      { parts: [] },
      { parts: [{ kind: 'keep', block: 1, text: '' }] },
      { parts: [{ kind: 'quote', block: 0, text: 'x' }] },
      { parts: [{ kind: 'paragraph', block: 0.5, text: 'x' }] },
      { nothing: true },
    ])
      expect(() => proseResult(JSON.stringify(bad))).toThrow()
  })
})
