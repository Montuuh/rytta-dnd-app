import type { Change, FixOption } from '../../domain/fixes'

/**
 * The change a fix option's sentence is told from: the one that matches its verb. "Change the
 * rarity to X" is told from the rarity change even when the value is listed first; the rest of
 * the options lead with their first change (the price or value they set).
 */
export function leadChange(id: FixOption['id'], changes: Change[]): Change | undefined {
  if (id === 'rarity' || id === 'rarityValue')
    return changes.find((change) => change.field === 'rarity') ?? changes[0]
  if (id === 'value' || id === 'align' || id === 'price')
    return (
      changes.find((change) => change.field === 'price' || change.field === 'value') ?? changes[0]
    )
  return changes[0]
}
