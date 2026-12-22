import {
  homebrewParagraphs,
  stripInline,
  type EntryBody,
  type FactKey,
  type GlossaryEntry,
  type HomebrewEntry,
} from '@/features/glossary'
import { formatGp } from '@/shared/lib/money'
import { isChecked, paragraphsOf } from './checked-spells'
import { spellEffect, type SpellEffect } from './spell'
import { line, type SearchText } from './text'
import type { SearchEntry } from './types'

export type AnswerFact = { label: SearchText; value: SearchText }
/** The best match, already readable. */
export type SearchAnswer = {
  label: SearchText
  headword: string
  text: SearchText | null
  facts: AnswerFact[]
  /** Lines of `text` to show, when it needs more than most. */
  lines?: number
  /** The rule's text has not loaded: only its name shows until it does. */
  partial: boolean
}
export type AnswerContext = {
  language: string
  /** Rule bodies in the reader's language, null until they load. */
  bodies: Readonly<Record<string, EntryBody>> | null
  /** The name of a glossary entry in the reader's language. */
  nameOf: (id: string) => string | null
}

/** More than fourteen lines hold, so the card's own clamp is what the reader sees. */
const longestText = 620
function cut(text: string): string {
  if (text.length <= longestText) return text
  const short = text.slice(0, longestText)
  const end = short.lastIndexOf(' ')
  return `${short.slice(0, end > 0 ? end : longestText).replace(/[\s,;:.]+$/, '')}…`
}
function opening(paragraphs: readonly string[]): string | null {
  const text = paragraphs.map((one) => one.trim()).filter(Boolean)
  return text.length > 0 ? cut(text.join(' ')) : null
}

/** A condition's summary already says its effect; what is left to ask is how to be rid of it. */
const conditionFacts: readonly FactKey[] = ['escape', 'ends', 'save', 'check']
function ruleFacts(entry: GlossaryEntry, body: EntryBody): AnswerFact[] {
  const facts = [...(body.facts ?? [])]
  const rank = (key: FactKey) => {
    const at = conditionFacts.indexOf(key)
    return at === -1 ? conditionFacts.length : at
  }
  if (entry.category === 'condition') facts.sort(([a], [b]) => rank(a) - rank(b))
  return facts
    .slice(0, 2)
    .map(([key, value]) => ({ label: line(`glossary.fact.${key}`), value: stripInline(value) }))
}

/** Characters that surely fit in a line of the narrowest card. */
const lineOfText = 28
const linesOfText = { least: 6, most: 14 }
/** The fewer numbers a spell shows, the more of its text; always up to where it says its effect. */
function spellLines({ attack, save, damage, area, untilEffect }: SpellEffect): number {
  const numbers = [attack, save, damage, area].filter((fact) => fact !== null).length
  const { least, most } = linesOfText
  return Math.min(most, Math.max(least, most - 2 * numbers, Math.ceil(untilEffect / lineOfText)))
}

/** Lines kept for a spell whose text is still on its way, and the facts that show in them. */
const roomKept = { lines: 14, facts: 5 }
/** The lines a text that arrived late has in the room kept for it, beside its facts. */
export const linesInRoom = ({ lines, facts }: SearchAnswer): number | undefined =>
  lines && Math.min(lines, roomKept.lines - Math.min(roomKept.facts, facts.length))

/** The numbers of a spell beside what it does: how it is resisted, its harm, where and how long. */
function spellAnswer(
  entry: GlossaryEntry,
  body: EntryBody,
  language: string,
): Pick<SearchAnswer, 'text' | 'facts' | 'lines'> {
  if (!body.spell) return { text: null, facts: [] }
  const read = language === 'en' ? 'en' : 'es'
  const effect = spellEffect(body.spell, paragraphsOf(body), read, isChecked(entry, body, read))
  const { attack, save, damage, area, range, duration, time } = effect
  const facts: (AnswerFact | null)[] = [
    attack && { label: line('search.fact.attack'), value: line(`search.attack.${attack}`) },
    save && {
      label: line('search.fact.save'),
      value: line(save.half ? 'search.save.half' : 'search.save.plain', {
        abilities: save.ability,
      }),
    },
    damage && { label: line('search.fact.damage'), value: damage },
    area && { label: line('search.fact.area'), value: area },
    { label: line('search.fact.range'), value: range },
    duration && { label: line('search.fact.duration'), value: duration },
    time && { label: line('search.fact.time'), value: time },
  ].map((fact) => fact || null)
  return {
    text: opening(effect.prose),
    facts: facts.filter((fact) => fact !== null),
    lines: spellLines(effect),
  }
}

const houseAnswer = (homebrew: HomebrewEntry) => ({
  text: homebrew.summary || opening(homebrewParagraphs(homebrew.body)),
  facts: homebrew.facts.slice(0, 2).map(({ label, value }): AnswerFact => ({ label, value })),
})

function whereIs(item: { equipped: boolean; quantity: number }): SearchText {
  if (item.equipped) return line('search.gloss.equipped')
  return item.quantity > 1
    ? line('search.gloss.satchelMany', { quantity: item.quantity })
    : line('search.gloss.satchel')
}

const creatureLine = ({ ac, hp, cr }: { ac: number; hp: number; cr: string | null }) =>
  cr ? line('search.gloss.creatureCr', { ac, hp, cr }) : line('search.gloss.creature', { ac, hp })

/** The best match as an answer: what the reader most likely came for, without opening it. */
export function answerOf(entry: SearchEntry, context: AnswerContext): SearchAnswer {
  const answer = (label: SearchText, rest: Partial<SearchAnswer> = {}): SearchAnswer => ({
    label,
    headword: entry.name,
    text: null,
    facts: [],
    partial: false,
    ...rest,
  })
  switch (entry.kind) {
    case 'rule': {
      const rule = entry.source.entry
      const { spell } = rule
      const body = context.bodies?.[rule.id]
      const label = !spell
        ? line(`glossary.cat.${rule.category}`)
        : spell.level === 0
          ? line('search.label.cantrip')
          : line('search.label.spell', { level: spell.level })
      if (!body) return answer(label, { partial: context.bodies === null })
      return spell
        ? answer(label, spellAnswer(rule, body, context.language))
        : answer(label, { text: stripInline(body.summary), facts: ruleFacts(rule, body) })
    }
    case 'house':
      return answer(line('search.label.house'), houseAnswer(entry.source.homebrew))
    case 'item':
      return answer(line('search.label.item'), {
        text: opening([entry.source.description]),
        facts: [{ label: line('search.fact.where'), value: whereIs(entry.source) }],
      })
    case 'creature':
      return answer(line('search.label.creature'), { text: creatureLine(entry.source) })
    case 'store':
      return answer(line('search.label.store'), { text: opening([entry.source.description]) })
    case 'quest': {
      const { status, next } = entry.source
      return answer(line('search.label.quest'), {
        facts: [
          { label: line('search.fact.status'), value: line(`quests.statusOne.${status}`) },
          ...(next ? [{ label: line('search.fact.next'), value: next }] : []),
        ],
      })
    }
    case 'person': {
      const { faction, role, place } = entry.source
      return answer(line(faction ? 'search.label.faction' : 'search.label.person'), {
        text: role || null,
        facts: place ? [{ label: line('search.fact.place'), value: place }] : [],
      })
    }
    case 'shop': {
      const { sold } = entry.source
      if (!sold) return answer(line('search.label.shop'))
      const price = formatGp(sold.price, context.language)
      return answer(line('search.label.shop'), {
        facts: [
          { label: line('search.fact.shop'), value: sold.shop },
          { label: line('search.fact.price'), value: line('search.price', { price }) },
        ],
      })
    }
    case 'character':
      return answer(line('search.label.character'), { text: entry.source.className || null })
    case 'go':
      return answer(line(`search.label.${entry.source.place}`))
  }
}

/** The second line of a row, or null when the name says it all. */
export function glossOf(entry: SearchEntry, language: string): SearchText | null {
  switch (entry.kind) {
    case 'rule': {
      const { spell, category } = entry.source.entry
      if (!spell) return line(`glossary.cat.${category}`)
      return spell.level === 0
        ? line('search.label.cantrip')
        : line('search.gloss.spell', { level: spell.level })
    }
    case 'house':
      return entry.source.homebrew.summary || line(`glossary.cat.${entry.source.entry.category}`)
    case 'item':
      return whereIs(entry.source)
    case 'creature':
      return creatureLine(entry.source)
    case 'store':
      return line(`inventory.rarity.${entry.source.rarity}`)
    case 'quest':
      return line(`quests.statusOne.${entry.source.status}`)
    case 'person':
      return entry.source.role || entry.source.place || null
    case 'shop': {
      const { sold } = entry.source
      if (!sold) return null
      return line('search.gloss.sold', { shop: sold.shop, price: formatGp(sold.price, language) })
    }
    case 'character':
      return entry.source.className || null
    case 'go':
      return line(`search.label.${entry.source.place}`)
  }
}
