// RYT-290: what each magic item of the SRD 5.2.1 does to who wears it, read from its text in
// tests/fixtures/srd/items/magic-items.json (System Reference Document 5.2.1, Wizards of the Coast LLC, CC-BY-4.0).
// Only what is always true while it is worn (and attuned, if it asks for it) is here. What depends on a choice,
// an action, a target or a table stays in its description: a wrong number is worse than none.
//
// slot      where it is worn, when its kind does not say it
// as        the mundane item whose dice or armour it has
// bases     what a weapon or armour without a type may be: `anyWeapon`, `anyMelee`, `anyArmor`, or keys
// props     mechanics over those of the base: attackBonus, damageBonus, acBonus
// fx        the effects, as src/features/inventory/domain/effects.ts reads them
// curse     RYT-293: what it does not let do until it is lifted, and what the item is called until it is told. Its text
//           is the paragraph of the description that begins with "Curse." and what follows it

const plus = (n) => ({ attackBonus: n, damageBonus: n })
const swords = ['glaive', 'greatsword', 'longsword', 'rapier', 'scimitar', 'shortsword']
const heavyOrMedium = [
  'chainShirt',
  'scaleMail',
  'breastplate',
  'halfPlate',
  'ringMail',
  'chainMail',
  'splint',
  'plate',
]
const staff = (fx = {}, props = {}) => ({ as: 'quarterstaff', props, fx })
const wand = (charges) => ({ slot: 'one_hand', fx: { charges } })

export const magicEffects = {
  // Armour
  'adamantine-armor': { bases: heavyOrMedium },
  'armor-plus1': { bases: 'anyArmor', props: { acBonus: 1 } },
  'armor-plus2': { bases: 'anyArmor', props: { acBonus: 2 } },
  'armor-plus3': { bases: 'anyArmor', props: { acBonus: 3 } },
  'armor-of-invulnerability': { fx: { resistances: ['bludgeoning', 'piercing', 'slashing'] } },
  'armor-of-resistance': { bases: 'anyArmor' },
  'armor-of-vulnerability': {
    bases: 'anyArmor',
    curse: {
      keeps: ['attunement'],
      as: { en: 'Armor of Resistance', es: 'Armadura de resistencia' },
    },
  },
  'demon-armor': {
    bases: 'anyArmor',
    props: { acBonus: 1 },
    curse: { keeps: ['doff'], as: { en: 'Clawed Armor', es: 'Armadura con garras' } },
  },
  'dragon-scale-mail': { props: { acBonus: 1 } },
  'dwarven-plate': { bases: ['halfPlate', 'plate'], props: { acBonus: 2 } },
  'elven-chain': { bases: ['chainMail', 'chainShirt'], props: { acBonus: 1 } },
  'glamoured-studded-leather': { props: { acBonus: 1 } },
  'mithral-armor': { bases: heavyOrMedium, props: { stealthDisadvantage: false, strReq: 0 } },
  'plate-armor-of-etherealness': { bases: ['halfPlate', 'plate'] },
  // Shields: `acBonus` is the whole shield; what asks for attunement is apart
  'sentinel-shield': { fx: { advantage: ['initiative', 'perception'] } },
  'shield-plus1': { props: { acBonus: 3 } },
  'shield-plus2': { props: { acBonus: 4 } },
  'shield-plus3': { props: { acBonus: 5 } },
  'shield-of-missile-attraction': {
    curse: {
      keeps: ['attunement'],
      as: { en: 'Shield against Missiles', es: 'Escudo contra proyectiles' },
    },
  },
  'shield-of-the-cavalier': { fx: { acBonus: 2 } },
  'spellguard-shield': { fx: { advantage: ['saves.spells'] } },
  // Weapons
  'berserker-axe': {
    bases: ['battleaxe', 'greataxe', 'halberd'],
    props: plus(1),
    fx: { hpPerLevel: 1 },
    curse: { keeps: ['attunement', 'part'], as: { en: 'Axe of Vigor', es: 'Hacha del vigor' } },
  },
  'dagger-of-venom': { props: plus(1) },
  'dancing-sword': { bases: ['greatsword', 'longsword', 'rapier', 'scimitar', 'shortsword'] },
  defender: { bases: 'anyMelee', props: plus(3) },
  'dragon-slayer': { bases: 'anyWeapon', props: plus(1) },
  'dwarven-thrower': { props: plus(3) },
  'energy-bow': { bases: ['longbow', 'shortbow'], props: plus(1) },
  'flame-tongue': { bases: 'anyMelee' },
  'frost-brand': {
    bases: swords,
    fx: { extraDamage: { dice: '1d6', type: 'cold' }, resistances: ['fire'] },
  },
  'giant-slayer': { bases: 'anyWeapon', props: plus(1) },
  'hammer-of-thunderbolts': { bases: ['maul', 'warhammer'], props: plus(1), fx: { charges: 5 } },
  'holy-avenger': { bases: 'anyWeapon', props: plus(3), fx: { advantage: ['saves.spells'] } },
  'luck-blade': { bases: [...swords, 'sickle'], props: plus(1), fx: { saveBonus: 1 } },
  'mace-of-smiting': { props: plus(1) },
  'mace-of-terror': { fx: { charges: 3 } },
  'nine-lives-stealer': { bases: 'anyWeapon', props: plus(2) },
  oathbow: { bases: ['longbow', 'shortbow'] },
  'quarterstaff-of-the-acrobat': { props: plus(2), fx: { advantage: ['acrobatics'] } },
  'scimitar-of-speed': { props: plus(2) },
  'sun-blade': { props: { ...plus(2), damageType: 'radiant', finesse: true } },
  'sword-of-life-stealing': { bases: swords },
  'sword-of-sharpness': { bases: ['glaive', 'greatsword', 'longsword', 'scimitar'] },
  'sword-of-wounding': { bases: swords, fx: { extraDamage: { dice: '2d6', type: 'necrotic' } } },
  'thunderous-greatclub': {
    fx: { abilitySet: { str: 20 }, extraDamage: { dice: '1d8', type: 'thunder' } },
  },
  'trident-of-fish-command': { fx: { charges: 3 } },
  'vicious-weapon': { bases: 'anyWeapon', fx: { extraDamage: { dice: '2d6' } } },
  'vorpal-sword': { bases: ['glaive', 'greatsword', 'longsword', 'scimitar'], props: plus(3) },
  'weapon-plus1': { bases: 'anyWeapon', props: plus(1) },
  'weapon-plus2': { bases: 'anyWeapon', props: plus(2) },
  'weapon-plus3': { bases: 'anyWeapon', props: plus(3) },
  'weapon-of-warning': { bases: 'anyWeapon', fx: { advantage: ['initiative'] } },
  // Staffs are quarterstaffs in the hand; wands and rods are held
  'staff-of-charming': staff({ charges: 10 }),
  'staff-of-fire': staff({ charges: 10, resistances: ['fire'] }),
  'staff-of-frost': staff({ charges: 10, resistances: ['cold'] }),
  'staff-of-healing': staff({ charges: 10 }),
  'staff-of-power': staff({ charges: 20, acBonus: 2, saveBonus: 2, spellAttackBonus: 2 }, plus(2)),
  'staff-of-striking': staff({ charges: 10 }, plus(3)),
  'staff-of-swarming-insects': staff({ charges: 10 }),
  'staff-of-the-magi': staff(
    { charges: 50, spellAttackBonus: 2, advantage: ['saves.spells'] },
    plus(2),
  ),
  'staff-of-the-python': staff(),
  'staff-of-the-woodlands': staff({ charges: 6, spellAttackBonus: 2 }, plus(2)),
  'staff-of-thunder-and-lightning': staff({}, plus(2)),
  'staff-of-withering': staff({ charges: 3 }),
  'rod-of-absorption': { slot: 'one_hand' },
  'rod-of-alertness': { slot: 'one_hand', fx: { advantage: ['perception', 'initiative'] } },
  'rod-of-lordly-might': { as: 'mace', props: plus(3) },
  'rod-of-resurrection': wand(5),
  'rod-of-rulership': { slot: 'one_hand' },
  'wand-of-binding': wand(7),
  'wand-of-enemy-detection': wand(7),
  'wand-of-fear': wand(7),
  'wand-of-fireballs': wand(7),
  'wand-of-lightning-bolts': wand(7),
  'wand-of-magic-detection': wand(3),
  'wand-of-magic-missiles': wand(7),
  'wand-of-paralysis': wand(7),
  'wand-of-polymorph': wand(7),
  'wand-of-secrets': wand(3),
  'wand-of-the-war-mage-plus1': { slot: 'one_hand', fx: { spellAttackBonus: 1 } },
  'wand-of-the-war-mage-plus2': { slot: 'one_hand', fx: { spellAttackBonus: 2 } },
  'wand-of-the-war-mage-plus3': { slot: 'one_hand', fx: { spellAttackBonus: 3 } },
  'wand-of-web': wand(7),
  'wand-of-wonder': wand(7),
  // Worn
  'amulet-of-health': { fx: { abilitySet: { con: 19 } } },
  'belt-of-dwarvenkind': {
    fx: {
      abilityBonus: { con: 2 },
      senses: { darkvision: 60 },
      resistances: ['poison'],
      advantage: ['saves.poisoned'],
    },
  },
  'boots-of-elvenkind': { fx: { advantage: ['stealth'] } },
  'boots-of-the-winterlands': { fx: { resistances: ['cold'] } },
  'bracers-of-archery': { slot: 'wrists' },
  'bracers-of-defense': { slot: 'wrists', fx: { acBonus: 2, unarmored: true } },
  'brooch-of-shielding': { fx: { resistances: ['force'] } },
  'cloak-of-arachnida': { fx: { resistances: ['poison'], speeds: { climb: 0 } } },
  'cloak-of-displacement': { fx: { traits: ['attackersDisadvantage'] } },
  'cloak-of-elvenkind': { fx: { advantage: ['stealth'], traits: ['hardToSee'] } },
  'cloak-of-invisibility': { fx: { charges: 3 } },
  'cloak-of-protection': { fx: { acBonus: 1, saveBonus: 1 } },
  'cloak-of-the-bat': { fx: { advantage: ['stealth'] } },
  'cloak-of-the-manta-ray': { fx: { speeds: { swim: 60 }, traits: ['waterBreathing'] } },
  'eyes-of-charming': { fx: { charges: 3 } },
  'eyes-of-the-eagle': { fx: { advantage: ['perceptionSight'] } },
  'gauntlets-of-ogre-power': { fx: { abilitySet: { str: 19 } } },
  'gloves-of-swimming-and-climbing': { fx: { speeds: { climb: 0, swim: 0 } } },
  'gloves-of-thievery': { fx: { skillBonus: { sleightOfHand: 5 } } },
  'goggles-of-night': { fx: { senses: { darkvision: 60 } } },
  'headband-of-intellect': { fx: { abilitySet: { int: 19 } } },
  'helm-of-teleportation': { fx: { charges: 3 } },
  'mantle-of-spell-resistance': { fx: { advantage: ['saves.spells'] } },
  'medallion-of-thoughts': { fx: { charges: 5 } },
  'necklace-of-adaptation': { fx: { advantage: ['saves.poisoned'], traits: ['breathesAnywhere'] } },
  'periapt-of-health': { fx: { advantage: ['saves.poisoned'] } },
  'periapt-of-proof-against-poison': {
    fx: { immunities: ['poison'], conditionImmunities: ['poisoned'] },
  },
  'ring-of-animal-influence': { fx: { charges: 3 } },
  'ring-of-evasion': { fx: { charges: 3 } },
  'ring-of-free-action': { fx: { traits: ['freeAction'] } },
  'ring-of-protection': { fx: { acBonus: 1, saveBonus: 1 } },
  'ring-of-shooting-stars': { fx: { charges: 6 } },
  'ring-of-spell-turning': { fx: { advantage: ['saves.spells'] } },
  'ring-of-swimming': { fx: { speeds: { swim: 40 } } },
  'ring-of-the-ram': { fx: { charges: 3 } },
  'robe-of-eyes': {
    fx: { advantage: ['perceptionSight'], senses: { darkvision: 120, truesight: 120 } },
  },
  'robe-of-scintillating-colors': { fx: { charges: 3 } },
  'robe-of-stars': { fx: { saveBonus: 1 } },
  'robe-of-the-archmagi': { fx: { unarmoredBase: 15, advantage: ['saves.spells'] } },
  'scarab-of-protection': { fx: { acBonus: 1, charges: 12, advantage: ['saves.spells'] } },
  'slippers-of-spider-climbing': { fx: { speeds: { climb: 0 } } },
  'winged-boots': { fx: { charges: 4 } },
  // Carried: they work without a place once attuned
  'gem-of-seeing': { fx: { charges: 3 } },
  'pipes-of-the-sewers': { fx: { charges: 3 } },
  'stone-of-good-luck-luckstone': { fx: { checkBonus: 1, saveBonus: 1 } },
  'talisman-of-pure-good': { fx: { spellAttackBonus: 2, charges: 7 } },
  'talisman-of-ultimate-evil': { fx: { spellAttackBonus: 2, charges: 6 } },
  'dragon-orb': { fx: { charges: 7 } },
  'pipes-of-haunting': { fx: { charges: 3 } },
  'cubic-gate': { fx: { charges: 3 } },
  'gem-of-brightness': { fx: { charges: 50 } },
}

/**
 * The mechanics of a magic item with what it does. `index` is the entry's own; `mundane` the basic items.
 * Running it twice leaves the same.
 */
export function withEffects(key, index, subtitle, mundane) {
  const found = magicEffects[key] ?? {}
  const base = found.as && mundane.find((item) => item.key === found.as)
  if (found.as && !base) throw new Error(`${key}: no basic item ${found.as}`)
  const of = {
    anyWeapon: (item) => item.category === 'weapon' && !/Focus/.test(item.key),
    anyMelee: (item) =>
      item.category === 'weapon' && !item.properties.ranged && !/Focus/.test(item.key),
    anyArmor: (item) => item.category === 'armor',
  }
  const bases =
    typeof found.bases === 'string'
      ? mundane.filter(of[found.bases]).map((item) => item.key)
      : found.bases
  for (const one of bases ?? [])
    if (!mundane.some((item) => item.key === one)) throw new Error(`${key}: no basic item ${one}`)
  const properties = {
    ...(base ? base.properties : index.properties),
    ...found.props,
    ...(/requires attunement/i.test(subtitle) && { attunement: true }),
    ...(found.fx && Object.keys(found.fx).length > 0 && { effects: found.fx }),
    ...(bases && { bases }),
    ...(found.curse && { curse: found.curse }),
  }
  return {
    ...index,
    ...(base && { category: base.category, slot_kind: base.slot_kind, weightLb: base.weightLb }),
    ...(found.slot && { slot_kind: found.slot }),
    properties,
  }
}
