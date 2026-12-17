import type { Preview } from './pending'

/**
 * The database writes a pending change's preview with fixed English labels and a few fixed value
 * forms (private.mcp_pending_preview). This turns them into the member's language; anything else in
 * a label or value is campaign content (a character's or an item's name, a quest's text) and is
 * shown as it is, never translated.
 */
export type PreviewT = (key: string, options?: Record<string, unknown>) => string
type T = PreviewT

const labels: Record<string, string> = {
  'Current picture': 'currentPicture',
  'New picture': 'newPicture',
  Character: 'character',
  Item: 'item',
  Quantity: 'quantity',
  Shop: 'shop',
  'Note to the DM': 'noteToDm',
  From: 'from',
  To: 'to',
  Encounter: 'encounter',
  Creature: 'creature',
  Title: 'title',
  Summary: 'summary',
  State: 'state',
  Published: 'published',
  Objective: 'objective',
  'Hidden objective': 'hiddenObjective',
  'DM note (DM only)': 'dmNote',
  Name: 'name',
  'Played by': 'playedBy',
  'Also known as': 'aliases',
  Role: 'role',
  Description: 'description',
  Faction: 'faction',
  Place: 'place',
  'DM only': 'dmOnly',
  Kind: 'kind',
  Motive: 'motive',
  Certainty: 'certainty',
  Note: 'note',
  Category: 'category',
  Text: 'text',
  Fact: 'fact',
  Change: 'change',
  Combatant: 'combatant',
  Condition: 'condition',
  Reason: 'reason',
  Undo: 'undo',
  Visibility: 'visibility',
  Purchases: 'purchases',
  Price: 'price',
  Stock: 'stock',
  Event: 'event',
  'Players read': 'playersRead',
  Prices: 'prices',
  Categories: 'categories',
  Shops: 'shops',
  'Party level': 'partyLevel',
  'Hit points': 'hitPoints',
  'Temporary hit points': 'tempHitPoints',
  Conditions: 'conditions',
  'Hit dice spent': 'hitDice',
  'Death saves': 'deathSaves',
  'Heroic inspiration': 'inspiration',
  'Spell slots used': 'slots',
  'Feature uses': 'featureUses',
  Gold: 'gold',
  Water: 'water',
  Rations: 'rations',
  Exhaustion: 'exhaustion',
  Proposal: 'proposal',
  Decision: 'decision',
  'Note to the Player': 'noteToPlayer',
  Archive: 'archive',
  'Reveal the quest': 'revealQuest',
  Reveal: 'reveal',
  'Delete the encounter': 'deleteEncounter',
  'Delete the quest': 'deleteQuest',
  'Delete the entry': 'deleteEntry',
  Portrait: 'portrait',
  Thread: 'thread',
  'More facts': 'moreFacts',
  'More threads': 'moreThreads',
  'More notes': 'moreNotes',
}

/** Words the database writes as values, by the label they belong to. */
const enumLabels = new Set([
  'State',
  'Decision',
  'Visibility',
  'Purchases',
  'Certainty',
  'Category',
  'Change',
])
const fixedValues: Record<string, string> = {
  true: 'yes',
  false: 'no',
  none: 'none',
  unlimited: 'unlimited',
  'This cannot be undone': 'cannotUndo',
  'A picture of the album': 'albumPicture',
}
const encounterStates = new Set(['draft', 'initiative', 'active', 'ended'])
const conditionNames = new Set([
  'blinded',
  'charmed',
  'deafened',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
])

const word = (t: T, value: string) => t(`aiPending.value.${value}`, { defaultValue: value })
/** Gold in the member's language (ADR 043): the purse before and after, then the change. */
function gold(t: T, language: string, text: string) {
  const money = new Intl.NumberFormat(language, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  const amount = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
  const move = /^(-?\d+(?:\.\d+)?|\?) ([+−]) (\d+(?:\.\d+)?) gp$/.exec(text)
  if (move) {
    const delta = Number(move[3])
    const sign = move[2] === '+' ? 1 : -1
    if (move[1] === '?') return `${t('economy.gp', { value: `${move[2]}${amount.format(delta)}` })}`
    const before = Number(move[1])
    const after = Math.round((before + sign * delta) * 100) / 100
    return `${t('economy.gp', { value: `${money.format(before)} → ${money.format(after)}` })} (${move[2]}${amount.format(delta)})`
  }
  return text.replace(/(-?\d+(?:\.\d+)?) gp\b/g, (_, value: string) =>
    t('economy.gp', { value: amount.format(Number(value)) }),
  )
}

function value(t: T, label: string, raw: string, language: string): string {
  const arrow = /^(.*?) → (.*)$/s.exec(raw)
  if (arrow)
    return `${value(t, label, arrow[1]!, language) || '—'} → ${value(t, label, arrow[2]!, language) || '—'}`
  const text = raw.trim()
  if (!text) return ''
  const fixed = fixedValues[text]
  if (fixed) return t(`aiPending.value.${fixed}`)
  if (label === 'State' && ['rumour', 'active', 'completed', 'failed'].includes(text))
    return t(`aiPending.questState.${text}`)
  if (enumLabels.has(label)) return word(t, text)
  if (label === 'Creature') {
    const m = /^(.*) × (\d+)(, hidden from Players)?$/s.exec(text)
    if (m) return `${m[1]} × ${m[2]}${m[3] ? ` · ${t('aiPending.value.hidden')}` : ''}`
  }
  if (label === 'Condition') {
    const m = /^([a-z]+) (on|off)$/.exec(text)
    if (m && conditionNames.has(m[1]!))
      return `${t(`srd.condition.${m[1]}`)}: ${t(`aiPending.value.${m[2]}`)}`
  }
  if (label === 'Encounter' || label === 'Delete the encounter') {
    const m = /^(.*) \(([a-z]+)(?:, (\d+) combatants)?\)$/s.exec(text)
    if (m && encounterStates.has(m[2]!)) {
      const state = word(t, m[2]!)
      return m[3] !== undefined
        ? `${m[1]} · ${state} · ${t('aiPending.combatants', { count: Number(m[3]) })}`
        : `${m[1]} · ${state}`
    }
  }
  if (label === 'Fact') {
    const m = /^(alive|dead|missing|other)(?:: (.*?))?(?: \((suspected|rumour)\))?$/s.exec(text)
    if (m) return [word(t, m[1]!), m[2], m[3] && `(${word(t, m[3])})`].filter(Boolean).join(' · ')
    const milestone = /^(.*) \((suspected|rumour)\)$/s.exec(text)
    if (milestone) return `${milestone[1]} (${word(t, milestone[2]!)})`
  }
  const hp = /^([\d?]+\/?\d*), (damage|heal|temp) (\d+)$/.exec(text)
  if (hp) return `${hp[1]} · ${word(t, hp[2]!)} ${hp[3]}`
  if (label === 'Conditions' || label === 'Categories')
    return text
      .split(', ')
      .map((part) =>
        conditionNames.has(part) ? t(`srd.condition.${part}`) : part && word(t, part),
      )
      .join(', ')
  return gold(t, language, text)
}

export type PreviewPicture = { bucket: 'item-images' | 'creature-images'; path: string }
export type PreviewLine = {
  label: string
  value: string
  content: boolean
  /** RYT-242: a picture line; null when the entity has no picture yet. */
  picture?: PreviewPicture | null
}

const pictureLabels = new Set(['Current picture', 'New picture'])
const picturePattern =
  /^(item-images|creature-images)\/((?:public|pre)\/[0-9a-f-]{36}\/[0-9a-z-]{1,90}\/[0-9a-f-]{36}\.(?:webp|png|jpg))$/

/** A picture field's value, "bucket/path", when it names a stored picture of the expected shape. */
export function previewPicture(value: string): PreviewPicture | null {
  const match = picturePattern.exec(value)
  return match ? { bucket: match[1] as PreviewPicture['bucket'], path: match[2]! } : null
}

/**
 * The preview's lines in the member's language. A line whose value did not change (`x → x`) is
 * left out; `content` marks a label that is campaign content rather than one of Rytta's.
 */
export function previewLines(t: T, preview: Preview, language = 'es'): PreviewLine[] {
  return preview.fields
    .filter((field) => {
      const arrow = /^(.*?) → (.*)$/s.exec(field.value)
      return !arrow || arrow[1] !== arrow[2]
    })
    .map((field) => {
      const key = labels[field.label]
      if (pictureLabels.has(field.label)) {
        const picture = previewPicture(field.value)
        return {
          label: t(`aiPending.field.${key}`),
          value: picture ? '' : t('aiPending.noPicture'),
          content: false,
          picture,
        }
      }
      return {
        label: key ? t(`aiPending.field.${key}`) : field.label,
        value: value(t, field.label, field.value, language),
        content: !key,
      }
    })
}

/** The short reason the database kept for a change Rytta refused, in the member's language. */
export const reasonText = (t: T, reason: string) =>
  t(`aiPending.reason.${reason}`, { defaultValue: reason })
