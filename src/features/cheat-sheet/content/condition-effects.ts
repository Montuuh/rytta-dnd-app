/**
 * What each condition does, one name per effect. The tests derive the same sets from the Glossary
 * and look for the words of each effect in the short lines. `leftOut` are the effects the line does
 * not say, because the whole rule is one touch away: leaving one out is a decision, never a slip.
 * `notAtAGlance` are the ones the line says and its shorter wording, for the whole sheet, does not.
 */
export type ConditionEffect =
  | 'incapacitated'
  | 'prone'
  | 'speed0'
  | 'noActions'
  | 'noSpeech'
  | 'noConcentration'
  | 'attackedWithAdvantage'
  | 'attackedWithDisadvantage'
  | 'attackedByDistance'
  | 'closeHitsCrit'
  | 'attacksWithAdvantage'
  | 'attacksWithDisadvantage'
  | 'attacksOthersWithDisadvantage'
  | 'exceptWhoSeesYou'
  | 'checksWithDisadvantage'
  | 'whileFearInSight'
  | 'cannotApproach'
  | 'failsStrDexSaves'
  | 'dexSavesWithDisadvantage'
  | 'failsSight'
  | 'failsHearing'
  | 'cannotHarmCharmer'
  | 'charmerSocialAdvantage'
  | 'resistsAllDamage'
  | 'draggedByGrappler'
  | 'standsForHalfSpeed'
  | 'onlyCrawls'
  | 'cannotStandAtSpeed0'
  | 'd20PenaltyPerLevel'
  | 'slowerPerLevel'
  | 'diesAtLevel6'
  | 'longRestRemoves1'
  | 'causedByGrapple'
  | 'escapeCheck'
  | 'endsWithGrappler'
  | 'initiativeDisadvantage'
  | 'initiativeAdvantage'
  | 'unseenByEffects'
  | 'turnedToStone'
  | 'poisonImmunity'
  | 'dropsAndUnaware'
  | 'staysProne'

type Effects = {
  says: ConditionEffect[]
  leftOut?: ConditionEffect[]
  notAtAGlance?: ConditionEffect[]
}

export const conditionEffects: Record<string, Effects> = {
  'condition.blinded': {
    says: ['failsSight', 'attackedWithAdvantage', 'attacksWithDisadvantage'],
    notAtAGlance: ['failsSight'],
  },
  'condition.charmed': { says: ['cannotHarmCharmer', 'charmerSocialAdvantage'] },
  'condition.deafened': { says: ['failsHearing'] },
  'condition.exhaustion': {
    says: ['d20PenaltyPerLevel', 'slowerPerLevel', 'diesAtLevel6', 'longRestRemoves1'],
    notAtAGlance: ['longRestRemoves1'],
  },
  'condition.frightened': {
    says: [
      'attacksWithDisadvantage',
      'checksWithDisadvantage',
      'whileFearInSight',
      'cannotApproach',
    ],
  },
  'condition.grappled': {
    says: ['speed0', 'attacksOthersWithDisadvantage', 'draggedByGrappler'],
    leftOut: ['causedByGrapple', 'escapeCheck', 'endsWithGrappler'],
    notAtAGlance: ['draggedByGrappler'],
  },
  'condition.incapacitated': {
    says: ['noActions', 'noSpeech', 'noConcentration'],
    leftOut: ['initiativeDisadvantage'],
  },
  'condition.invisible': {
    says: ['attackedWithDisadvantage', 'attacksWithAdvantage', 'exceptWhoSeesYou'],
    leftOut: ['unseenByEffects', 'initiativeAdvantage'],
  },
  'condition.paralyzed': {
    says: ['incapacitated', 'speed0', 'failsStrDexSaves', 'attackedWithAdvantage', 'closeHitsCrit'],
  },
  'condition.petrified': {
    says: [
      'incapacitated',
      'speed0',
      'failsStrDexSaves',
      'attackedWithAdvantage',
      'resistsAllDamage',
    ],
    leftOut: ['turnedToStone', 'poisonImmunity'],
  },
  'condition.poisoned': { says: ['attacksWithDisadvantage', 'checksWithDisadvantage'] },
  'condition.prone': {
    says: ['attacksWithDisadvantage', 'attackedByDistance', 'standsForHalfSpeed'],
    leftOut: ['onlyCrawls', 'cannotStandAtSpeed0'],
  },
  'condition.restrained': {
    says: [
      'speed0',
      'attackedWithAdvantage',
      'attacksWithDisadvantage',
      'dexSavesWithDisadvantage',
    ],
  },
  'condition.stunned': { says: ['incapacitated', 'failsStrDexSaves', 'attackedWithAdvantage'] },
  'condition.unconscious': {
    says: [
      'incapacitated',
      'prone',
      'speed0',
      'failsStrDexSaves',
      'attackedWithAdvantage',
      'closeHitsCrit',
    ],
    leftOut: ['dropsAndUnaware', 'staysProne'],
  },
}
