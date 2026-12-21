import { describe, expect, it } from 'vitest'
import { srdClass } from '../../../../tests/fixtures/srd/classes'
import { srdBackground } from '../../../../tests/fixtures/srd/origins'
import {
  chooseOption,
  choosePick,
  claimChoice,
  defaultSelection,
  initialSpellPick,
  isFinalKitError,
  kitClaimSchema,
  kitErrorReason,
  kitPreviewSchema,
  pickedSpells,
  selectedGold,
  selectedItems,
  spellRoom,
  togglePrepared,
  toggleSpell,
  type KitPreview,
} from './kit-review'
import { spellTargets, suggestedSpells, type KitStart } from './starting-kit'

/** The preview the server answers for a kit, with every reference available but `absent`. */
function viewOf(start: KitStart | undefined, absent: string[] = []) {
  if (!start) return null
  return {
    options: start.options.map((option) => ({
      ...option,
      items: option.items.map((line) =>
        'choose' in line
          ? {
              ...line,
              available: !absent.includes(line.default),
              available_refs: line.choose.filter((ref) => !absent.includes(ref)),
            }
          : { ...line, available: !absent.includes(line.ref) },
      ),
    })),
  }
}
const previewOf = (classKey: string, backgroundKey: string, absent: string[] = []): KitPreview =>
  kitPreviewSchema.parse({
    class: viewOf(srdClass(classKey).start, absent),
    background: viewOf(srdBackground(backgroundKey).start, absent),
  })

describe('RYT-247 the kit review of a quick character', () => {
  it('starts from the first option of each kit, with every default', () => {
    const preview = previewOf('ranger', 'soldier')
    const selection = defaultSelection(preview)
    expect(selection).toEqual({
      class: { option: 'A', picks: {} },
      background: { option: 'A', picks: {} },
    })
    expect(selectedGold(preview, selection)).toEqual({ class: 7, background: 14, total: 21 })
    const items = selectedItems(preview, selection)
    expect(items[0]).toEqual({
      side: 'class',
      line: 'studdedLeather',
      ref: 'studdedLeather',
      qty: 1,
      available: true,
    })
    expect(items.find((item) => item.line === 'gamingSet')?.ref).toBe('gamingSetDice')
    expect(claimChoice(selection)).toEqual({
      class_option: 'A',
      background_option: 'A',
      picks: { class: {}, background: {} },
    })
  })

  it('swaps a side for gold, and an open line for another item of its list only', () => {
    const preview = previewOf('ranger', 'soldier')
    let selection = chooseOption(preview, defaultSelection(preview), 'background', 'B')
    expect(selectedGold(preview, selection).total).toBe(57)
    expect(selectedItems(preview, selection).every((item) => item.side === 'class')).toBe(true)
    expect(chooseOption(preview, selection, 'class', 'C')).toBe(selection)
    selection = chooseOption(preview, selection, 'background', 'A')
    selection = choosePick(preview, selection, 'background', 'gamingSet', 'gamingSetPlayingCards')
    expect(selection.background?.picks).toEqual({ gamingSet: 'gamingSetPlayingCards' })
    expect(choosePick(preview, selection, 'background', 'gamingSet', 'longsword')).toBe(selection)
    expect(choosePick(preview, selection, 'class', 'gamingSet', 'gamingSetDice')).toBe(selection)
    expect(claimChoice(selection)?.picks.background).toEqual({ gamingSet: 'gamingSetPlayingCards' })
  })

  it('marks what the campaign lacks and picks an item it has for an open line', () => {
    const preview = previewOf('cleric', 'acolyte', ['mace', 'holySymbolAmulet'])
    const selection = defaultSelection(preview)
    expect(selection.class?.picks).toEqual({ holySymbol: 'holySymbolEmblem' })
    const missing = selectedItems(preview, selection).filter((item) => !item.available)
    expect(missing.map((item) => item.ref)).toEqual(['mace'])
  })

  it('sends a null option and no picks for a side without a kit, and nothing without kits', () => {
    const preview = kitPreviewSchema.parse({
      class: null,
      background: viewOf(srdBackground('sage').start),
    })
    const selection = defaultSelection(preview)
    expect(claimChoice(selection)).toEqual({
      class_option: null,
      background_option: 'A',
      picks: { background: {} },
    })
    expect(claimChoice({ class: null, background: null })).toBeNull()
  })

  it('reads the claim and maps the server refusals to reasons', () => {
    const claim = kitClaimSchema.parse({
      kit_id: '40000000-0000-4000-8000-000000000009',
      character_id: '40000000-0000-4000-8000-000000000001',
      status: 'granted',
      class_option: 'A',
      background_option: null,
      items: [{ side: 'class', line: 'dagger', ref: 'dagger', qty: 2, definition_id: 'x' }],
      missing: [],
      gold: 7,
      armor_class: 12,
    })
    expect(claim.items[0]?.equipped).toBe(false)
    expect(kitErrorReason('Already granted')).toBe('granted')
    expect(kitErrorReason('Starting kit limit')).toBe('limit')
    expect(kitErrorReason('Not a new character')).toBe('notNew')
    expect(kitErrorReason('Character unavailable')).toBe('forbidden')
    expect(kitErrorReason('Failed to fetch')).toBe('unavailable')
    // The adapters throw the reason itself; reading it again keeps it.
    expect(kitErrorReason('limit')).toBe('limit')
    expect(kitErrorReason('notNew')).toBe('notNew')
    expect(isFinalKitError('limit')).toBe(true)
    expect(isFinalKitError('unavailable')).toBe(false)
  })
})

describe('RYT-247 the spells of a quick character', () => {
  it('starts from the suggestions and refuses one too many', () => {
    const cleric = srdClass('cleric')
    const targets = spellTargets(cleric, 1)
    const pick = initialSpellPick(suggestedSpells(cleric), targets)
    expect(pick.cantrips).toHaveLength(3)
    expect(pick.spells).toEqual(pick.prepared)
    expect(spellRoom(pick, 0, targets)).toBe(false)
    expect(toggleSpell(pick, { id: 'spell.light', level: 0 }, targets)).toBe(pick)
    const swapped = toggleSpell(
      toggleSpell(pick, { id: 'spell.guidance', level: 0 }, targets),
      { id: 'spell.light', level: 0 },
      targets,
    )
    expect(swapped.cantrips).toEqual(['spell.sacred-flame', 'spell.thaumaturgy', 'spell.light'])
  })

  it('keeps a Wizard book of six with four prepared', () => {
    const wizard = srdClass('wizard')
    const targets = spellTargets(wizard, 1)
    let pick = initialSpellPick(suggestedSpells(wizard), targets)
    expect(pick.spells).toHaveLength(6)
    expect(pick.prepared).toHaveLength(4)
    expect(togglePrepared(pick, 'spell.detect-magic', targets)).toBe(pick)
    pick = toggleSpell(pick, { id: 'spell.sleep', level: 1 }, targets)
    expect(pick.spells).toHaveLength(5)
    expect(pick.prepared).not.toContain('spell.sleep')
    pick = togglePrepared(pick, 'spell.detect-magic', targets)
    expect(pick.prepared).toContain('spell.detect-magic')
    pick = toggleSpell(pick, { id: 'spell.shield', level: 1 }, targets)
    expect(pick.spells).toContain('spell.shield')
    expect(pick.prepared).not.toContain('spell.shield')
  })

  it('writes the pick as sheet spells, prepared where it counts', () => {
    const library = [
      { id: 'spell.light', name: 'Luz', level: 0, concentration: false, ritual: false },
      { id: 'spell.sleep', name: 'Dormir', level: 1, concentration: true, ritual: false },
      { id: 'spell.shield', name: 'Escudo', level: 1, concentration: false, ritual: false },
    ]
    const spells = pickedSpells(
      {
        cantrips: ['spell.light'],
        spells: ['spell.sleep', 'spell.shield', 'spell.unknown'],
        prepared: ['spell.sleep'],
      },
      library,
    )
    expect(spells.map((spell) => [spell.id, spell.prepared])).toEqual([
      ['lib-light', false],
      ['lib-sleep', true],
      ['lib-shield', false],
    ])
    expect(spells[1]).toMatchObject({ ref: 'spell.sleep', name: 'Dormir', concentration: true })
  })
})
