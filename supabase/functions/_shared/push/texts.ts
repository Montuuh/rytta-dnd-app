// RYT-264 (ADR 079, plan section 2.5): the words of every notice, in both languages. Pure: the facts
// of a notice and the clock of the moment of sending come in, so "Hoy" and "Mañana" are true when the
// phone rings, also for a notice that waited out a silence. Dates and hours are always the session's,
// in the session's own zone, so the whole table reads the same line.

import type { Claimed, Facts, Language } from './types.ts'

export type Text = { title: string; body: string }

const NAME_LIMIT = 40
// Everything that is not drawn: controls, lone surrogates, every format character (soft hyphen,
// bidirectional marks and isolates, byte-order mark, tag characters) and every default-ignorable one
// (Hangul fillers, Mongolian selectors...). Emoji need the two joiners and the variation selectors
// FE00 to FE0F, so those stay.
const hidden = /[\p{Cc}\p{Cs}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu
const spacing = /[\t\n\r\v\f\u0085\u2028\u2029]/g
/** The joiners and variation selectors that emoji need. */
const isJoiner = (mark: string) => {
  const point = mark.codePointAt(0) ?? 0
  return point === 0x200c || point === 0x200d || (point >= 0xfe00 && point <= 0xfe0f)
}
// A name with nothing but these left is drawn as nothing: it counts as unnamed.
const isBlank = (mark: string) => /\s/u.test(mark) || mark === '\u2800' || isJoiner(mark)

/**
 * A name as the lock screen may show it: no control or bidirectional character, one line, at most
 * 40 characters (a cut one ends in an ellipsis). Null, numbers and the like read as empty.
 */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const flat = raw
    .replace(spacing, ' ')
    .replace(hidden, (mark) => (isJoiner(mark) ? mark : ''))
    .replace(/\s+/g, ' ')
    .trim()
  if (Array.from(flat).every(isBlank)) return ''
  const letters = Array.from(flat)
  return letters.length > NAME_LIMIT
    ? `${letters
        .slice(0, NAME_LIMIT - 1)
        .join('')
        .trimEnd()}…`
    : flat
}

const months = {
  es: [
    'enero',
    'febrero',
    'marzo',
    'abril',
    'mayo',
    'junio',
    'julio',
    'agosto',
    'septiembre',
    'octubre',
    'noviembre',
    'diciembre',
  ],
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
} as const
const weekdays = {
  es: ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
} as const
const numbers = {
  es: ['dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho'],
  en: ['two', 'three', 'four', 'five', 'six', 'seven', 'eight'],
} as const

type Wall = {
  weekday: number
  day: number
  month: number
  hour: number
  minute: number
  serial: number
}

/** What a clock on the wall of `zone` shows at `at`. A zone or a moment that does not exist throws. */
function wall(at: number, zone: string): Wall {
  if (!Number.isFinite(at)) throw new Error('bad_moment')
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(at)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((entry) => entry.type === type)?.value)
  const year = part('year')
  const month = part('month')
  const day = part('day')
  const serial = Date.UTC(year, month - 1, day)
  if (![year, month, day, part('hour'), part('minute')].every(Number.isFinite))
    throw new Error('bad_moment')
  return {
    weekday: new Date(serial).getUTCDay(),
    day,
    month,
    hour: part('hour') % 24,
    minute: part('minute'),
    serial: serial / 86_400_000,
  }
}

const minutes = (value: number) => String(value).padStart(2, '0')

function clock(w: Wall, lang: Language): string {
  if (lang === 'es') return `${w.hour}:${minutes(w.minute)}`
  const hour = w.hour % 12 === 0 ? 12 : w.hour % 12
  return `${hour}:${minutes(w.minute)} ${w.hour < 12 ? 'AM' : 'PM'}`
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/** "Jueves 7 de enero, 19:00" / "Thursday, January 7, 7:00 PM". */
function long(w: Wall, lang: Language): string {
  return lang === 'es'
    ? `${capital(weekdays.es[w.weekday]!)} ${w.day} de ${months.es[w.month - 1]}, ${clock(w, lang)}`
    : `${weekdays.en[w.weekday]}, ${months.en[w.month - 1]} ${w.day}, ${clock(w, lang)}`
}

/** "jueves 7" / "Thursday, January 7": after "el" or "on". */
function short(w: Wall, lang: Language): string {
  return lang === 'es'
    ? `${weekdays.es[w.weekday]} ${w.day}`
    : `${weekdays.en[w.weekday]}, ${months.en[w.month - 1]} ${w.day}`
}

/** "a las 19:30" / "at 7:30 PM". */
const at = (w: Wall, lang: Language) =>
  lang === 'es' ? `${w.hour === 1 ? 'a la' : 'a las'} ${clock(w, lang)}` : `at ${clock(w, lang)}`

function list(names: string[], more: number, lang: Language): string {
  const tail = more > 0 ? (lang === 'es' ? `${more} más` : `${more} more`) : null
  const items = tail ? [...names, tail] : names
  if (items.length <= 1) return items.join('')
  const last = items[items.length - 1]!
  return `${items.slice(0, -1).join(', ')} ${lang === 'es' ? 'y' : 'and'} ${last}`
}

type Context = { lang: Language; camp: string; several: boolean; now: number }

/** Bodies that carry no campaign name of their own get it, for who plays in more than one. */
const named = (body: string, c: Context) => (c.several && c.camp ? `${body} · ${c.camp}` : body)

function compose(facts: Facts, c: Context): Text {
  const es = c.lang === 'es'
  switch (facts.kind) {
    case 'turn': {
      const name = cleanName(facts.character)
      return {
        title: es
          ? name
            ? `Te toca, ${name}`
            : 'Te toca'
          : name
            ? `Your turn, ${name}`
            : 'Your turn',
        body: c.camp,
      }
    }
    case 'gift':
      // Neither says what it is nor how much: a lock screen is read by anybody.
      if (facts.reveal)
        return {
          title: es ? 'Has averiguado qué es un objeto' : 'You found out what an item is',
          body: c.camp,
        }
      if (facts.stash)
        return { title: es ? 'Hay botín en el alijo' : 'There is loot in the stash', body: c.camp }
      return { title: es ? 'Tienes botín nuevo' : 'You have new loot', body: c.camp }
    case 'join':
      return { title: es ? 'Alguien quiere unirse' : 'Someone wants to join', body: c.camp }
    case 'shown': {
      const name = cleanName(facts.by)
      return {
        title: es
          ? `${name || 'El DM'} te enseña algo`
          : `${name || 'The DM'} is showing you something`,
        body: c.camp,
      }
    }
    case 'next':
      return composeNext(facts, c)
    case 'remind_going': {
      const w = wall(Date.parse(facts.starts_at), facts.time_zone)
      const days = w.serial - wall(c.now, facts.time_zone).serial
      const title =
        days === 0
          ? es
            ? 'Hoy jugamos'
            : 'We play today'
          : days === 1
            ? es
              ? 'Mañana jugamos'
              : 'We play tomorrow'
            : es
              ? `Jugamos el ${short(w, c.lang)}`
              : `We play on ${short(w, c.lang)}`
      return { title, body: named(long(w, c.lang), c) }
    }
    case 'remind_unanswered': {
      const w = wall(Date.parse(facts.starts_at), facts.time_zone)
      const days = w.serial - wall(c.now, facts.time_zone).serial
      const when =
        days === 0
          ? es
            ? 'hoy'
            : 'today'
          : days === 1
            ? es
              ? 'mañana'
              : 'tomorrow'
            : es
              ? `el ${weekdays.es[w.weekday]}`
              : `on ${weekdays.en[w.weekday]}`
      return {
        title: es ? `¿Vienes ${when}?` : `Are you coming ${when}?`,
        body: named(
          es
            ? `Jugamos ${at(w, c.lang)} y falta tu respuesta`
            : `We play ${at(w, c.lang)} and your answer is missing`,
          c,
        ),
      }
    }
    case 'all_answered':
      return composeAnswers(facts, c)
    case 'dropped_out': {
      const name = cleanName(facts.name) || (es ? 'Alguien' : 'Someone')
      const raw = (Array.isArray(facts.left) ? facts.left : []).map(cleanName)
      const clean = raw.filter((entry) => entry !== '')
      // Somebody without a name is counted, never shown as an empty one.
      const more =
        Math.max(0, Math.trunc(Number(facts.more) || 0)) +
        (raw.length - clean.length) +
        Math.max(0, clean.length - 5)
      const names = clean.slice(0, 5)
      const rest = names.length + more
      const body =
        rest === 0
          ? es
            ? 'No queda nadie'
            : 'Nobody is left'
          : names.length === 0
            ? es
              ? more === 1
                ? 'Queda 1 persona'
                : `Quedan ${more} personas`
              : `Still coming: ${more} ${more === 1 ? 'person' : 'people'}`
            : es
              ? `${rest === 1 ? 'Queda' : 'Quedan'} ${list(names, more, c.lang)}`
              : `Still coming: ${list(names, more, c.lang)}`
      return {
        title: es ? `${name} al final no viene` : `${name} can't make it after all`,
        body: named(body, c),
      }
    }
  }
}

function composeNext(facts: Extract<Facts, { kind: 'next' }>, c: Context): Text {
  const es = c.lang === 'es'
  const w = wall(Date.parse(facts.starts_at), facts.time_zone)
  const ask = facts.dm ? '' : es ? '. ¿Vienes?' : '. Are you coming?'
  switch (facts.change) {
    case 'new':
      return {
        title: es ? 'Ya hay fecha' : 'We have a date',
        body: named(`${long(w, c.lang)}${ask}`, c),
      }
    case 'day':
      return {
        title: es ? 'Cambia de día' : 'New day',
        body: named(`${long(w, c.lang)}${ask}`, c),
      }
    case 'hour': {
      const days = w.serial - wall(c.now, facts.time_zone).serial
      const time = at(w, c.lang)
      const body =
        days === 0
          ? es
            ? `Hoy jugamos ${time}`
            : `We play today ${time}`
          : days === 1
            ? es
              ? `Mañana jugamos ${time}`
              : `We play tomorrow ${time}`
            : es
              ? `El ${short(w, c.lang)} jugamos ${time}`
              : `We play on ${short(w, c.lang)} ${time}`
      return { title: es ? 'Cambia la hora' : 'New time', body: named(body, c) }
    }
    case 'place':
      return { title: es ? 'Cambia el sitio' : 'New place', body: named(long(w, c.lang), c) }
    case 'removed':
      return {
        title: es ? `Ya no jugamos el ${short(w, c.lang)}` : `No game on ${short(w, c.lang)}`,
        body: c.camp,
      }
  }
}

function composeAnswers(facts: Extract<Facts, { kind: 'all_answered' }>, c: Context): Text {
  const es = c.lang === 'es'
  const w = wall(Date.parse(facts.starts_at), facts.time_zone)
  const total = Math.trunc(facts.total)
  const going = Math.min(Math.max(Math.trunc(facts.going), 0), total)
  if (!(total >= 1)) throw new Error('bad_counts')
  const day = short(w, c.lang)
  let body: string
  if (total === 1) {
    body =
      going === 1
        ? es
          ? `Viene el ${day}`
          : `Coming on ${day}`
        : es
          ? `No viene el ${day}`
          : `Not coming on ${day}`
  } else if (going === 0) {
    body = es ? `No viene nadie el ${day}` : `Nobody is coming on ${day}`
  } else if (going === total) {
    const word = total <= 8 ? numbers[c.lang][total - 2] : null
    body = es
      ? `Vienen ${word ? `los ${word}` : 'todos'} el ${day}`
      : `${word ? `All ${word}` : 'Everyone'} ${word ? 'are' : 'is'} coming on ${day}`
  } else if (going === 1) {
    body = es ? `Viene 1 de ${total} el ${day}` : `1 of ${total} is coming on ${day}`
  } else {
    body = es
      ? `Vienen ${going} de ${total} el ${day}`
      : `${going} of ${total} are coming on ${day}`
  }
  const title =
    total === 1
      ? es
        ? 'Ya ha contestado'
        : 'Your player has answered'
      : es
        ? 'Ya han contestado todos'
        : 'Everyone has answered'
  return { title, body: named(body, c) }
}

/** Title and body of a claimed notice, as of `now` (milliseconds). Throws on facts it cannot read. */
export function composeText(claimed: Claimed, now: number): Text {
  const lang: Language = claimed.language === 'en' ? 'en' : 'es'
  return compose(claimed.facts, {
    lang,
    camp: cleanName(claimed.campaign.name),
    several: claimed.campaign.several === true,
    now,
  })
}
