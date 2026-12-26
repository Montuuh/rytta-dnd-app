import { stripInline, type EntryBody, type GlossaryEntry } from '@/features/glossary'
import checked from './checked-spells.json'
import type { SpellParagraph } from './spell'

export const paragraphsOf = (body: EntryBody): SpellParagraph[] =>
  body.blocks.flatMap((block) =>
    block.t === 'p'
      ? [{ lead: block.lead ? stripInline(block.lead) : null, text: stripInline(block.x) }]
      : [],
  )

/** A short mark of all that the numbers of a spell are read from (FNV-1a). */
export function markOf(body: EntryBody): string {
  const text = JSON.stringify([body.spell?.attack ?? null, paragraphsOf(body)])
  let hash = 0x811c9dc5
  for (let at = 0; at < text.length; at++)
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193) >>> 0
  return hash.toString(36)
}

const marks: Readonly<Record<string, readonly string[]>> = checked
/**
 * The Spanish texts as the published pack has them until its split words are corrected (RYT-268):
 * only letters of other words change, so they were compared too.
 */
const uncorrected: Readonly<Record<string, string>> = {
  'spell.acid-splash': 'grxwxn',
  'spell.banishment': 'a00tds',
  'spell.black-tentacles': 'uqarb6',
  'spell.dissonant-whispers': '1x07lpy',
  'spell.enthrall': '1fd5mc',
  'spell.freezing-sphere': 'zkenkq',
  'spell.globe-of-invulnerability': '17hk7t6',
  'spell.lightning-bolt': '1g9tpvd',
  'spell.polymorph': 'n3d0fs',
  'spell.sacred-flame': 'l8ww0q',
}
/** Entries of every pack but the base one carry its reference: `spell.<ref>--<key>`. */
const ofAnotherPack = /^[^.]+\.[0-9a-f]{8}--/

/**
 * Whether the numbers in this text were compared with the other language's. Only the reader's
 * language is loaded, so the comparison is made beforehand over the SRD (spell.test.ts) and stands
 * for exactly those texts: another pack's spell, or one whose text changed since, was never compared.
 */
export function isChecked(
  entry: Pick<GlossaryEntry, 'id' | 'source'>,
  body: EntryBody,
  language: 'es' | 'en',
): boolean {
  if (entry.source !== 'srd' || ofAnotherPack.test(entry.id)) return false
  const mark = markOf(body)
  if (language === 'es' && uncorrected[entry.id] === mark) return true
  return marks[entry.id]?.[language === 'es' ? 0 : 1] === mark
}
