import { describe, expect, it } from 'vitest'
import {
  buildMessage,
  encodeMessage,
  topicFor,
} from '../../supabase/functions/_shared/push/message.ts'
import { cleanName, composeText } from '../../supabase/functions/_shared/push/texts.ts'
import { appPath, staysOn } from '../../src/features/push/domain/notice-path.ts'
import type { Claimed, Facts, Language } from '../../supabase/functions/_shared/push/types.ts'

// RYT-264 (plan 2.5): the words of every notice in both languages, computed from the facts and the
// clock of the moment of sending, in the session's zone. Invented names only.
const campaignId = '0b6a3c1e-8f4d-4a8e-9a51-1c2d3e4f5a6b'
const characterId = '7d1c2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f'
const madrid = 'Europe/Madrid'
const bogota = 'America/Bogota'
/** Thursday 7 January 2027, 19:00 in Madrid. */
const thursday = '2027-01-07T18:00:00Z'

function claim(
  facts: Facts,
  language: Language,
  extra: { several?: boolean; name?: string; endpoint?: string } = {},
): Claimed {
  return {
    id: 'a1',
    endpoint: extra.endpoint ?? 'https://fcm.googleapis.com/fcm/send/abc',
    p256dh: 'x',
    auth: 'y',
    language,
    kind: facts.kind,
    campaign: {
      id: campaignId,
      name: extra.name ?? 'La Puerta de Sal',
      several: extra.several ?? false,
    },
    facts,
    ttl: 300,
  }
}
const text = (facts: Facts, language: Language, now: string, extra = {}) =>
  composeText(claim(facts, language, extra), Date.parse(now))
/** The eve in Madrid, 18:00 local. */
const eve = '2027-01-06T17:00:00Z'

describe('names', () => {
  it('removes control and bidirectional characters, folds lines and cuts at 40 characters', () => {
    expect(cleanName('Br\u202Euna\u0000\u2066x\u2069\u200F')).toBe('Brunax')
    expect(cleanName('  Sael\n\tIlse  ')).toBe('Sael Ilse')
    expect(cleanName('\u202E\u202D')).toBe('')
    expect(cleanName(42)).toBe('')
    expect(cleanName('a'.repeat(40))).toBe('a'.repeat(40))
    expect(cleanName('a'.repeat(41))).toBe(`${'a'.repeat(39)}…`)
    expect(Array.from(cleanName('😀'.repeat(60)))).toHaveLength(40)
    expect(cleanName('😀'.repeat(60)).endsWith('😀…')).toBe(true)
    expect(cleanName('\ud800 lone')).toBe('lone')
  })

  it('strips every character that is not drawn, written by code point', () => {
    const at = (...points: number[]) => String.fromCodePoint(...points)
    const invisible = [
      0x00ad, // soft hyphen
      0x034f, // combining grapheme joiner
      0x115f, // Hangul choseong filler
      0x1160, // Hangul jungseong filler
      0x180b, // Mongolian free variation selector
      0x200b, // zero width space
      0x2060, // word joiner
      0x206a, // inhibit symmetric swapping
      0x206f, // nominal digit shapes
      0x3164, // Hangul filler
      0xfeff, // byte-order mark
      0xffa0, // halfwidth Hangul filler
      0xe0001, // language tag
      0xe0020, // tag space
      0xe007f, // cancel tag
      0xe0100, // variation selector 17
    ]
    for (const point of invisible) {
      expect(cleanName(`Br${at(point)}una`), point.toString(16)).toBe('Bruna')
      expect(cleanName(at(point, point)), point.toString(16)).toBe('')
    }
    // a name that is only invisible is unnamed, also with spaces, joiners and a blank braille cell
    expect(cleanName(`${at(0x3164)} ${at(0x00ad)}`)).toBe('')
    expect(cleanName(at(0x200d, 0xfe0f, 0x2800, 0x20))).toBe('')
    // emoji keep what they need: the joiner, the variation selector and the keycap
    const family = at(0x1f469, 0x200d, 0x1f467)
    expect(cleanName(family)).toBe(family)
    const heart = at(0x2764, 0xfe0f)
    expect(cleanName(`Ilse ${heart}`)).toBe(`Ilse ${heart}`)
    expect(cleanName(at(0x31, 0xfe0f, 0x20e3))).toBe(at(0x31, 0xfe0f, 0x20e3))
    // and a name that ends up empty counts as nobody in the lists of the DM's notice
    const unnamed = at(0x3164, 0x206a)
    const out = text(
      { kind: 'dropped_out', name: unnamed, left: ['Bruna', unnamed], more: 0 },
      'es',
      eve,
    )
    expect(out).toEqual({ title: 'Alguien al final no viene', body: 'Quedan Bruna y 1 más' })
    expect(text({ kind: 'turn', character: unnamed, module: 'combat' }, 'es', eve).title).toBe(
      'Te toca',
    )
  })

  it('a hostile name cannot reorder the line or break out of the text', () => {
    const facts: Facts = { kind: 'turn', character: 'Bruna\u202E\ncba', module: 'combat' }
    expect(text(facts, 'es', eve).title).toBe('Te toca, Bruna cba')
    const camp = text(facts, 'es', eve, { name: '\u202EPuerta\u2066' })
    expect(camp.body).toBe('Puerta')
  })
})

describe('turn, loot and requests', () => {
  const turn: Facts = { kind: 'turn', character: 'Bruna', module: 'combat' }
  it.each([
    ['es', 'Te toca, Bruna'],
    ['en', 'Your turn, Bruna'],
  ] as const)('turn in %s', (language, title) => {
    expect(text(turn, language, eve)).toEqual({ title, body: 'La Puerta de Sal' })
  })

  it('has the name of the campaign as its body already, several campaigns or not', () => {
    expect(text(turn, 'es', eve, { several: true }).body).toBe('La Puerta de Sal')
  })

  it('loot says "botín", whatever it was, and a request names nobody', () => {
    const gift: Facts = { kind: 'gift', character_id: characterId }
    expect(text(gift, 'es', eve)).toEqual({ title: 'Tienes botín nuevo', body: 'La Puerta de Sal' })
    expect(text(gift, 'en', eve)).toEqual({ title: 'You have new loot', body: 'La Puerta de Sal' })
    // RYT-265: for the group's stash, neither the thing nor the amount.
    const stash: Facts = { kind: 'gift', character_id: null, stash: true }
    expect(text(stash, 'es', eve)).toEqual({
      title: 'Hay botín en el alijo',
      body: 'La Puerta de Sal',
    })
    expect(text(stash, 'en', eve)).toEqual({
      title: 'There is loot in the stash',
      body: 'La Puerta de Sal',
    })
    // RYT-293: what was found out is read inside, not on a phone that anybody sees.
    const reveal: Facts = { kind: 'gift', character_id: characterId, reveal: true }
    expect(text(reveal, 'es', eve)).toEqual({
      title: 'Has averiguado qué es un objeto',
      body: 'La Puerta de Sal',
    })
    expect(text(reveal, 'en', eve).title).toBe('You found out what an item is')
    expect(text({ kind: 'join' }, 'es', eve)).toEqual({
      title: 'Alguien quiere unirse',
      body: 'La Puerta de Sal',
    })
    expect(text({ kind: 'join' }, 'en', eve)).toEqual({
      title: 'Someone wants to join',
      body: 'La Puerta de Sal',
    })
  })
})

describe('something the DM shows (RYT-266)', () => {
  const shown: Facts = { kind: 'shown', by: 'Olga' }
  const nameless: Facts = { kind: 'shown', by: null }
  it('names who shows it and the campaign, never what it is nor that it is for one', () => {
    expect(text(shown, 'es', eve)).toEqual({
      title: 'Olga te enseña algo',
      body: 'La Puerta de Sal',
    })
    expect(text(shown, 'en', eve)).toEqual({
      title: 'Olga is showing you something',
      body: 'La Puerta de Sal',
    })
  })

  it('says the DM for whoever has no username, or one that draws nothing', () => {
    for (const facts of [nameless, { kind: 'shown', by: '\u3164' } as Facts]) {
      expect(text(facts, 'es', eve).title).toBe('El DM te enseña algo')
      expect(text(facts, 'en', eve).title).toBe('The DM is showing you something')
    }
  })

  it('has the campaign as its body already, and cleans the name it prints', () => {
    expect(text(shown, 'es', eve, { several: true }).body).toBe('La Puerta de Sal')
    expect(text({ kind: 'shown', by: 'Ol\u202Ega\n' }, 'es', eve).title).toBe('Olga te enseña algo')
  })

  it('opens the group and leaves whoever is already in the campaign where they are', () => {
    const base = `/campaign/${campaignId}`
    const message = buildMessage(claim(shown, 'es'), Date.parse(eve))
    expect(message).toMatchObject({
      path: `${base}/party`,
      stay: [`${base}/*`],
      tag: `shown:${campaignId}`,
      renotify: true,
    })
    expect(appPath(message.path)).toBe(message.path)
    for (const here of [base, `${base}/party`, `${base}/inventory`, `${base}/combat/one`])
      expect(staysOn(here, message.stay), here).toBe(true)
    for (const here of ['/', '/library', `/campaign/${characterId}/party`, `${base}x`])
      expect(staysOn(here, message.stay), here).toBe(false)
  })
})

describe('the next session', () => {
  const next = (
    change: 'new' | 'day' | 'hour' | 'place' | 'removed',
    at = thursday,
    dm = false,
  ): Facts => ({
    kind: 'next',
    change,
    starts_at: at,
    time_zone: madrid,
    dm,
  })

  it('a new date and a new day ask a Player, and only tell a DM', () => {
    expect(text(next('new'), 'es', eve)).toEqual({
      title: 'Ya hay fecha',
      body: 'Jueves 7 de enero, 19:00. ¿Vienes?',
    })
    expect(text(next('new'), 'en', eve)).toEqual({
      title: 'We have a date',
      body: 'Thursday, January 7, 7:00 PM. Are you coming?',
    })
    expect(text(next('day', '2027-01-08T18:00:00Z'), 'es', eve)).toEqual({
      title: 'Cambia de día',
      body: 'Viernes 8 de enero, 19:00. ¿Vienes?',
    })
    expect(text(next('day', '2027-01-08T18:00:00Z'), 'en', eve)).toEqual({
      title: 'New day',
      body: 'Friday, January 8, 7:00 PM. Are you coming?',
    })
    expect(text(next('new', thursday, true), 'es', eve).body).toBe('Jueves 7 de enero, 19:00')
    expect(text(next('day', thursday, true), 'en', eve).body).toBe('Thursday, January 7, 7:00 PM')
  })

  it('a place changed says the date and never the place', () => {
    expect(text(next('place'), 'es', eve)).toEqual({
      title: 'Cambia el sitio',
      body: 'Jueves 7 de enero, 19:00',
    })
    expect(text(next('place'), 'en', eve)).toEqual({
      title: 'New place',
      body: 'Thursday, January 7, 7:00 PM',
    })
  })

  it('a date removed names the day and the campaign', () => {
    expect(text(next('removed'), 'es', eve)).toEqual({
      title: 'Ya no jugamos el jueves 7',
      body: 'La Puerta de Sal',
    })
    expect(text(next('removed'), 'en', eve)).toEqual({
      title: 'No game on Thursday, January 7',
      body: 'La Puerta de Sal',
    })
  })

  it('an hour changed says today and tomorrow by the clock of sending', () => {
    const half = '2027-01-07T18:30:00Z'
    const hour = next('hour', half)
    // five days ahead, the day before, the same day (the clock is Madrid's, not UTC's)
    expect(text(hour, 'es', '2027-01-02T10:00:00Z')).toEqual({
      title: 'Cambia la hora',
      body: 'El jueves 7 jugamos a las 19:30',
    })
    expect(text(hour, 'es', '2027-01-06T10:00:00Z').body).toBe('Mañana jugamos a las 19:30')
    expect(text(hour, 'es', '2027-01-07T08:00:00Z').body).toBe('Hoy jugamos a las 19:30')
    expect(text(hour, 'en', '2027-01-02T10:00:00Z')).toEqual({
      title: 'New time',
      body: 'We play on Thursday, January 7 at 7:30 PM',
    })
    expect(text(hour, 'en', '2027-01-06T10:00:00Z').body).toBe('We play tomorrow at 7:30 PM')
    expect(text(hour, 'en', '2027-01-07T08:00:00Z').body).toBe('We play today at 7:30 PM')
    // 23:30 in Madrid on the eve is still the eve; half an hour later it is the day itself
    expect(text(hour, 'es', '2027-01-06T22:30:00Z').body).toBe('Mañana jugamos a las 19:30')
    // just after midnight in Madrid it is the day itself
    expect(text(hour, 'es', '2027-01-06T23:30:00Z').body).toBe('Hoy jugamos a las 19:30')
  })

  it('one o\'clock is "a la 1:00" and midnight and noon read in 12 hours', () => {
    const night = next('hour', '2027-01-08T00:00:00Z')
    expect(text(night, 'es', '2027-01-02T10:00:00Z').body).toBe('El viernes 8 jugamos a la 1:00')
    expect(text(night, 'en', '2027-01-02T10:00:00Z').body).toBe(
      'We play on Friday, January 8 at 1:00 AM',
    )
    expect(text(next('hour', '2027-01-07T11:00:00Z'), 'en', '2027-01-02T10:00:00Z').body).toBe(
      'We play on Thursday, January 7 at 12:00 PM',
    )
    expect(text(next('hour', '2027-01-07T23:15:00Z'), 'en', '2027-01-02T10:00:00Z').body).toBe(
      'We play on Friday, January 8 at 12:15 AM',
    )
    expect(text(next('hour', '2027-01-07T12:05:00Z'), 'es', '2027-01-02T10:00:00Z').body).toBe(
      'El jueves 7 jugamos a las 13:05',
    )
  })

  it("reads the date in the session's zone, not in UTC or the reader's", () => {
    // 19:00 in Bogota is already the next day in UTC
    const there: Facts = {
      ...next('new'),
      starts_at: '2027-01-08T00:00:00Z',
      time_zone: bogota,
    } as Facts
    expect(text(there, 'es', eve).body).toBe('Jueves 7 de enero, 19:00. ¿Vienes?')
    expect(text({ ...there, time_zone: madrid } as Facts, 'es', eve).body).toBe(
      'Viernes 8 de enero, 1:00. ¿Vienes?',
    )
    // "today" is the session's day: 17:00 in Bogota, while UTC is still before the session's UTC date
    const hour = { ...there, change: 'hour' } as Facts
    expect(text(hour, 'es', '2027-01-07T22:00:00Z').body).toBe('Hoy jugamos a las 19:00')
    expect(text(hour, 'es', '2027-01-06T22:00:00Z').body).toBe('Mañana jugamos a las 19:00')
  })

  it('adds the campaign to the body for people in several, and only where it is missing', () => {
    expect(text(next('new'), 'es', eve, { several: true }).body).toBe(
      'Jueves 7 de enero, 19:00. ¿Vienes? · La Puerta de Sal',
    )
    expect(text(next('place'), 'en', eve, { several: true }).body).toBe(
      'Thursday, January 7, 7:00 PM · La Puerta de Sal',
    )
    expect(text(next('removed'), 'es', eve, { several: true }).body).toBe('La Puerta de Sal')
    expect(text(next('hour'), 'es', '2027-01-02T10:00:00Z', { several: true }).body).toMatch(
      / · La Puerta de Sal$/,
    )
  })
})

describe('reminders', () => {
  const going: Facts = { kind: 'remind_going', starts_at: thursday, time_zone: madrid }
  const asking: Facts = { kind: 'remind_unanswered', starts_at: thursday, time_zone: madrid }

  it('the eve says tomorrow and the day itself says today, as of the sending', () => {
    expect(text(going, 'es', eve)).toEqual({
      title: 'Mañana jugamos',
      body: 'Jueves 7 de enero, 19:00',
    })
    expect(text(going, 'en', eve)).toEqual({
      title: 'We play tomorrow',
      body: 'Thursday, January 7, 7:00 PM',
    })
    expect(text(going, 'es', '2027-01-07T08:00:00Z').title).toBe('Hoy jugamos')
    expect(text(going, 'en', '2027-01-07T08:00:00Z').title).toBe('We play today')
    expect(text(going, 'es', '2027-01-02T08:00:00Z').title).toBe('Jugamos el jueves 7')
    expect(text(going, 'en', '2027-01-02T08:00:00Z').title).toBe('We play on Thursday, January 7')
  })

  it('who has not answered is asked by the weekday, then tomorrow or today if it was held back', () => {
    const twoDays = '2027-01-05T17:00:00Z'
    expect(text(asking, 'es', twoDays)).toEqual({
      title: '¿Vienes el jueves?',
      body: 'Jugamos a las 19:00 y falta tu respuesta',
    })
    expect(text(asking, 'en', twoDays)).toEqual({
      title: 'Are you coming on Thursday?',
      body: 'We play at 7:00 PM and your answer is missing',
    })
    expect(text(asking, 'es', eve).title).toBe('¿Vienes mañana?')
    expect(text(asking, 'en', '2027-01-07T08:00:00Z').title).toBe('Are you coming today?')
    expect(text(asking, 'es', twoDays, { several: true }).body).toBe(
      'Jugamos a las 19:00 y falta tu respuesta · La Puerta de Sal',
    )
  })
})

describe("the DM's notices", () => {
  const answered = (going: number, total: number): Facts => ({
    kind: 'all_answered',
    going,
    total,
    starts_at: thursday,
    time_zone: madrid,
  })

  it('everybody is coming, with the number in words from two to eight', () => {
    expect(text(answered(4, 4), 'es', eve)).toEqual({
      title: 'Ya han contestado todos',
      body: 'Vienen los cuatro el jueves 7',
    })
    expect(text(answered(4, 4), 'en', eve)).toEqual({
      title: 'Everyone has answered',
      body: 'All four are coming on Thursday, January 7',
    })
    const words = ['dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho']
    words.forEach((word, at) =>
      expect(text(answered(at + 2, at + 2), 'es', eve).body).toBe(`Vienen los ${word} el jueves 7`),
    )
    expect(text(answered(9, 9), 'es', eve).body).toBe('Vienen todos el jueves 7')
    expect(text(answered(9, 9), 'en', eve).body).toBe('Everyone is coming on Thursday, January 7')
  })

  it('some are, one is, nobody is', () => {
    expect(text(answered(3, 4), 'es', eve).body).toBe('Vienen 3 de 4 el jueves 7')
    expect(text(answered(3, 4), 'en', eve).body).toBe('3 of 4 are coming on Thursday, January 7')
    expect(text(answered(1, 4), 'es', eve).body).toBe('Viene 1 de 4 el jueves 7')
    expect(text(answered(1, 4), 'en', eve).body).toBe('1 of 4 is coming on Thursday, January 7')
    expect(text(answered(0, 4), 'es', eve).body).toBe('No viene nadie el jueves 7')
    expect(text(answered(0, 4), 'en', eve).body).toBe('Nobody is coming on Thursday, January 7')
  })

  it('a table of one Player is told in the singular', () => {
    expect(text(answered(1, 1), 'es', eve)).toEqual({
      title: 'Ya ha contestado',
      body: 'Viene el jueves 7',
    })
    expect(text(answered(0, 1), 'es', eve).body).toBe('No viene el jueves 7')
    expect(text(answered(1, 1), 'en', eve).body).toBe('Coming on Thursday, January 7')
  })

  it("the campaign's name is added only for a DM of several", () => {
    expect(text(answered(2, 2), 'es', eve, { several: true }).body).toBe(
      'Vienen los dos el jueves 7 · La Puerta de Sal',
    )
  })

  const dropped = (left: string[], more = 0, name = 'Sael'): Facts => ({
    kind: 'dropped_out',
    name,
    left,
    more,
  })
  it('says who is left: some, one, nobody, and more than five', () => {
    expect(text(dropped(['Bruna', 'Ilse', 'Tomás']), 'es', eve)).toEqual({
      title: 'Sael al final no viene',
      body: 'Quedan Bruna, Ilse y Tomás',
    })
    expect(text(dropped(['Bruna', 'Ilse', 'Tomás']), 'en', eve)).toEqual({
      title: "Sael can't make it after all",
      body: 'Still coming: Bruna, Ilse and Tomás',
    })
    expect(text(dropped(['Bruna', 'Ilse']), 'es', eve).body).toBe('Quedan Bruna y Ilse')
    expect(text(dropped(['Bruna']), 'es', eve).body).toBe('Queda Bruna')
    expect(text(dropped(['Bruna']), 'en', eve).body).toBe('Still coming: Bruna')
    expect(text(dropped([]), 'es', eve).body).toBe('No queda nadie')
    expect(text(dropped([]), 'en', eve).body).toBe('Nobody is left')
    expect(text(dropped(['A', 'B', 'C', 'D', 'E'], 2), 'es', eve).body).toBe(
      'Quedan A, B, C, D, E y 2 más',
    )
    expect(text(dropped(['A', 'B', 'C', 'D', 'E'], 2), 'en', eve).body).toBe(
      'Still coming: A, B, C, D, E and 2 more',
    )
    // names beyond five are counted, not listed
    expect(text(dropped(['A', 'B', 'C', 'D', 'E', 'F', 'G']), 'es', eve).body).toBe(
      'Quedan A, B, C, D, E y 2 más',
    )
  })

  it('counts somebody without a name and never prints an empty one', () => {
    expect(text(dropped(['Bruna', ''], 0), 'es', eve).body).toBe('Quedan Bruna y 1 más')
    expect(text(dropped(['Bruna', '', '\u202E'], 1), 'en', eve).body).toBe(
      'Still coming: Bruna and 3 more',
    )
    expect(text(dropped([], 1), 'es', eve).body).toBe('Queda 1 persona')
    expect(text(dropped([''], 0), 'es', eve).body).toBe('Queda 1 persona')
    expect(text(dropped([], 3), 'es', eve).body).toBe('Quedan 3 personas')
    expect(text(dropped([], 1), 'en', eve).body).toBe('Still coming: 1 person')
    expect(text(dropped([], 3), 'en', eve).body).toBe('Still coming: 3 people')
    expect(text(dropped(['', ''], 0), 'es', eve).body).toBe('Quedan 2 personas')
    // an empty name of the person who drops, of a character or of a campaign
    expect(text(dropped(['Bruna'], 0, ''), 'en', eve).title).toBe("Someone can't make it after all")
    expect(text({ kind: 'turn', character: '', module: 'combat' }, 'es', eve).title).toBe('Te toca')
    expect(text({ kind: 'turn', character: '', module: 'combat' }, 'en', eve).title).toBe(
      'Your turn',
    )
    expect(text({ kind: 'gift', character_id: characterId }, 'es', eve, { name: '' }).body).toBe('')
    expect(
      text({ kind: 'dropped_out', name: 'Sael', left: ['Ilse'], more: 0 }, 'es', eve, {
        name: '',
        several: true,
      }).body,
    ).toBe('Queda Ilse')
  })

  it('cleans the names it prints, and a name that is gone reads as someone', () => {
    const out = text(dropped(['Bru\u202Ena', 'x'.repeat(60)], 0, '\u202E\u2066'), 'en', eve)
    expect(out.title).toBe("Someone can't make it after all")
    expect(out.body).toBe(`Still coming: Bruna and ${'x'.repeat(39)}…`)
    expect(text(dropped([], 0, ''), 'es', eve).title).toBe('Alguien al final no viene')
  })
})

describe('what cannot be read', () => {
  it('throws for a zone or a moment that does not exist, so the notice is not sent with a wrong hour', () => {
    const base = { kind: 'next', change: 'new', dm: false } as const
    expect(() =>
      text({ ...base, starts_at: thursday, time_zone: 'Mars/Olympus' }, 'es', eve),
    ).toThrow()
    expect(() => text({ ...base, starts_at: 'soon', time_zone: madrid }, 'es', eve)).toThrow()
    expect(() =>
      text(
        { kind: 'all_answered', going: 0, total: 0, starts_at: thursday, time_zone: madrid },
        'es',
        eve,
      ),
    ).toThrow()
  })
})

describe('the message', () => {
  const read = (facts: Facts, language: Language = 'es', extra = {}) =>
    buildMessage(claim(facts, language, extra), Date.parse(eve))

  it('opens the right screen, with the route made from ids', () => {
    const base = `/campaign/${campaignId}`
    expect(read({ kind: 'turn', character: 'Bruna', module: 'combat' })).toMatchObject({
      v: 1,
      path: `${base}/combat`,
      stay: [`${base}/combat`, `${base}/tabletop`],
      lang: 'es',
      tag: `turn:${campaignId}`,
      renotify: true,
      always: false,
    })
    expect(read({ kind: 'turn', character: 'Bruna', module: 'tabletop' }).path).toBe(
      `${base}/tabletop`,
    )
    expect(read({ kind: 'gift', character_id: characterId })).toMatchObject({
      path: `${base}/inventory?character=${characterId}`,
      tag: `gift:${campaignId}`,
      renotify: false,
    })
    expect(read({ kind: 'gift', character_id: '../../x?y' }).path).toBe(`${base}/inventory`)
    // RYT-265: the stash is the group's; the page and the worker know the address.
    const stash = read({ kind: 'gift', character_id: null, stash: true })
    expect(stash).toMatchObject({ path: `${base}/inventory?view=stash`, tag: `gift:${campaignId}` })
    expect(appPath(stash.path)).toBe(stash.path)
    expect(read({ kind: 'join' }).path).toBe(base)
    const next = (dm: boolean): Facts => ({
      kind: 'next',
      change: 'new',
      starts_at: thursday,
      time_zone: madrid,
      dm,
    })
    expect(read(next(false)).path).toBe(`${base}/party`)
    expect(read(next(true)).path).toBe(base)
    expect(read({ kind: 'remind_going', starts_at: thursday, time_zone: madrid })).toMatchObject({
      path: `${base}/party`,
      tag: `next:${campaignId}`,
    })
    expect(read({ kind: 'dropped_out', name: 'Sael', left: [], more: 0 })).toMatchObject({
      path: base,
      tag: `answers:${campaignId}`,
    })
  })

  it('refuses a campaign that is not an id, and tells Apple to always show', () => {
    expect(() =>
      buildMessage(
        { ...claim({ kind: 'join' }, 'es'), campaign: { id: '../x', name: 'a', several: false } },
        0,
      ),
    ).toThrow()
    const apple = read({ kind: 'join' }, 'es', { endpoint: 'https://web.push.apple.com/abc' })
    expect(apple.always).toBe(true)
    expect(read({ kind: 'join' }, 'en').lang).toBe('en')
  })

  it('stays under a kilobyte, however long the names are', () => {
    const left = Array.from({ length: 5 }, () => '😀'.repeat(60))
    const message = read({ kind: 'dropped_out', name: '😀'.repeat(60), left, more: 90 })
    const bytes = encodeMessage(message)
    expect(bytes.length).toBeLessThanOrEqual(1000)
    expect(JSON.parse(new TextDecoder().decode(bytes))).toMatchObject({ v: 1, tag: message.tag })
    const small = encodeMessage(read({ kind: 'join' }))
    expect(JSON.parse(new TextDecoder().decode(small)).title).toBe('Alguien quiere unirse')
  })

  it('a topic is 32 URL-safe characters that the same tag always gives', async () => {
    const here = 'https://fcm.googleapis.com/fcm/send/one'
    const topic = await topicFor(`turn:${campaignId}`, here)
    expect(topic).toMatch(/^[A-Za-z0-9_-]{32}$/)
    expect(await topicFor(`turn:${campaignId}`, here)).toBe(topic)
    expect(await topicFor(`gift:${campaignId}`, here)).not.toBe(topic)
  })

  it('differs for each device of one table, so a push service cannot tell who plays together', async () => {
    const tag = `turn:${campaignId}`
    const topics = await Promise.all(
      ['one', 'two', 'three'].map((name) =>
        topicFor(tag, `https://fcm.googleapis.com/fcm/send/${name}`),
      ),
    )
    expect(new Set(topics).size).toBe(3)
    // the tag the browser shows is the same for all of them
    expect(buildMessage(claim({ kind: 'join' }, 'es'), 0).tag).toBe(`join:${campaignId}`)
  })
})
