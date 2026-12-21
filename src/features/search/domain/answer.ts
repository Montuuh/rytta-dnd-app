import {
  homebrewParagraphs,
  stripInline,
  type EntryBody,
  type FactKey,
  type GlossaryEntry,
  type HomebrewEntry,
} from '@/features/glossary'
import { formatGp } from '@/shared/lib/money'
import { line, type SearchText } from './text'
import type { SearchEntry } from './types'

export type AnswerFact = { label: SearchText; value: SearchText }
/** The best match, already readable. */
export type SearchAnswer = {
  label: SearchText
  headword: string
  text: SearchText | null
  facts: AnswerFact[]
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

/** More than six lines hold, so the card's own clamp is what the reader sees. */
const longestText = 400
function cut(text: string): string {
  if (text.length <= longestText) return text
  const short = text.slice(0, longestText)
  const end = short.lastIndexOf(' ')
  return `${short.slice(0, end > 0 ? end : longestText).replace(/[\s,;:.]+$/, '')}…`
}
const textOf = ({ lead, x }: { lead?: string; x: string }) => stripInline(lead ? `${lead} ${x}` : x)
function opening(paragraphs: readonly string[]): string | null {
  const text = paragraphs.map((one) => one.trim()).filter(Boolean)
  return text.length > 0 ? cut(text.join(' ')) : null
}

const sentenceEnd = /(?<=[.!?])\s+(?=[\p{Lu}¿¡«“])/u
/** What a spell does at the table: dice, a saving throw, a distance or hit points. */
const tellsEffect = [
  /\b\d*d\d+\b/i,
  /\btiradas? (?:de ataque (?:o|y) )?de salvación\b|\bsaving throws?\b/i,
  /\b\d+(?:[.,]\d+)?[ -](?:k?m|feet|foot|miles?)(?!\p{L})/iu,
  /\bpuntos? de golpe\b|\bhit points?\b/i,
]
/**
 * A spell's text from the first sentence that says what it does: many open with how it looks, and
 * the answer would be cut before the dice. What a higher slot adds never starts it.
 */
function spellText(body: EntryBody): string | null {
  const paragraphs = body.blocks.flatMap((block) =>
    block.t === 'p' ? [{ lead: Boolean(block.lead), text: textOf(block) }] : [],
  )
  const sentences = paragraphs.flatMap(({ lead, text }) =>
    text.split(sentenceEnd).map((sentence) => ({ lead, sentence })),
  )
  const from = sentences.findIndex(
    ({ lead, sentence }) => !lead && tellsEffect.some((effect) => effect.test(sentence)),
  )
  return opening(sentences.slice(Math.max(from, 0)).map(({ sentence }) => sentence))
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

function spellFacts(body: EntryBody, nameOf: AnswerContext['nameOf']): AnswerFact[] {
  const stats = body.spell
  if (!stats) return []
  const save = stats.save ? nameOf(`ability.${stats.save}`) : null
  return [
    ...(save ? [{ label: line('search.fact.save'), value: save }] : []),
    { label: line('search.fact.range'), value: stats.range },
    // A reaction goes on to say what sets it off; that is in the rule.
    { label: line('search.fact.time'), value: stats.time.split(',')[0]! },
  ]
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
        ? answer(label, {
            text: spellText(body),
            facts: spellFacts(body, context.nameOf),
          })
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
