import { z } from 'zod'
import type { Spell } from './sheet'
import { kitEquipSlots, kitLimits, kitOptionIds, type KitOptionId } from './starting-kit'

/**
 * RYT-247: what the creation screens do with a starting kit. The server previews the kits of a
 * class and a background in the campaign (`preview_starting_kit`, each line saying whether the
 * campaign can give it), the Player chooses an option per side and a pick per open line, and the
 * claim sends only that choice: the server works out the items and the gold again.
 */
export const kitSides = ['class', 'background'] as const
export type KitSide = (typeof kitSides)[number]

const ref = z.string().min(1).max(100)
const qty = z.number().int().min(1).max(kitLimits.qty)
const lineId = z.string().min(1).max(40)
const previewChoiceLine = z.object({
  id: lineId,
  choose: z.array(ref).min(1).max(kitLimits.choices),
  default: ref,
  qty,
  available: z.boolean(),
  available_refs: z.array(ref).max(kitLimits.choices).default([]),
})
const previewItemLine = z.object({
  id: lineId,
  ref,
  qty,
  equip: z.enum(kitEquipSlots).nullish(),
  available: z.boolean(),
})
const previewOption = z.object({
  id: z.enum(kitOptionIds),
  gold: z.number().min(0).max(kitLimits.gold),
  items: z.array(z.union([previewChoiceLine, previewItemLine])).max(kitLimits.lines),
})
const previewKit = z.object({ options: z.array(previewOption).min(1).max(kitOptionIds.length) })
const itemName = z.string().trim().min(1).max(100)
export const kitPreviewSchema = z.object({
  class: previewKit.nullable(),
  background: previewKit.nullable(),
  /** The names of the references the kits list, for Players, who cannot read the item packs. */
  names: z.record(ref, z.object({ en: itemName, es: itemName })).optional(),
})
export type KitPreview = z.output<typeof kitPreviewSchema>
export type PreviewKit = z.output<typeof previewKit>
export type PreviewOption = z.output<typeof previewOption>
export type PreviewLine = PreviewOption['items'][number]
export type PreviewChoiceLine = z.output<typeof previewChoiceLine>

const grantedLine = z.object({
  side: z.enum(kitSides),
  line: lineId,
  ref,
  qty,
})
export const kitClaimSchema = z.object({
  kit_id: z.uuid(),
  character_id: z.uuid(),
  status: z.literal('granted'),
  class_option: z.enum(kitOptionIds).nullable(),
  background_option: z.enum(kitOptionIds).nullable(),
  items: z.array(grantedLine.extend({ equipped: z.boolean().default(false) })).max(80),
  missing: z.array(grantedLine).max(80),
  gold: z.number().min(0),
  armor_class: z.number().int().nullable(),
})
export type KitClaim = z.output<typeof kitClaimSchema>
const returned = z.object({ definition_id: z.uuid(), qty: z.number().int().min(1) })
export const kitUndoSchema = z.object({
  kit_id: z.uuid(),
  items_back: z.array(returned).max(80),
  items_gone: z.array(returned).max(80),
  gold_back: z.number().min(0),
  gold_short: z.number().min(0),
})
export type KitUndo = z.output<typeof kitUndoSchema>

export const isChoiceLine = (line: PreviewLine): line is PreviewChoiceLine => 'choose' in line

/** One side's choice: an option and the item picked for each open line (else its default). */
export type SideChoice = { option: KitOptionId; picks: Readonly<Record<string, string>> }
/** Null for a side without a kit. */
export type KitSelection = Readonly<Record<KitSide, SideChoice | null>>
/** What `claim_starting_kit` receives: a side without a kit sends a null option and no picks. */
export type KitClaimChoice = {
  class_option: KitOptionId | null
  background_option: KitOptionId | null
  picks: Partial<Record<KitSide, Record<string, string>>>
}

const optionOf = (kit: PreviewKit | null, option: KitOptionId | undefined) =>
  kit?.options.find((item) => item.id === option) ?? null

/** Picks that swap an unavailable default for the first item the campaign has, when it has one. */
function availablePicks(option: PreviewOption | null) {
  const picks: Record<string, string> = {}
  for (const line of option?.items ?? []) {
    if (!isChoiceLine(line) || line.available) continue
    const first = line.available_refs.find((item) => line.choose.includes(item))
    if (first) picks[line.id] = first
  }
  return picks
}

/** Rytta's choice before the Player changes anything: the first option of every kit. */
export function defaultSelection(preview: KitPreview): KitSelection {
  const side = (kit: PreviewKit | null): SideChoice | null => {
    const option = kit?.options[0] ?? null
    return option ? { option: option.id, picks: availablePicks(option) } : null
  }
  return { class: side(preview.class), background: side(preview.background) }
}

/** Another option for one side; its open lines start again from their defaults. */
export function chooseOption(
  preview: KitPreview,
  selection: KitSelection,
  side: KitSide,
  option: KitOptionId,
): KitSelection {
  const found = optionOf(preview[side], option)
  if (!found) return selection
  return { ...selection, [side]: { option, picks: availablePicks(found) } }
}

/** Another item for an open line of the chosen option; anything outside its list is ignored. */
export function choosePick(
  preview: KitPreview,
  selection: KitSelection,
  side: KitSide,
  lineId: string,
  pick: string,
): KitSelection {
  const current = selection[side]
  const line = optionOf(preview[side], current?.option)?.items.find((item) => item.id === lineId)
  if (!current || !line || !isChoiceLine(line) || !line.choose.includes(pick)) return selection
  return { ...selection, [side]: { ...current, picks: { ...current.picks, [lineId]: pick } } }
}

export type ReviewItem = {
  side: KitSide
  line: string
  ref: string
  qty: number
  /** The campaign can give it; otherwise the claim skips it. */
  available: boolean
}

/** The items the selection gives, in kit order (class first), each with its availability. */
export function selectedItems(preview: KitPreview, selection: KitSelection): ReviewItem[] {
  return kitSides.flatMap((side) => {
    const choice = selection[side]
    const option = optionOf(preview[side], choice?.option)
    return (option?.items ?? []).map((line): ReviewItem => {
      if (!isChoiceLine(line))
        return { side, line: line.id, ref: line.ref, qty: line.qty, available: line.available }
      const pick = choice?.picks[line.id] ?? line.default
      return {
        side,
        line: line.id,
        ref: pick,
        qty: line.qty,
        available: line.available_refs.includes(pick),
      }
    })
  })
}

/** The gold of each side's chosen option and their sum. */
export function selectedGold(preview: KitPreview, selection: KitSelection) {
  const of = (side: KitSide) => optionOf(preview[side], selection[side]?.option)?.gold ?? 0
  const gold = { class: of('class'), background: of('background') }
  return { ...gold, total: Math.round((gold.class + gold.background) * 100) / 100 }
}

/** The claim payload for a selection; null when neither side has a kit (nothing to claim). */
export function claimChoice(selection: KitSelection): KitClaimChoice | null {
  if (!selection.class && !selection.background) return null
  const picks: KitClaimChoice['picks'] = {}
  for (const side of kitSides) {
    const choice = selection[side]
    if (choice) picks[side] = { ...choice.picks }
  }
  return {
    class_option: selection.class?.option ?? null,
    background_option: selection.background?.option ?? null,
    picks,
  }
}

/** Why a starting kit write was refused, in words the screens can say. */
export type KitErrorReason =
  | 'granted'
  | 'notNew'
  | 'limit'
  | 'noKit'
  | 'incomplete'
  | 'locked'
  | 'undone'
  | 'forbidden'
  | 'invalid'
  | 'unavailable'
const kitErrors: [string, KitErrorReason][] = [
  ['Already granted', 'granted'],
  ['Not a new character', 'notNew'],
  ['Starting kit limit', 'limit'],
  ['No starting kit', 'noKit'],
  ['Sheet incomplete', 'incomplete'],
  ['Starting kit granted', 'locked'],
  ['Already undone', 'undone'],
  ['Forbidden', 'forbidden'],
  ['Character unavailable', 'forbidden'],
  ['Request mismatch', 'invalid'],
  ['Invalid request', 'invalid'],
  ['Invalid kit', 'invalid'],
]
const reasons = new Set<string>(kitErrors.map(([, reason]) => reason))
/** The reason of a server message; a reason already read (the adapters throw it) stays itself. */
export const kitErrorReason = (message: string): KitErrorReason =>
  reasons.has(message)
    ? (message as KitErrorReason)
    : (kitErrors.find(([text]) => message.includes(text))?.[1] ?? 'unavailable')
/** A refusal that asking again cannot change; anything else may succeed on a retry. */
export const isFinalKitError = (reason: string) =>
  reason !== 'unavailable' && reason !== 'incomplete'

/**
 * The spells a quick character starts with. `spells` holds the prepared spells, or a Wizard's
 * book; `prepared` is the part of it that is prepared (all of it outside the Wizard).
 */
export type SpellPick = { cantrips: string[]; spells: string[]; prepared: string[] }
export type SpellTargets = { cantrips: number | null; prepared: number; spellbook: number }
/** The most cantrips a class without a table of how many may pick. */
const openCantrips = 10

export function initialSpellPick(
  suggested: { cantrips: string[]; spells: string[]; spellbook?: string[] },
  targets: SpellTargets,
): SpellPick {
  const cantrips = suggested.cantrips.slice(0, cantripCap(targets))
  if (targets.spellbook > 0) {
    const book = (suggested.spellbook ?? suggested.spells).slice(0, targets.spellbook)
    return {
      cantrips,
      spells: book,
      prepared: suggested.spells.filter((id) => book.includes(id)).slice(0, targets.prepared),
    }
  }
  const spells = suggested.spells.slice(0, targets.prepared)
  return { cantrips, spells, prepared: spells }
}

const cantripCap = (targets: SpellTargets) => targets.cantrips ?? openCantrips
const spellCap = (targets: SpellTargets) =>
  targets.spellbook > 0 ? targets.spellbook : targets.prepared

/** Whether one more spell of this level fits. */
export function spellRoom(pick: SpellPick, level: number, targets: SpellTargets) {
  return level === 0
    ? pick.cantrips.length < cantripCap(targets)
    : pick.spells.length < spellCap(targets)
}

/** Adds or removes a spell; a spell that does not fit is refused (the pick stays the same). In a
 * Wizard's book a new spell is prepared while there is room. */
export function toggleSpell(
  pick: SpellPick,
  spell: { id: string; level: number },
  targets: SpellTargets,
): SpellPick {
  const book = targets.spellbook > 0
  if (spell.level === 0) {
    if (pick.cantrips.includes(spell.id))
      return { ...pick, cantrips: pick.cantrips.filter((id) => id !== spell.id) }
    return spellRoom(pick, 0, targets) ? { ...pick, cantrips: [...pick.cantrips, spell.id] } : pick
  }
  if (pick.spells.includes(spell.id))
    return {
      ...pick,
      spells: pick.spells.filter((id) => id !== spell.id),
      prepared: pick.prepared.filter((id) => id !== spell.id),
    }
  if (!spellRoom(pick, spell.level, targets)) return pick
  const prepare = !book || pick.prepared.length < targets.prepared
  return {
    ...pick,
    spells: [...pick.spells, spell.id],
    prepared: prepare ? [...pick.prepared, spell.id] : pick.prepared,
  }
}

/** A Wizard prepares or unprepares a spell of the book, up to the prepared count. */
export function togglePrepared(pick: SpellPick, id: string, targets: SpellTargets): SpellPick {
  if (!pick.spells.includes(id)) return pick
  if (pick.prepared.includes(id))
    return { ...pick, prepared: pick.prepared.filter((item) => item !== id) }
  return pick.prepared.length < targets.prepared
    ? { ...pick, prepared: [...pick.prepared, id] }
    : pick
}

type LibrarySpell = {
  id: string
  name: string
  level: number
  concentration: boolean
  ritual: boolean
}
/** The sheet's spell list for a pick, as the library adds spells; unknown ids are left out. */
export function pickedSpells(pick: SpellPick, library: readonly LibrarySpell[]): Spell[] {
  const byId = new Map(library.map((spell) => [spell.id, spell]))
  return [...pick.cantrips, ...pick.spells].flatMap((id) => {
    const spell = byId.get(id)
    if (!spell) return []
    return [
      {
        id: `lib-${spell.id.slice(6)}`.slice(0, 40),
        ref: spell.id,
        name: spell.name,
        level: spell.level,
        concentration: spell.concentration,
        ritual: spell.ritual,
        prepared: spell.level > 0 && pick.prepared.includes(spell.id),
        notes: '',
      },
    ]
  })
}
