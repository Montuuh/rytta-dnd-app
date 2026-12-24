// The texts of the sheet. The whole rules (whole-es, whole-en, whole-index) are not exported here:
// whoever shows them imports the files.
export { combatSections } from './combat'
export { conditionLines } from './conditions'
export {
  sortedByName,
  writeDistances,
  type Both,
  type Glance,
  type Line,
  type Section,
  type SheetLanguage,
  type SrdSource,
} from './lines'
export { placeKeys, type PlaceKey } from './names'
export { roadSections, travelPace, type Pace } from './road'
export {
  damageByLevel,
  difficulties,
  innPrices,
  objectArmor,
  objectHitPoints,
  type SheetCell,
  type SheetTable,
} from './tables'
