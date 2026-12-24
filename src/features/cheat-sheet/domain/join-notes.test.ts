import { describe, expect, it } from 'vitest'
import { caretAfter, joinNotes } from './join-notes'

const text = (...lines: string[]) => lines.join('\n')

describe('RYT-268 the paper written on two devices', () => {
  it('keeps the lines added on both sides, mine after', () => {
    expect(joinNotes('Odo', text('Odo', 'la barca'), text('Odo', 'el faro'))).toBe(
      text('Odo', 'el faro', 'la barca'),
    )
    expect(joinNotes('', 'la barca', 'el faro')).toBe(text('el faro', 'la barca'))
  })
  it('takes what only one side changed as that side left it', () => {
    const base = text('Odo', 'el faro', 'la barca')
    expect(joinNotes(base, text('Odo', 'el faro apagado', 'la barca'), base)).toBe(
      text('Odo', 'el faro apagado', 'la barca'),
    )
    // One line taken away there, another written here.
    expect(joinNotes(base, text(base, 'Bruna'), text('Odo', 'la barca'))).toBe(
      text('Odo', 'la barca', 'Bruna'),
    )
    expect(joinNotes(base, text('Odo el farero', 'el faro', 'la barca'), text(base, 'Ilse'))).toBe(
      text('Odo el farero', 'el faro', 'la barca', 'Ilse'),
    )
  })
  it('leaves both versions of a line that both changed', () => {
    expect(joinNotes(text('Odo', 'fin'), text('Odo miente', 'fin'), text('Odo calla', 'fin'))).toBe(
      text('Odo calla', 'Odo miente', 'fin'),
    )
  })
  it('tells apart what each side did to lines that lie together', () => {
    // One goes on with the last line while the other adds one under it.
    expect(joinNotes(text('Odo', 'Bru'), text('Odo', 'Bruna'), text('Odo', 'Bru', 'Sael'))).toBe(
      text('Odo', 'Bruna', 'Sael'),
    )
    expect(joinNotes('Bru', text('Bru', 'Sael'), 'Bruna')).toBe(text('Bruna', 'Sael'))
    expect(joinNotes('Bru', 'Bruna', text('Sael', 'Bru'))).toBe(text('Sael', 'Bruna'))
    // Each changed one of the two.
    expect(joinNotes(text('Bru', 'Sael'), text('Bru', 'Sael sabe'), text('Bruna', 'Sael'))).toBe(
      text('Bruna', 'Sael sabe'),
    )
  })
  it('does not lose a line that was changed here and taken away there, or the other way', () => {
    expect(joinNotes(text('Odo', 'fin'), text('Odo miente', 'fin'), 'fin')).toBe(
      text('Odo miente', 'fin'),
    )
    expect(joinNotes('Odo', '', 'Odo miente')).toBe('Odo miente')
  })
  it('writes once what both wrote the same', () => {
    expect(joinNotes('Odo', text('Odo', 'faro'), text('Odo', 'faro'))).toBe(text('Odo', 'faro'))
    expect(joinNotes('', text('Odo', 'faro', 'barca'), text('Odo', 'faro', 'Ilse'))).toBe(
      text('Odo', 'faro', 'Ilse', 'barca'),
    )
  })
  it('keeps blank lines and equal lines where they were', () => {
    const base = text('uno', '', 'dos', '', 'tres')
    expect(joinNotes(base, text(base, 'cuatro'), text('cero', base))).toBe(
      text('cero', base, 'cuatro'),
    )
  })
  it('keeps a line that was twice when each side took away another one', () => {
    expect(
      joinNotes(text('Odo', 'faro', 'Odo'), text('faro', 'Odo'), text('Odo', 'faro')),
    ).toContain('Odo')
  })
  it('loses no line, whatever both sides do', () => {
    let seed = 5
    const random = (below: number) => (seed = (seed * 16807) % 2147483647) % below
    for (let time = 0; time < 4000; time += 1) {
      const base = Array.from({ length: random(6) }, () => `b${random(4)}`)
      const change = (mark: string) => {
        const lines = [...base]
        for (let edits = random(4); edits > 0; edits -= 1)
          lines.splice(random(lines.length + 1), random(2), `${mark}${edits}`)
        return lines
      }
      const [mine, theirs] = [change('m'), change('t')]
      const joined = joinNotes(text(...base), text(...mine), text(...theirs)).split('\n')
      for (const line of [...mine, ...theirs].filter((one) => !one.startsWith('b')))
        expect(joined).toContain(line)
      for (const line of base.filter((one) => mine.includes(one) && theirs.includes(one)))
        expect(joined).toContain(line)
    }
  })
  it('joins the longest papers in a moment', () => {
    const lines = (mark: string) => Array.from({ length: 2000 }, (_, at) => mark + (at % 7))
    const started = performance.now()
    joinNotes('', text(...lines('')), text(...lines('')).slice(2))
    joinNotes('', text(...lines('a')), text(...lines('b')))
    expect(performance.now() - started).toBeLessThan(1500)
  })
})

describe('the caret, when the other device changes the text around it', () => {
  it('stays with its words', () => {
    const mine = text('Odo', 'la barca', 'fin')
    const caret = 'Odo\nla ba'.length
    expect(caretAfter(mine, text(mine, 'Ilse'), caret)).toBe(caret)
    expect(caretAfter(mine, text('faro', mine), caret)).toBe(caret + 5)
    // Changed above and below at once.
    expect(caretAfter(mine, text('faro', 'Odo', 'la barca', 'Ilse'), caret)).toBe(caret + 5)
    expect(caretAfter(mine, 'nada', caret)).toBe(4)
  })
})
