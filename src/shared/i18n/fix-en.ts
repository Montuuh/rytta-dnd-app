// RYT-209: marks beside prices and fixes the DM applies from the Treasury. Amounts arrive formatted ("415 gp").
export const fixEn = {
  'fix.action': 'Fix',
  'fix.actionAria': 'Fix: {{what}}',

  'fix.mark.M1': 'Resold at a profit: {{character}} gains {{profitGp}} a unit',
  'fix.mark.M2': 'Bought here and sold at {{shopB}}: {{profitGp}} a unit',
  'fix.mark.M3': 'Supplies at {{eachGp}} each; reference {{rationGp}}',
  'fix.mark.C2.high': 'High for {{rarityLower}}: reference {{refGp}}',
  'fix.mark.C2.low': 'Low for {{rarityLower}}: reference {{refGp}}',
  'fix.mark.C4.consumable': 'Priced as permanent · ref. {{fixGp}}',
  'fix.mark.C4.permanent': 'Priced as consumable · ref. {{fixGp}}',
  'fix.mark.C1.high': 'Dearer than at {{shopLow}} ({{lowGp}})',
  'fix.mark.C1.low': 'Cheaper than at {{shopHigh}} ({{highGp}})',

  'fix.sheet.choose': 'Choose how to fix it',
  'fix.sheet.changes': 'What changes',
  'fix.sheet.to': 'to',
  'fix.sheet.clears_one': 'This also clears {{count}} finding',
  'fix.sheet.clears_other': 'This also clears {{count}} findings',
  'fix.sheet.raises_one': 'This raises {{count}} new finding',
  'fix.sheet.raises_other': 'This raises {{count}} new findings',
  'fix.sheet.raisesHelp': 'Choose another way or apply it and fix that one next.',
  'fix.sheet.apply': 'Apply fix',
  'fix.sheet.applyMany': 'Apply {{count}} changes',
  'fix.sheet.gone': 'This finding is gone: someone already fixed it.',

  'fix.field.price': 'Price',
  'fix.field.stock': 'Stock',
  'fix.field.resale': 'Resale',
  'fix.field.mode': 'Mode',
  'fix.field.value': 'Value',
  'fix.field.rarity': 'Rarity',
  'fix.field.modifier': 'Modifier',
  'fix.value.resale': '{{value}} %',
  'fix.value.modifier': '{{value}} %',
  'fix.value.none': 'none',
  'fix.value.unlimited': 'unlimited',
  'fix.mode.auto': 'Automatic',
  'fix.mode.approval': 'With approval',

  'fix.option.resale': 'Lower {{subject}}’s resale to {{after}} %',
  'fix.option.sellerResale': 'Lower {{subject}}’s resale to {{after}} %',
  'fix.option.modifier': 'Raise {{subject}}’s modifier at {{where}} to {{after}} %',
  'fix.option.price': 'Set the price of {{subject}} at {{where}} to {{after}}',
  'fix.option.align_one': 'Set {{subject}} to {{after}}',
  'fix.option.align_other': 'Align {{count}} prices to {{after}}',
  'fix.option.value_one': 'Set the price of {{subject}} to {{after}}',
  'fix.option.value_other': 'Set {{count}} prices of {{subject}} to {{after}}',
  'fix.option.valueListing': 'Set value and price at {{where}} to {{after}}',
  'fix.option.rarity': 'Change the rarity of {{subject}} to {{after}}',
  'fix.option.rarityValue':
    'Change the rarity of {{subject}} to {{after}} and move its price to the reference',
  'fix.option.merge': 'Merge {{source}} into {{target}}',

  'fix.merge.button': 'Merge items',
  'fix.merge.confirmTitle': 'Merging cannot be undone',
  'fix.merge.confirmBody':
    '{{source}} disappears and everything that used it (listings, holdings, history) moves to {{target}}. A trade or order in progress blocks the merge.',
  'fix.merge.confirm': 'Merge and keep {{target}}',
  'fix.merge.back': 'Go back',
  'fix.merged': '{{source}} was merged into {{target}}.',

  'fix.done_one': 'Fixed: {{count}} change applied.',
  'fix.done_other': 'Fixed: {{count}} changes applied.',
  'fix.undo': 'Undo',
  'fix.undoAria': 'Undo the fix',
  'fix.undone': 'Fix undone: the previous values are back.',
  'fix.undoStale':
    'Undo refused: something changed after the fix, so nothing was restored. Fix it by hand.',
  'fix.undoFailed': 'Undo could not be applied. Nothing was changed.',

  'fix.error.stale': 'Someone changed this meanwhile. Review the values and fix again.',
  'fix.error.forbidden': 'Only the campaign DM can fix prices.',
  'fix.error.invalid': 'This fix is not valid any more. Nothing was changed.',
  'fix.error.quota': 'Too many fixes in a short time. Wait a moment and try again.',
  'fix.error.unavailable': 'The fix could not be applied. Nothing was changed.',
  'fix.error.open': 'An order or trade in progress uses one of these items. Close it first.',

  'fix.resale.safe':
    'Up to {{limit}} % nobody gains by buying here and selling back ({{character}}’s modifier is {{modifier}} %).',
  'fix.resale.over':
    '{{character}} gains {{profitGp}} a unit buying here and selling back at this resale. Keep it at {{limit}} % or lower.',
  'fix.resale.overLive':
    '{{character}} gains buying here and selling back. Keep it at {{limit}} % or lower.',
  'fix.resale.safeLive': 'The resale is back within the limit.',
  'fix.modifier.overLive': 'With this modifier, buying and selling back here pays.',
  'fix.modifier.over':
    'With this modifier and the shop’s {{resale}} % resale, buying and selling back gains {{profitGp}} a unit. Keep the modifier at {{min}} % or higher, or lower the resale.',

  'fix.proposal.title_one': 'Conflicts with the charter ({{count}})',
  'fix.proposal.title_other': 'Conflicts with the charter ({{count}})',
  'fix.proposal.allotment_one':
    'Adds {{added}} {{rarityLower}} item; the party would hold {{held}} and the charter plans {{due}} at level {{level}}.',
  'fix.proposal.allotment_other':
    'Adds {{added}} {{rarityLower}} items; the party would hold {{held}} and the charter plans {{due}} at level {{level}}.',
  'fix.proposal.tier': '{{item}} ({{rarityLower}}) is far above what level {{level}} expects.',
  'fix.proposal.band.high':
    '{{item}} is valued at {{priceGp}}, above the {{rarityLower}} band: reference {{refGp}}.',
  'fix.proposal.band.low':
    '{{item}} is valued at {{priceGp}}, below the {{rarityLower}} band: reference {{refGp}}.',

  'fix.item.title': 'Reference price',
  'fix.item.line': '{{refGp}}',
  'fix.item.source.pack': 'The pack’s price for this item, times the charter’s price index.',
  'fix.item.source.rarity': 'The SRD value of a {{rarityLower}} item{{baseText}}.',
  'fix.item.source.consumable':
    'The SRD value of a {{rarityLower}} item, halved because it is a consumable{{baseText}}.',
  'fix.item.source.priceless': 'Artifacts have no price: set one only if the story needs it.',
  'fix.item.rarity.fits': 'Its bonuses fit its {{rarityLower}} rarity.',
  'fix.item.rarity.implied':
    'Its bonuses are those of a {{impliedLower}} item, not {{rarityLower}}.',
  'fix.item.band.within':
    'Its value of {{valueGp}} is within the {{rarityLower}} band ({{lowGp}} to {{highGp}}).',
  'fix.item.band.outside':
    'Its value of {{valueGp}} is outside the {{rarityLower}} band ({{lowGp}} to {{highGp}}).',
  'fix.item.band.none': 'It has no value yet: set one to compare it with the band.',
} as const
