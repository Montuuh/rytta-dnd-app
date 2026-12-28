export { CombatEncounterPage, CombatPage, CombatTablePage } from './ui/combat-page'
export { BestiaryPanel } from './ui/bestiary'
export { BestiaryMenu } from './ui/official-bestiary'
export { combatScope, combatStateQuery, encountersQuery, useCombatRealtime } from './api'
// ADR 032: the tabletop draws combatants with the combat token.
export { CombatantToken, Token } from './ui/token'
export { NumberDial, SizeScale, TileGroup } from './ui/bestiary-widgets'
export type { CombatState, Combatant, Encounter, HpBand } from './domain/combat'
export { CreatureEditor } from './ui/creature-editor'
export { blankDraft, draftFromBlock, type CreatureDraft } from './ui/creature-draft'
export type { TemplateInput } from './domain/combat'
// RYT-126: the table screen derives staleness and the turn text the way the combat screens do.
export { Elapsed } from './ui/parts'
export { useFreshness } from './ui/helpers'
export { isHiddenTurn, isLive, nextUp, turnOrder } from './domain/combat'
export {
  encounterPlanQuery,
  sessionContinuityQuery,
  useSaveEncounterPlan,
  useSaveSessionContinuity,
} from './session-api'
export type { SessionContinuity, SessionContinuityInput } from './domain/session'
export { CombatSummary } from './ui/combat-summary'
// RYT-191: the importer saves creatures as bestiary templates.
export { templatesQuery, useCombatAction } from './api'
// RYT-193, RYT-195: encounters the Forge proposed, checked against the campaign's catalog.
export { forgedKey, useForgedEncounter, type ForgedCreature } from './ui/forged-encounter'
// RYT-257: the campaign search: the turn before typing, and creatures by name for the DM.
export { previewAsPlayer } from './domain/combat'
export { useCreatureNames } from './ui/use-creature-names'
export type { CreatureName } from './domain/creature-names'
// RYT-281: the fight on the DM's map, with the console's own writes.
export {
  CombatantTube,
  MapAmount,
  MapCombatantDetail,
  MapCombatCard,
  MapOrder,
  MapTurnBar,
  type MapHit,
} from './ui/map-fight'
export { useRunner, type Run } from './ui/helpers'
export { RunnerError } from './ui/parts'
export { healthBand, undoableHits } from './domain/combat'
