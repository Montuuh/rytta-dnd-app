/**
 * The Glossary entries whose whole text travels with the sheet, so a rule opens without connection.
 * `scripts/glossary/cheat-sheet.mjs` reads this file as it is: keep it free of imports.
 */
export const wholeEntries = [
  'action.attack',
  'action.dash',
  'action.disengage',
  'action.dodge',
  'action.help',
  'action.hide',
  'action.influence',
  'action.magic',
  'action.ready',
  'action.search',
  'action.study',
  'action.utilize',
  'condition.blinded',
  'condition.charmed',
  'condition.deafened',
  'condition.exhaustion',
  'condition.frightened',
  'condition.grappled',
  'condition.incapacitated',
  'condition.invisible',
  'condition.paralyzed',
  'condition.petrified',
  'condition.poisoned',
  'condition.prone',
  'condition.restrained',
  'condition.stunned',
  'condition.unconscious',
  'hazard.falling',
  'hazard.suffocation',
  'rule.breaking-objects',
  'rule.concentration',
  'rule.cover',
  'rule.death-saving-throw',
  'rule.grappling',
  'rule.heavily-obscured',
  'rule.high-jump',
  'rule.lightly-obscured',
  'rule.long-jump',
  'rule.opportunity-attacks',
  'rule.surprise',
  'rule.unarmed-strike',
]

/** The bodies of those entries, without the 2014 rule. */
export const wholeBodies = <Body extends object>(bodies: Record<string, Body>) =>
  Object.fromEntries(
    wholeEntries.map((id) => {
      const body = bodies[id]
      if (!body) throw new Error(`The Glossary has no ${id}`)
      return [id, Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'legacy'))]
    }),
  )

export const wholeRows = <Row extends { id: string }>(index: Row[]) =>
  index.filter((row) => wholeEntries.includes(row.id))
